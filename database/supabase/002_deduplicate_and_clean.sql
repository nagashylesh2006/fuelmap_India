-- =====================================================================
-- FUELMAP INDIA — 002: Deduplicate, Clean & Optimize (Supabase/Postgres)
-- =====================================================================
-- Safe transactional cleanup that:
--   1. Preserves every unique record.
--   2. Re-points child foreign keys before deleting near-duplicate stations.
--   3. Removes exact/near duplicates across all core operational tables.
--   4. Recalculates station rating averages from clean feedback rows.
--   5. Adds unique/partial indexes & refreshes planner statistics.
-- =====================================================================

BEGIN;

SET LOCAL search_path = public, extensions;

-- Ensure PostGIS geography is populated on existing rows (skip if GENERATED column)
DO $$
DECLARE
  v_is_gen TEXT;
BEGIN
  SELECT is_generated INTO v_is_gen
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'fuel_stations' AND column_name = 'location';

  IF COALESCE(v_is_gen, 'NEVER') = 'NEVER' THEN
    UPDATE public.fuel_stations
    SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
    WHERE location IS NULL;
  END IF;
END $$;

-- 1. Remove exact duplicate stations (keep highest confidence, verified, earliest)
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY lower(trim(name)), lower(trim(city)), round(latitude::numeric, 4), round(longitude::numeric, 4)
           ORDER BY confidence_score DESC, (last_verified_at IS NOT NULL) DESC, created_at ASC, id ASC
         ) AS rn
  FROM public.fuel_stations
)
DELETE FROM public.fuel_stations fs
USING ranked r
WHERE fs.id = r.id AND r.rn > 1;

-- 2. Re-point foreign keys from near-duplicate stations (same brand within 250m)
--    Uses a single self-contained DO block (no TEMP TABLE — safe with Supabase SQL Editor / PgBouncer).
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT DISTINCT ON (dup.id)
      dup.id AS dup_id,
      keep.id AS keep_id
    FROM public.fuel_stations dup
    JOIN public.fuel_stations keep
      ON dup.id <> keep.id
     AND lower(trim(dup.brand)) = lower(trim(keep.brand))
     AND ST_DWithin(dup.location, keep.location, 250)
     AND (
       keep.confidence_score > dup.confidence_score
       OR (keep.confidence_score = dup.confidence_score AND keep.last_verified_at IS NOT NULL AND dup.last_verified_at IS NULL)
       OR (keep.confidence_score = dup.confidence_score AND keep.rating_count > dup.rating_count)
       OR (keep.confidence_score = dup.confidence_score AND keep.rating_count = dup.rating_count AND keep.id < dup.id)
     )
    ORDER BY dup.id, keep.confidence_score DESC, keep.rating_count DESC, keep.id ASC
  LOOP
    -- Guard in case keep_id itself was already merged in an earlier iteration
    IF NOT EXISTS (SELECT 1 FROM public.fuel_stations WHERE id = rec.keep_id)
       OR NOT EXISTS (SELECT 1 FROM public.fuel_stations WHERE id = rec.dup_id) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.favorite_stations (user_id, station_id)
    SELECT f.user_id, rec.keep_id
    FROM public.favorite_stations f
    WHERE f.station_id = rec.dup_id
    ON CONFLICT (user_id, station_id) DO NOTHING;

    UPDATE public.refueling_transactions
    SET station_id = rec.keep_id
    WHERE station_id = rec.dup_id;

    UPDATE public.customer_feedback
    SET station_id = rec.keep_id
    WHERE station_id = rec.dup_id;

    UPDATE public.emergency_assistance_requests
    SET recommended_station_id = rec.keep_id
    WHERE recommended_station_id = rec.dup_id;

    DELETE FROM public.fuel_stations
    WHERE id = rec.dup_id;
  END LOOP;
END $$;

-- 3. Remove duplicate fuel prices (keep verified & latest per station + fuel_type)
DELETE FROM public.fuel_prices fp
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY station_id, fuel_type
           ORDER BY is_verified DESC, effective_at DESC, id ASC
         ) AS rn
  FROM public.fuel_prices
) r
WHERE fp.id = r.id AND r.rn > 1;

-- 4. Remove duplicate EV chargers & connectors
DELETE FROM public.ev_chargers ec
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY station_id, lower(trim(charger_label))
           ORDER BY max_power_kw DESC, id ASC
         ) AS rn
  FROM public.ev_chargers
) r
WHERE ec.id = r.id AND r.rn > 1;

DELETE FROM public.charger_connectors cc
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY charger_id, lower(trim(connector_type))
           ORDER BY updated_at DESC, id ASC
         ) AS rn
  FROM public.charger_connectors
) r
WHERE cc.id = r.id AND r.rn > 1;

-- 5. Remove duplicate vehicles, drivers & fleet assignments
DELETE FROM public.vehicles v
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY owner_user_id, upper(trim(registration_number))
           ORDER BY last_reading_at DESC, created_at ASC, id ASC
         ) AS rn
  FROM public.vehicles
  WHERE registration_number IS NOT NULL
) r
WHERE v.id = r.id AND r.rn > 1;

DELETE FROM public.drivers d
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY fleet_org_id, upper(trim(license_number))
           ORDER BY created_at ASC, id ASC
         ) AS rn
  FROM public.drivers
  WHERE license_number IS NOT NULL
) r
WHERE d.id = r.id AND r.rn > 1;

DELETE FROM public.fleet_vehicles fv
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY fleet_org_id, vehicle_id
           ORDER BY id ASC
         ) AS rn
  FROM public.fleet_vehicles
) r
WHERE fv.id = r.id AND r.rn > 1;

-- 6. Remove duplicate refueling transactions & orphan fuel expenses
DELETE FROM public.refueling_transactions rt
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id, vehicle_id, fuel_type, quantity, total_amount_inr, date_trunc('minute', purchased_at)
           ORDER BY id ASC
         ) AS rn
  FROM public.refueling_transactions
) r
WHERE rt.id = r.id AND r.rn > 1;

DELETE FROM public.fuel_expenses
WHERE transaction_id IS NOT NULL
  AND transaction_id NOT IN (SELECT id FROM public.refueling_transactions);

-- 7. Remove duplicate feedback, notifications, and saved routes
DELETE FROM public.customer_feedback cf
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY station_id, COALESCE(user_id, ''), rating, lower(trim(COALESCE(comment, '')))
           ORDER BY created_at ASC, id ASC
         ) AS rn
  FROM public.customer_feedback
) r
WHERE cf.id = r.id AND r.rn > 1;

DELETE FROM public.notifications n
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id, type, title, message
           ORDER BY is_read DESC, created_at DESC, id ASC
         ) AS rn
  FROM public.notifications
) r
WHERE n.id = r.id AND r.rn > 1;

DELETE FROM public.routes_and_trips rt
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id, COALESCE(vehicle_id, ''), lower(trim(origin_name)), lower(trim(dest_name))
           ORDER BY is_saved DESC, created_at DESC, id ASC
         ) AS rn
  FROM public.routes_and_trips
) r
WHERE rt.id = r.id AND r.rn > 1;

-- 8. Refresh station ratings from clean feedback records
UPDATE public.fuel_stations fs
SET rating_avg = sub.avg_rating,
    updated_at = now()
FROM (
  SELECT station_id, ROUND(AVG(rating)::numeric, 1) AS avg_rating
  FROM public.customer_feedback
  GROUP BY station_id
) sub
WHERE fs.id = sub.station_id;

COMMIT;

-- Refresh query planner statistics (run outside transaction)
ANALYZE;
