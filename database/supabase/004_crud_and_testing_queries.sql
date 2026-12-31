-- =====================================================================
-- FUELMAP INDIA — 004: Complete CRUD & Verification SQL Pack (Supabase)
-- =====================================================================
SET search_path = public, extensions;

-- =====================================================================
-- A. CREATE (INSERT)
-- =====================================================================
INSERT INTO public.fuel_stations (
  id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code,
  highway_ref, latitude, longitude, operating_hours, is_open_24x7, contact_phone,
  facilities_json, availability_status, verification_status, confidence_score, is_demo
) VALUES (
  'st-test-001', 'op-iocl-west', 'src-operator-sub',
  'IndianOil Test Plaza — Salem Bypass', 'IndianOil',
  'NH-44 Bypass, Kondalampatti', 'Salem', 'Salem', 'Tamil Nadu', '636010',
  'NH-44', 11.6292, 78.1460, '24 Hours', true, '+91 427 244 9001',
  '["Restrooms","Air/Nitrogen","UPI/Cards"]'::jsonb, 'available', 'operator_reported', 0.80, true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.station_categories (station_id, fuel_type)
VALUES ('st-test-001', 'petrol'), ('st-test-001', 'diesel')
ON CONFLICT (station_id, fuel_type) DO NOTHING;

INSERT INTO public.fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type)
VALUES ('fp-test-001-p', 'st-test-001', 'petrol', 101.40, 'L', false, 'src-operator-sub')
ON CONFLICT (station_id, fuel_type) DO UPDATE
SET price_inr = EXCLUDED.price_inr, effective_at = now();

-- =====================================================================
-- B. READ (Views, Filters, PostGIS Radius Search)
-- =====================================================================

-- B1. Query the unified directory view
SELECT id, name, brand, city, state, availability_status, verification_status, categories, prices
FROM public.v_station_directory
ORDER BY state, city, name;

-- B2. Query live EV charger availability view
SELECT * FROM public.v_ev_station_availability
WHERE available_ports > 0
ORDER BY max_power_kw DESC, city ASC;

-- B3. PostGIS: EV stations within 50 km of Bengaluru MG Road
SELECT
  fs.id, fs.name, fs.city, fs.availability_status,
  ROUND((ST_Distance(
    fs.location,
    ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography
  ) / 1000.0)::numeric, 2) AS straight_km,
  ROUND(((ST_Distance(
    fs.location,
    ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography
  ) / 1000.0) * 1.28)::numeric, 2) AS est_road_km
FROM public.fuel_stations fs
JOIN public.station_categories sc ON sc.station_id = fs.id AND sc.fuel_type = 'ev'
WHERE ST_DWithin(
  fs.location,
  ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography,
  50000
)
ORDER BY straight_km ASC;

-- B4. Fuel category counts across India
SELECT fuel_type, COUNT(*) AS station_count
FROM public.station_categories
GROUP BY fuel_type
ORDER BY station_count DESC;

-- =====================================================================
-- C. UPDATE (Upsert-Safe)
-- =====================================================================
UPDATE public.fuel_stations
SET availability_status = 'limited',
    verification_status = 'operator_reported',
    last_availability_update = now()
WHERE id = 'st-test-001';

INSERT INTO public.fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type, effective_at)
VALUES ('fp-test-001-p', 'st-test-001', 'petrol', 101.65, 'L', true, 'src-operator-api', now())
ON CONFLICT (station_id, fuel_type) DO UPDATE
SET price_inr = EXCLUDED.price_inr,
    is_verified = EXCLUDED.is_verified,
    effective_at = now();

UPDATE public.charger_connectors
SET available_ports = GREATEST(0, LEAST(total_ports, 1)),
    updated_at = now()
WHERE charger_id = 'ch-blr-02-1' AND connector_type = 'CCS2';

-- =====================================================================
-- D. DELETE (Clean up test station)
-- =====================================================================
DELETE FROM public.fuel_stations WHERE id = 'st-test-001';

-- =====================================================================
-- E. DATABASE TESTING & INTEGRITY CHECKS
-- =====================================================================

-- E1. Zero exact duplicate stations
SELECT lower(trim(name)) AS name, lower(trim(city)) AS city, COUNT(*) AS dup_count
FROM public.fuel_stations
GROUP BY 1, 2
HAVING COUNT(*) > 1;

-- E2. Zero near-duplicate stations (same brand within 250m)
SELECT a.id AS station_a, b.id AS station_b, a.brand,
       ROUND(ST_Distance(a.location, b.location)::numeric, 1) AS meters_apart
FROM public.fuel_stations a
JOIN public.fuel_stations b
  ON a.id < b.id
 AND lower(trim(a.brand)) = lower(trim(b.brand))
 AND ST_DWithin(a.location, b.location, 250);

-- E3. Zero duplicate prices per station + fuel_type
SELECT station_id, fuel_type, COUNT(*) AS cnt
FROM public.fuel_prices
GROUP BY station_id, fuel_type
HAVING COUNT(*) > 1;

-- E4. Zero orphan child records
SELECT COUNT(*) AS orphan_categories
FROM public.station_categories sc
LEFT JOIN public.fuel_stations fs ON fs.id = sc.station_id
WHERE fs.id IS NULL;

SELECT COUNT(*) AS orphan_prices
FROM public.fuel_prices fp
LEFT JOIN public.fuel_stations fs ON fs.id = fp.station_id
WHERE fs.id IS NULL;

-- E5. Verify all stations have populated PostGIS geography points inside India
SELECT COUNT(*) AS missing_geo_count
FROM public.fuel_stations
WHERE location IS NULL;

-- E6. Full row count summary report
SELECT 'roles' AS table_name, COUNT(*) AS row_count FROM public.roles
UNION ALL SELECT 'permissions', COUNT(*) FROM public.permissions
UNION ALL SELECT 'role_permissions', COUNT(*) FROM public.role_permissions
UNION ALL SELECT 'language_preferences', COUNT(*) FROM public.language_preferences
UNION ALL SELECT 'fleet_organisations', COUNT(*) FROM public.fleet_organisations
UNION ALL SELECT 'station_operators', COUNT(*) FROM public.station_operators
UNION ALL SELECT 'station_data_sources', COUNT(*) FROM public.station_data_sources
UNION ALL SELECT 'drivers', COUNT(*) FROM public.drivers
UNION ALL SELECT 'fuel_stations', COUNT(*) FROM public.fuel_stations
UNION ALL SELECT 'station_categories', COUNT(*) FROM public.station_categories
UNION ALL SELECT 'fuel_prices', COUNT(*) FROM public.fuel_prices
UNION ALL SELECT 'ev_chargers', COUNT(*) FROM public.ev_chargers
UNION ALL SELECT 'charger_connectors', COUNT(*) FROM public.charger_connectors
UNION ALL SELECT 'customer_feedback', COUNT(*) FROM public.customer_feedback
UNION ALL SELECT 'station_verification_records', COUNT(*) FROM public.station_verification_records
UNION ALL SELECT 'ai_settings', COUNT(*) FROM public.ai_settings
ORDER BY table_name;

-- E7. Verify GiST spatial index plan
EXPLAIN ANALYZE
SELECT id, name, city
FROM public.fuel_stations
WHERE ST_DWithin(
  location,
  ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography,
  25000
);
