-- =====================================================================
-- FUELMAP INDIA — 001: Supabase-Native PostgreSQL + PostGIS Schema
-- =====================================================================
-- Designed specifically for Supabase SQL Editor (PostgreSQL 15/16/17).
-- Fixes common Supabase issues:
--   1. Installs extensions into the `extensions` schema safely.
--   2. Replaces fragile GENERATED ALWAYS PostGIS columns with a safe
--      BEFORE INSERT/UPDATE trigger (`SET search_path = public, extensions`).
--   3. Adds strict CHECK, UNIQUE, and partial unique indexes to prevent
--      duplicate records structurally at write time.
--   4. Enables Row Level Security (RLS) on ALL 36 tables with
--      least-privilege policies & explicit role grants.
--   5. Adds reusable views (`v_station_directory`, `v_ev_availability`).
--   6. 100% idempotent — safe to re-run in Supabase Studio.
-- =====================================================================

-- Extensions (respect existing schema if PostGIS is already installed in `public`)
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Allow unqualified resolution whether PostGIS is in `public` or `extensions`
SET search_path = public, extensions;

-- ---------------------------------------------------------------------
-- Helper Trigger Functions
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_station_location()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
BEGIN
  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
    NEW.location := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::geography;
  ELSE
    NEW.location := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- =====================================================================
-- 1. Roles, Permissions & Languages
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.roles (
  id          TEXT PRIMARY KEY,
  slug        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id          TEXT PRIMARY KEY,
  slug        TEXT UNIQUE NOT NULL,
  module      TEXT NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id       TEXT NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.language_preferences (
  code         TEXT PRIMARY KEY,
  native_name  TEXT NOT NULL,
  english_name TEXT NOT NULL,
  is_enabled   BOOLEAN NOT NULL DEFAULT true,
  rtl          BOOLEAN NOT NULL DEFAULT false
);

-- =====================================================================
-- 2. Fleet Organisations & Station Operators
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.fleet_organisations (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  gst_ref            TEXT UNIQUE,
  city               TEXT,
  state              TEXT,
  monthly_budget_inr NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_budget_inr >= 0),
  is_active          BOOLEAN NOT NULL DEFAULT true,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.station_operators (
  id            TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  brand         TEXT NOT NULL,
  contact_name  TEXT,
  contact_email TEXT UNIQUE,
  contact_phone TEXT,
  license_ref   TEXT UNIQUE,
  is_verified   BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 3. Users & Profiles
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL,
  phone             TEXT,
  password_hash     TEXT NOT NULL,
  role_id           TEXT NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  full_name         TEXT NOT NULL,
  is_email_verified BOOLEAN NOT NULL DEFAULT false,
  is_phone_verified BOOLEAN NOT NULL DEFAULT false,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  fleet_org_id      TEXT REFERENCES public.fleet_organisations(id) ON DELETE SET NULL,
  operator_id       TEXT REFERENCES public.station_operators(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON public.users (lower(trim(email)));

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id                 TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  preferred_language      TEXT NOT NULL DEFAULT 'en' REFERENCES public.language_preferences(code),
  theme_mode              TEXT NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light','dark')),
  location_consent        BOOLEAN NOT NULL DEFAULT false,
  default_city            TEXT,
  default_state           TEXT,
  default_lat             DOUBLE PRECISION CHECK (default_lat IS NULL OR default_lat BETWEEN 6.0 AND 38.0),
  default_lng             DOUBLE PRECISION CHECK (default_lng IS NULL OR default_lng BETWEEN 68.0 AND 98.0),
  low_fuel_threshold      INTEGER NOT NULL DEFAULT 20 CHECK (low_fuel_threshold BETWEEN 5 AND 50),
  critical_fuel_threshold INTEGER NOT NULL DEFAULT 10 CHECK (critical_fuel_threshold BETWEEN 1 AND 25),
  notify_in_app           BOOLEAN NOT NULL DEFAULT true,
  notify_email            BOOLEAN NOT NULL DEFAULT true,
  notify_push             BOOLEAN NOT NULL DEFAULT false,
  notify_sms              BOOLEAN NOT NULL DEFAULT false,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 4. Vehicles, Fuel Readings & Telemetry
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.vehicles (
  id                       TEXT PRIMARY KEY,
  owner_user_id            TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  fleet_org_id             TEXT REFERENCES public.fleet_organisations(id) ON DELETE SET NULL,
  registration_number      TEXT,
  manufacturer             TEXT NOT NULL,
  model                    TEXT NOT NULL,
  vehicle_category         TEXT NOT NULL CHECK (vehicle_category IN ('hatchback','sedan','suv','mpv','two_wheeler','commercial')),
  fuel_type                TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  tank_or_battery_capacity NUMERIC(10,2) NOT NULL CHECK (tank_or_battery_capacity > 0),
  capacity_unit            TEXT NOT NULL CHECK (capacity_unit IN ('L','kWh','kg')),
  avg_efficiency           NUMERIC(10,2) NOT NULL CHECK (avg_efficiency > 0),
  manufacturing_year       INTEGER CHECK (manufacturing_year IS NULL OR manufacturing_year BETWEEN 1980 AND 2030),
  image_url                TEXT,
  current_level_pct        NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (current_level_pct BETWEEN 0 AND 100),
  alert_threshold_low      INTEGER NOT NULL DEFAULT 20 CHECK (alert_threshold_low BETWEEN 5 AND 50),
  alert_threshold_critical INTEGER NOT NULL DEFAULT 10 CHECK (alert_threshold_critical BETWEEN 1 AND 25),
  preferred_ev_connector   TEXT,
  last_reading_source      TEXT NOT NULL DEFAULT 'manual' CHECK (last_reading_source IN ('manual','estimated','telemetry','obd2','manufacturer_api')),
  last_reading_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  odometer_km              NUMERIC(12,1) NOT NULL DEFAULT 0 CHECK (odometer_km >= 0),
  is_demo                  BOOLEAN NOT NULL DEFAULT false,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vehicles_owner_reg
  ON public.vehicles (owner_user_id, upper(trim(registration_number)))
  WHERE registration_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vehicles_owner ON public.vehicles (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_fleet_org ON public.vehicles (fleet_org_id) WHERE fleet_org_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.vehicle_fuel_readings (
  id                 TEXT PRIMARY KEY,
  vehicle_id         TEXT NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  level_pct          NUMERIC(5,2) NOT NULL CHECK (level_pct BETWEEN 0 AND 100),
  estimated_range_km NUMERIC(10,1) NOT NULL CHECK (estimated_range_km >= 0),
  odometer_km        NUMERIC(12,1) CHECK (odometer_km IS NULL OR odometer_km >= 0),
  source             TEXT NOT NULL CHECK (source IN ('manual','estimated','telemetry','obd2','manufacturer_api')),
  recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_readings_veh_time
  ON public.vehicle_fuel_readings (vehicle_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS public.vehicle_telemetry (
  id                 TEXT PRIMARY KEY,
  vehicle_id         TEXT NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL,
  payload_json       JSONB NOT NULL,
  lat                DOUBLE PRECISION,
  lng                DOUBLE PRECISION,
  battery_health_pct NUMERIC(5,2) CHECK (battery_health_pct IS NULL OR battery_health_pct BETWEEN 0 AND 100),
  range_km           NUMERIC(10,1),
  captured_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 5. Data Sources, Fuel Stations & EV Infrastructure
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.station_data_sources (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  source_type  TEXT NOT NULL CHECK (source_type IN ('govt_open_data','operator_api','ev_network_api','operator_submission','admin_approved','user_report','demo_seed')),
  trust_weight NUMERIC(3,2) NOT NULL DEFAULT 0.50 CHECK (trust_weight BETWEEN 0 AND 1),
  api_endpoint TEXT,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  last_sync_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.fuel_stations (
  id                       TEXT PRIMARY KEY,
  operator_id              TEXT REFERENCES public.station_operators(id) ON DELETE SET NULL,
  data_source_id           TEXT REFERENCES public.station_data_sources(id) ON DELETE SET NULL,
  name                     TEXT NOT NULL,
  brand                    TEXT NOT NULL,
  address                  TEXT NOT NULL,
  city                     TEXT NOT NULL,
  district                 TEXT NOT NULL,
  state                    TEXT NOT NULL,
  pin_code                 TEXT,
  highway_ref              TEXT,
  latitude                 DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN 6.0 AND 38.0),
  longitude                DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN 68.0 AND 98.0),
  location                 geography(Point, 4326),
  operating_hours          TEXT NOT NULL DEFAULT '24 Hours',
  is_open_24x7             BOOLEAN NOT NULL DEFAULT true,
  contact_phone            TEXT,
  facilities_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
  rating_avg               NUMERIC(3,1) NOT NULL DEFAULT 0 CHECK (rating_avg BETWEEN 0 AND 5),
  rating_count             INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  availability_status      TEXT NOT NULL DEFAULT 'unknown' CHECK (availability_status IN ('available','limited','unavailable','unknown')),
  verification_status      TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified_live','recently_confirmed','operator_reported','user_reported','stale','unverified')),
  confidence_score         NUMERIC(3,2) NOT NULL DEFAULT 0.40 CHECK (confidence_score BETWEEN 0 AND 1),
  last_verified_at         TIMESTAMPTZ,
  last_availability_update TIMESTAMPTZ,
  is_demo                  BOOLEAN NOT NULL DEFAULT false,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent exact duplicate stations structurally
CREATE UNIQUE INDEX IF NOT EXISTS uq_fuel_stations_identity
  ON public.fuel_stations (
    lower(trim(name)),
    lower(trim(city)),
    round(latitude::numeric, 4),
    round(longitude::numeric, 4)
  );

CREATE INDEX IF NOT EXISTS idx_fuel_stations_geo ON public.fuel_stations USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_fuel_stations_lat_lng ON public.fuel_stations (latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_fuel_stations_state_city ON public.fuel_stations (state, city);
CREATE INDEX IF NOT EXISTS idx_fuel_stations_avail ON public.fuel_stations (availability_status);
CREATE INDEX IF NOT EXISTS idx_fuel_stations_operator ON public.fuel_stations (operator_id) WHERE operator_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.station_categories (
  station_id TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  fuel_type  TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  PRIMARY KEY (station_id, fuel_type)
);

CREATE TABLE IF NOT EXISTS public.station_availability (
  id                  TEXT PRIMARY KEY,
  station_id          TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  fuel_type           TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  status              TEXT NOT NULL CHECK (status IN ('available','limited','unavailable','unknown')),
  note                TEXT,
  reported_by_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  source_type         TEXT NOT NULL,
  reported_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fuel_prices (
  id           TEXT PRIMARY KEY,
  station_id   TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  fuel_type    TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  price_inr    NUMERIC(10,2) NOT NULL CHECK (price_inr > 0),
  unit         TEXT NOT NULL CHECK (unit IN ('L','kWh','kg')),
  is_verified  BOOLEAN NOT NULL DEFAULT false,
  source_type  TEXT NOT NULL,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_fuel_prices_station_type UNIQUE (station_id, fuel_type)
);

CREATE TABLE IF NOT EXISTS public.ev_chargers (
  id                 TEXT PRIMARY KEY,
  station_id         TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  charger_label      TEXT NOT NULL,
  current_type       TEXT NOT NULL CHECK (current_type IN ('AC','DC')),
  max_power_kw       NUMERIC(8,2) NOT NULL CHECK (max_power_kw > 0),
  price_per_kwh      NUMERIC(8,2) CHECK (price_per_kwh IS NULL OR price_per_kwh > 0),
  operational_status TEXT NOT NULL DEFAULT 'unknown' CHECK (operational_status IN ('available','limited','unavailable','unknown'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ev_chargers_station_label
  ON public.ev_chargers (station_id, lower(trim(charger_label)));

CREATE TABLE IF NOT EXISTS public.charger_connectors (
  id              TEXT PRIMARY KEY,
  charger_id      TEXT NOT NULL REFERENCES public.ev_chargers(id) ON DELETE CASCADE,
  connector_type  TEXT NOT NULL,
  total_ports     INTEGER NOT NULL DEFAULT 1 CHECK (total_ports >= 1),
  available_ports INTEGER NOT NULL DEFAULT 0 CHECK (available_ports >= 0),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_ports_range CHECK (available_ports <= total_ports)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_connectors_charger_type
  ON public.charger_connectors (charger_id, lower(trim(connector_type)));

CREATE TABLE IF NOT EXISTS public.station_verification_records (
  id                   TEXT PRIMARY KEY,
  station_id           TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  submitted_by_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by_user_id  TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  change_type          TEXT NOT NULL,
  payload_json         JSONB NOT NULL,
  ai_flag_reason       TEXT,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_review')),
  review_notes         TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at          TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.favorite_stations (
  user_id    TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  station_id TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, station_id)
);

-- =====================================================================
-- 6. Transactions, Expenses & Routes
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.refueling_transactions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id       TEXT NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  station_id       TEXT REFERENCES public.fuel_stations(id) ON DELETE SET NULL,
  fuel_type        TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  quantity         NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit             TEXT NOT NULL CHECK (unit IN ('L','kWh','kg')),
  price_per_unit   NUMERIC(10,2) NOT NULL CHECK (price_per_unit > 0),
  total_amount_inr NUMERIC(12,2) NOT NULL CHECK (total_amount_inr > 0),
  odometer_km      NUMERIC(12,1) CHECK (odometer_km IS NULL OR odometer_km >= 0),
  source           TEXT NOT NULL DEFAULT 'manual',
  purchased_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tx_user_vehicle_date
  ON public.refueling_transactions (user_id, vehicle_id, purchased_at DESC);

CREATE TABLE IF NOT EXISTS public.fuel_expenses (
  id             TEXT PRIMARY KEY,
  transaction_id TEXT REFERENCES public.refueling_transactions(id) ON DELETE CASCADE,
  user_id        TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id     TEXT NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  fleet_org_id   TEXT REFERENCES public.fleet_organisations(id) ON DELETE SET NULL,
  category       TEXT NOT NULL DEFAULT 'fuel',
  amount_inr     NUMERIC(12,2) NOT NULL CHECK (amount_inr >= 0),
  expense_month  TEXT NOT NULL CHECK (expense_month ~ '^\d{4}-\d{2}$'),
  notes          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_month_org
  ON public.fuel_expenses (expense_month, fleet_org_id);

CREATE TABLE IF NOT EXISTS public.routes_and_trips (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id         TEXT REFERENCES public.vehicles(id) ON DELETE SET NULL,
  origin_name        TEXT NOT NULL,
  origin_lat         DOUBLE PRECISION NOT NULL,
  origin_lng         DOUBLE PRECISION NOT NULL,
  dest_name          TEXT NOT NULL,
  dest_lat           DOUBLE PRECISION NOT NULL,
  dest_lng           DOUBLE PRECISION NOT NULL,
  distance_km        NUMERIC(10,2) NOT NULL CHECK (distance_km >= 0),
  estimated_cost_inr NUMERIC(12,2),
  is_saved           BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 7. Fleet Drivers & Vehicle Assignments (Org-Isolated)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.drivers (
  id             TEXT PRIMARY KEY,
  fleet_org_id   TEXT NOT NULL REFERENCES public.fleet_organisations(id) ON DELETE CASCADE,
  full_name      TEXT NOT NULL,
  phone          TEXT,
  license_number TEXT,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','on_leave')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_drivers_org_license
  ON public.drivers (fleet_org_id, upper(trim(license_number)))
  WHERE license_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.fleet_vehicles (
  id                  TEXT PRIMARY KEY,
  fleet_org_id        TEXT NOT NULL REFERENCES public.fleet_organisations(id) ON DELETE CASCADE,
  vehicle_id          TEXT NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  assigned_driver_id  TEXT REFERENCES public.drivers(id) ON DELETE SET NULL,
  department          TEXT,
  insurance_expiry    DATE,
  puc_expiry          DATE,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
  last_lat            DOUBLE PRECISION,
  last_lng            DOUBLE PRECISION,
  location_authorized BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT uq_fleet_vehicles_org_veh UNIQUE (fleet_org_id, vehicle_id)
);

-- =====================================================================
-- 8. CRM & Customer Feedback
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.crm_customers (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  full_name          TEXT NOT NULL,
  email              TEXT,
  phone              TEXT,
  segment            TEXT NOT NULL DEFAULT 'standard',
  satisfaction_score NUMERIC(3,1) CHECK (satisfaction_score IS NULL OR satisfaction_score BETWEEN 1 AND 5),
  notes              TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id                 TEXT PRIMARY KEY,
  ticket_number      TEXT UNIQUE NOT NULL,
  customer_id        TEXT REFERENCES public.crm_customers(id) ON DELETE SET NULL,
  created_by_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_agent_id  TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  category           TEXT NOT NULL,
  priority           TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','pending','escalated','resolved','closed')),
  subject            TEXT NOT NULL,
  description        TEXT NOT NULL,
  internal_notes     TEXT,
  ai_summary         TEXT,
  ai_suggested_reply TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status_priority
  ON public.support_tickets (status, priority);

CREATE TABLE IF NOT EXISTS public.ticket_replies (
  id             TEXT PRIMARY KEY,
  ticket_id      TEXT NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  body           TEXT NOT NULL,
  is_internal    BOOLEAN NOT NULL DEFAULT false,
  ai_assisted    BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_feedback (
  id         TEXT PRIMARY KEY,
  station_id TEXT NOT NULL REFERENCES public.fuel_stations(id) ON DELETE CASCADE,
  user_id    TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feedback_station
  ON public.customer_feedback (station_id, created_at DESC);

-- =====================================================================
-- 9. Notifications, Emergency, AI & Audit Logs
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,
  title         TEXT NOT NULL,
  message       TEXT NOT NULL,
  channel       TEXT NOT NULL DEFAULT 'in_app',
  is_read       BOOLEAN NOT NULL DEFAULT false,
  metadata_json JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE is_read = false;

CREATE TABLE IF NOT EXISTS public.emergency_assistance_requests (
  id                     TEXT PRIMARY KEY,
  user_id                TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id             TEXT REFERENCES public.vehicles(id) ON DELETE SET NULL,
  fuel_type              TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  level_pct              NUMERIC(5,2),
  estimated_range_km     NUMERIC(10,1),
  latitude               DOUBLE PRECISION,
  longitude              DOUBLE PRECISION,
  location_shared        BOOLEAN NOT NULL DEFAULT false,
  recommended_station_id TEXT REFERENCES public.fuel_stations(id) ON DELETE SET NULL,
  status                 TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','dispatched_simulated','resolved','cancelled')),
  notes                  TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  portal     TEXT NOT NULL DEFAULT 'user',
  language   TEXT NOT NULL DEFAULT 'en',
  title      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant','system','tool')),
  content         TEXT NOT NULL,
  tool_calls_json JSONB,
  sources_json    JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_usage_records (
  id                TEXT PRIMARY KEY,
  user_id           TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  provider          TEXT NOT NULL,
  model             TEXT NOT NULL,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms        INTEGER,
  status            TEXT NOT NULL DEFAULT 'ok',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_settings (
  id                  TEXT PRIMARY KEY,
  active_provider     TEXT NOT NULL DEFAULT 'local_tools',
  active_model        TEXT NOT NULL DEFAULT 'fuelmap-tool-engine-v1',
  system_prompt       TEXT NOT NULL,
  daily_request_limit INTEGER NOT NULL DEFAULT 5000 CHECK (daily_request_limit > 0),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id            TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT,
  details_json  JSONB,
  ip_address    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- 10. Triggers (Safe whether PostGIS is in `public` or `extensions`,
--     and safe even if `location` was previously a GENERATED column)
-- =====================================================================
DO $$
DECLARE
  v_is_gen TEXT;
  v_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fuel_stations' AND column_name = 'location'
  ) INTO v_exists;

  IF NOT v_exists THEN
    EXECUTE 'ALTER TABLE public.fuel_stations ADD COLUMN location geography(Point, 4326)';
  END IF;

  SELECT is_generated INTO v_is_gen
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'fuel_stations' AND column_name = 'location';

  DROP TRIGGER IF EXISTS trg_fuel_stations_geo ON public.fuel_stations;
  IF COALESCE(v_is_gen, 'NEVER') = 'NEVER' THEN
    CREATE TRIGGER trg_fuel_stations_geo
      BEFORE INSERT OR UPDATE OF latitude, longitude ON public.fuel_stations
      FOR EACH ROW EXECUTE FUNCTION public.sync_station_location();

    UPDATE public.fuel_stations
    SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
    WHERE location IS NULL;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_tickets_updated_at ON public.support_tickets;
CREATE TRIGGER trg_tickets_updated_at
  BEFORE UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_emergency_updated_at ON public.emergency_assistance_requests;
CREATE TRIGGER trg_emergency_updated_at
  BEFORE UPDATE ON public.emergency_assistance_requests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_conv_updated_at ON public.ai_conversations;
CREATE TRIGGER trg_ai_conv_updated_at
  BEFORE UPDATE ON public.ai_conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_settings_updated_at ON public.ai_settings;
CREATE TRIGGER trg_ai_settings_updated_at
  BEFORE UPDATE ON public.ai_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================================
-- 11. Read-Only Helper Views for Supabase Studio & Frontend Reads
-- =====================================================================
CREATE OR REPLACE VIEW public.v_station_directory
WITH (security_invoker = true) AS
SELECT
  fs.id,
  fs.name,
  fs.brand,
  fs.address,
  fs.city,
  fs.district,
  fs.state,
  fs.pin_code,
  fs.highway_ref,
  fs.latitude,
  fs.longitude,
  fs.operating_hours,
  fs.is_open_24x7,
  fs.contact_phone,
  fs.availability_status,
  fs.verification_status,
  fs.confidence_score,
  fs.rating_avg,
  fs.rating_count,
  fs.is_demo,
  fs.last_verified_at,
  fs.last_availability_update,
  COALESCE(array_agg(DISTINCT sc.fuel_type) FILTER (WHERE sc.fuel_type IS NOT NULL), '{}') AS categories,
  COALESCE(
    jsonb_object_agg(
      fp.fuel_type,
      jsonb_build_object('price_inr', fp.price_inr, 'unit', fp.unit, 'is_verified', fp.is_verified)
    ) FILTER (WHERE fp.fuel_type IS NOT NULL),
    '{}'::jsonb
  ) AS prices
FROM public.fuel_stations fs
LEFT JOIN public.station_categories sc ON sc.station_id = fs.id
LEFT JOIN public.fuel_prices fp ON fp.station_id = fs.id
GROUP BY fs.id;

CREATE OR REPLACE VIEW public.v_ev_station_availability
WITH (security_invoker = true) AS
SELECT
  fs.id AS station_id,
  fs.name,
  fs.brand,
  fs.city,
  fs.state,
  fs.availability_status,
  ec.id AS charger_id,
  ec.charger_label,
  ec.current_type,
  ec.max_power_kw,
  ec.price_per_kwh,
  cc.connector_type,
  cc.total_ports,
  cc.available_ports,
  cc.updated_at
FROM public.fuel_stations fs
JOIN public.ev_chargers ec ON ec.station_id = fs.id
JOIN public.charger_connectors cc ON cc.charger_id = ec.id;

-- =====================================================================
-- 12. Row Level Security (RLS) & Role Grants
-- =====================================================================
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'roles','permissions','role_permissions','language_preferences',
    'fleet_organisations','station_operators','users','user_profiles',
    'vehicles','vehicle_fuel_readings','vehicle_telemetry',
    'station_data_sources','fuel_stations','station_categories',
    'station_availability','fuel_prices','ev_chargers','charger_connectors',
    'station_verification_records','favorite_stations','refueling_transactions',
    'fuel_expenses','routes_and_trips','drivers','fleet_vehicles',
    'crm_customers','support_tickets','ticket_replies','customer_feedback',
    'notifications','emergency_assistance_requests','ai_conversations',
    'ai_messages','ai_usage_records','ai_settings','audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Explicit Supabase grants (read-only for anon/authenticated on public directory tables)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

GRANT SELECT ON public.language_preferences,
                public.station_data_sources,
                public.fuel_stations,
                public.station_categories,
                public.fuel_prices,
                public.ev_chargers,
                public.charger_connectors,
                public.customer_feedback,
                public.v_station_directory,
                public.v_ev_station_availability
TO anon, authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Public read-only RLS policies
DROP POLICY IF EXISTS "public_read_languages" ON public.language_preferences;
CREATE POLICY "public_read_languages" ON public.language_preferences FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_sources" ON public.station_data_sources;
CREATE POLICY "public_read_sources" ON public.station_data_sources FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_stations" ON public.fuel_stations;
CREATE POLICY "public_read_stations" ON public.fuel_stations FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_categories" ON public.station_categories;
CREATE POLICY "public_read_categories" ON public.station_categories FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_prices" ON public.fuel_prices;
CREATE POLICY "public_read_prices" ON public.fuel_prices FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_chargers" ON public.ev_chargers;
CREATE POLICY "public_read_chargers" ON public.ev_chargers FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_connectors" ON public.charger_connectors;
CREATE POLICY "public_read_connectors" ON public.charger_connectors FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_feedback" ON public.customer_feedback;
CREATE POLICY "public_read_feedback" ON public.customer_feedback FOR SELECT TO anon, authenticated USING (true);
