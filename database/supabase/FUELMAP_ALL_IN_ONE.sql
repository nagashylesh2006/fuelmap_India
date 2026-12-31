-- =====================================================================
-- FUELMAP INDIA — ALL-IN-ONE SUPABASE SETUP (SCHEMA + CLEAN + SEED)
-- Paste this entire file into: Supabase Dashboard -> SQL Editor -> Run
-- Works whether PostGIS is installed in public OR extensions schema.
-- Safe & idempotent: zero TEMP tables, zero duplicate-key errors.
-- =====================================================================

-- =====================================================================
-- FUELMAP INDIA â€” 001: Supabase-Native PostgreSQL + PostGIS Schema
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
--   6. 100% idempotent â€” safe to re-run in Supabase Studio.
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


-- =====================================================================
-- FUELMAP INDIA â€” 002: Deduplicate, Clean & Optimize (Supabase/Postgres)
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
--    Uses a single self-contained DO block (no TEMP TABLE â€” safe with Supabase SQL Editor / PgBouncer).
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


-- =====================================================================
-- FUELMAP INDIA â€” 003: Complete Duplicate-Free Seed Data (Supabase)
-- =====================================================================
-- Covers ALL 44 unique India-wide stations (Petrol, Diesel, EV, CNG,
-- Hydrogen) across metros, tier-2 hubs & national highways, plus roles,
-- permissions, 8 languages, fleet orgs, operators, data sources, EV
-- chargers/connectors, AI settings, verification records & CRM demos.
--
-- Note on demo user passwords:
-- To create/sync user login accounts with valid Node `scrypt` password
-- hashes for `FuelMap@2026`, run from the project root once
-- SUPABASE_SERVICE_ROLE_KEY is set in .env:
--   npm --prefix server run supabase:push-demo
--
-- Fully idempotent (`ON CONFLICT DO NOTHING`): safe to run repeatedly.
-- =====================================================================

BEGIN;

-- 1. Roles
INSERT INTO public.roles (id, slug, name, description) VALUES
  ('role-super-admin',   'super_admin',      'Super Administrator',   'Full platform control including RBAC and AI settings'),
  ('role-company-admin', 'company_admin',    'Company Administrator', 'Platform operations, station verification and analytics'),
  ('role-crm-agent',     'crm_agent',        'CRM Support Agent',     'Customer profiles, ticket management and AI reply copilot'),
  ('role-operator',      'station_operator', 'Station Operator',      'Manage own stations, availability, prices and EV chargers'),
  ('role-fleet-admin',   'fleet_admin',      'Fleet Administrator',   'Manage isolated fleet organisation vehicles, drivers and expenses'),
  ('role-owner',         'vehicle_owner',    'Vehicle Owner',         'Personal vehicles, fuel monitoring, map, routes and emergency')
ON CONFLICT DO NOTHING;

-- 2. Permissions & Role Mappings
INSERT INTO public.permissions (id, slug, module, description) VALUES
  ('perm-veh-own',    'vehicles.manage_own', 'vehicles', 'Add/edit/delete own vehicles'),
  ('perm-st-read',    'stations.read',       'stations', 'Search and view fuel stations'),
  ('perm-st-own',     'stations.manage_own', 'operator', 'Update own station status and prices'),
  ('perm-st-verify',  'stations.verify',     'admin',    'Approve/reject station verification records'),
  ('perm-fleet-org',  'fleet.manage_org',    'fleet',    'Manage organisation fleet vehicles and drivers'),
  ('perm-crm-mgr',    'crm.manage',          'crm',      'Manage customer records and support tickets'),
  ('perm-adm-ov',     'admin.overview',      'admin',    'View company administration dashboard'),
  ('perm-adm-rbac',   'admin.rbac',          'admin',    'Manage roles and permissions'),
  ('perm-adm-ai',     'admin.ai_config',     'ai',       'Configure AI provider, prompts and usage limits')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id) VALUES
  ('role-owner', 'perm-veh-own'), ('role-fleet-admin', 'perm-veh-own'), ('role-company-admin', 'perm-veh-own'), ('role-super-admin', 'perm-veh-own'),
  ('role-owner', 'perm-st-read'), ('role-fleet-admin', 'perm-st-read'), ('role-operator', 'perm-st-read'), ('role-crm-agent', 'perm-st-read'), ('role-company-admin', 'perm-st-read'), ('role-super-admin', 'perm-st-read'),
  ('role-operator', 'perm-st-own'), ('role-super-admin', 'perm-st-own'),
  ('role-company-admin', 'perm-st-verify'), ('role-super-admin', 'perm-st-verify'),
  ('role-fleet-admin', 'perm-fleet-org'), ('role-super-admin', 'perm-fleet-org'),
  ('role-crm-agent', 'perm-crm-mgr'), ('role-company-admin', 'perm-crm-mgr'), ('role-super-admin', 'perm-crm-mgr'),
  ('role-company-admin', 'perm-adm-ov'), ('role-super-admin', 'perm-adm-ov'),
  ('role-super-admin', 'perm-adm-rbac'),
  ('role-company-admin', 'perm-adm-ai'), ('role-super-admin', 'perm-adm-ai')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 3. Languages (8 Indian Languages)
INSERT INTO public.language_preferences (code, native_name, english_name, is_enabled, rtl) VALUES
  ('en', 'English', 'English', true, false),
  ('hi', 'à¤¹à¤¿à¤¨à¥à¤¦à¥€', 'Hindi', true, false),
  ('ta', 'à®¤à®®à®¿à®´à¯', 'Tamil', true, false),
  ('te', 'à°¤à±†à°²à±à°—à±', 'Telugu', true, false),
  ('kn', 'à²•à²¨à³à²¨à²¡', 'Kannada', true, false),
  ('ml', 'à´®à´²à´¯à´¾à´³à´‚', 'Malayalam', true, false),
  ('bn', 'à¦¬à¦¾à¦‚à¦²à¦¾', 'Bengali', true, false),
  ('mr', 'à¤®à¤°à¤¾à¤ à¥€', 'Marathi', true, false)
ON CONFLICT DO NOTHING;

-- 4. Fleet Organisations (Multi-tenant isolated)
INSERT INTO public.fleet_organisations (id, name, gst_ref, city, state, monthly_budget_inr) VALUES
  ('org-deccan-001',   'Deccan Logistics Pvt Ltd', '29AABCD1234E1Z5', 'Bengaluru', 'Karnataka',   450000),
  ('org-sahyadri-002', 'Sahyadri Cold Chain LLP',  '27AABCS5678F1Z2', 'Pune',      'Maharashtra', 320000)
ON CONFLICT DO NOTHING;

-- 5. Station Operators
INSERT INTO public.station_operators (id, business_name, brand, contact_name, contact_email, contact_phone, license_ref, is_verified) VALUES
  ('op-iocl-west',    'Western Highway Fuels Pvt Ltd', 'IndianOil',            'Rajesh Kulkarni', 'operator@fuelmap.in', '+91 98201 44510', 'MH-PESO-2024-8821', true),
  ('op-tatapower-ev', 'VoltGrid EV Infra India',       'Tata Power EZ Charge', 'Meera Nair',      'evops@fuelmap.in',    '+91 98450 22918', 'KA-EV-2025-1104',   true),
  ('op-igl-ncr',      'Capital CNG Retail Network',    'IGL',                  'Vikram Sethi',    'cngops@fuelmap.in',   '+91 98110 77320', 'DL-PNG-2023-4490',  true)
ON CONFLICT DO NOTHING;

-- 6. Data Sources
INSERT INTO public.station_data_sources (id, name, source_type, trust_weight, last_sync_at) VALUES
  ('src-govt-open',    'MoPNG Open Directory (Demo Snapshot)',   'govt_open_data',      0.85, now()),
  ('src-operator-api', 'Authorised Operator Feed (Simulated)',   'operator_api',        0.92, now()),
  ('src-ev-network',   'EV Network OCPI Adapter (Simulated)',    'ev_network_api',      0.90, now()),
  ('src-operator-sub', 'Operator Portal Submissions',            'operator_submission', 0.78, now()),
  ('src-user-report',  'Community Crowd Reports',                'user_report',         0.55, now()),
  ('src-demo-seed',    'FUELMAP Demo Reference Dataset',         'demo_seed',           0.60, now())
ON CONFLICT DO NOTHING;

-- 7. Fleet Drivers (unique per org + license_number)
INSERT INTO public.drivers (id, fleet_org_id, full_name, phone, license_number, status) VALUES
  ('drv-1', 'org-deccan-001',   'Mahesh Gowda',  '+91 99012 34561', 'KA01 20180044123', 'active'),
  ('drv-2', 'org-deccan-001',   'Suresh Babu',   '+91 99012 34562', 'KA03 20190022987', 'active'),
  ('drv-3', 'org-deccan-001',   'Prakash Nair',  '+91 99012 34563', 'KA05 20200077611', 'active'),
  ('drv-4', 'org-sahyadri-002', 'Ganesh Shinde', '+91 98230 11224', 'MH12 20170088112', 'active')
ON CONFLICT DO NOTHING;

-- 8. ALL 44 Unique India-Wide Fuel Stations (trigger auto-populates PostGIS `location`)
INSERT INTO public.fuel_stations (
  id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code, highway_ref,
  latitude, longitude, operating_hours, is_open_24x7, contact_phone, facilities_json, rating_avg, rating_count,
  availability_status, verification_status, confidence_score, last_verified_at, last_availability_update, is_demo
) VALUES
  -- Bengaluru & Mysuru Corridor
  ('st-blr-01', 'op-iocl-west',    'src-operator-api', 'IndianOil COCO MG Road Hub',                     'IndianOil',            'MG Road, near Trinity Circle',                'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560001', 'NH-44',           12.9734, 77.6199, '24 Hours',      true,  '+91 80 2558 1120', '["Air/Nitrogen","Restrooms","UPI/Cards","Drinking Water"]',            4.4, 184, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-blr-02', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge â€” Indiranagar 100ft',       'Tata Power EZ Charge', '100 Feet Road, HAL 2nd Stage',                'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560038', NULL,              12.9719, 77.6412, '24 Hours',      true,  '+91 80 4122 8890', '["Cafe","Waiting Lounge","Restrooms","Wi-Fi","UPI/Cards"]',            4.6, 242, 'available',   'verified_live',      0.96, now(), now(), true),
  ('st-blr-03', 'op-tatapower-ev', 'src-ev-network',   'Zeon Charging â€” Electronic City Toll',           'Zeon Charging',        'Hosur Road, Phase 1 Elevated Toll Plaza',     'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560100', 'NH-44',           12.8456, 77.6603, '24 Hours',      true,  '+91 80 4899 3021', '["Food Court","Restrooms","Parking","UPI/Cards"]',                     4.5, 198, 'limited',     'recently_confirmed', 0.88, now(), now(), true),
  ('st-blr-04', NULL,              'src-operator-sub', 'GAIL Gas CNG â€” Whitefield ITPL',                 'GAIL Gas',             'Whitefield Main Rd, Near Hope Farm',          'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560066', NULL,              12.9850, 77.7366, '06:00 â€“ 23:00', false, '+91 80 2845 7711', '["Air/Nitrogen","UPI/Cards","Drinking Water"]',                        3.9,  91, 'limited',     'operator_reported',  0.76, now(), now(), true),
  ('st-blr-05', NULL,              'src-user-report',  'BPCL Highway Service â€” Nelamangala',             'BPCL',                 'Tumakuru Road, NH-48 Junction',               'Nelamangala',        'Bengaluru Rural',     'Karnataka',        '562123', 'NH-48',           13.0991, 77.3917, '24 Hours',      true,  '+91 80 2772 3109', '["Truck Parking","Restrooms","Dhaba","Air/Nitrogen"]',                 4.1, 112, 'available',   'recently_confirmed', 0.81, now(), now(), true),
  ('st-blr-06', NULL,              'src-demo-seed',    'HPCL Service Point â€” Yelahanka Bypass',          'HPCL',                 'Bellary Road, Near Kogilu Cross',             'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560064', 'NH-44',           13.0968, 77.5994, '06:00 â€“ 22:30', false, '+91 80 2856 0041', '["Air/Nitrogen"]',                                                     3.7,  45, 'unknown',     'stale',              0.31, now() - interval '19 days', now() - interval '19 days', true),
  ('st-mys-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge â€” Mysuru Expressway',       'Tata Power EZ Charge', 'NH-275, Ramanagara Wayside Amenity',          'Ramanagara',         'Ramanagara',          'Karnataka',        '562159', 'NH-275',          12.7209, 77.2799, '24 Hours',      true,  '+91 80 2727 4412', '["Food Court","Restrooms","Parking"]',                                 4.3,  87, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-ixm-01', NULL,              'src-govt-open',    'MRPL Highway Fuel Stop â€” Surathkal NH-66',       'MRPL',                 'NH-66 Coastal Highway, Surathkal',            'Mangaluru',          'Dakshina Kannada',    'Karnataka',        '575014', 'NH-66',           13.0068, 74.7943, '24 Hours',      true,  '+91 824 247 8810', '["Air/Nitrogen","Restrooms","Truck Parking","UPI/Cards"]',             4.3, 121, 'available',   'recently_confirmed', 0.86, now(), now(), true),

  -- Mumbai, Navi Mumbai, Pune, Nashik & Nagpur (Maharashtra)
  ('st-mum-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Bandra Kurla Express',                 'IndianOil',            'BKC Main Avenue, Bandra East',                'Mumbai',             'Mumbai Suburban',     'Maharashtra',      '400051', NULL,              19.0653, 72.8687, '24 Hours',      true,  '+91 22 2659 4410', '["Air/Nitrogen","Restrooms","Convenience Store","UPI/Cards"]',         4.5, 312, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-mum-02', 'op-tatapower-ev', 'src-ev-network',   'Jio-bp pulse â€” Vashi Palm Beach',                'Jio-bp pulse',         'Palm Beach Road, Sector 19D, Vashi',          'Navi Mumbai',        'Thane',               'Maharashtra',      '400703', 'NH-48',           19.0771, 72.9986, '24 Hours',      true,  '+91 22 2789 5511', '["Cafe","Restrooms","Wi-Fi","UPI/Cards"]',                             4.7, 215, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-mum-03', 'op-iocl-west',    'src-operator-sub', 'Mahanagar Gas CNG â€” Khalapur Food Mall',         'MGL',                  'Mumbaiâ€“Pune Expressway, KM 42',               'Khalapur',           'Raigad',              'Maharashtra',      '410202', 'Mumbai-Pune Exp', 18.8136, 73.2859, '24 Hours',      true,  '+91 2192 274 301', '["Food Court","Restrooms","Parking","EV Charging"]',                   4.3, 428, 'available',   'recently_confirmed', 0.89, now(), now(), true),
  ('st-pun-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EV â€” Hinjawadi Phase 2',              'Tata Power EZ Charge', 'Rajiv Gandhi Infotech Park, Phase 2',         'Pune',               'Pune',                'Maharashtra',      '411057', 'NH-48',           18.5913, 73.7389, '24 Hours',      true,  '+91 20 6721 9088', '["Lounge","Restrooms","Security","UPI/Cards"]',                        4.4, 164, 'limited',     'verified_live',      0.91, now(), now(), true),
  ('st-pun-02', NULL,              'src-govt-open',    'HPCL Auto Care â€” Wakad Bypass',                  'HPCL',                 'Mumbaiâ€“Bengaluru Highway, Wakad',             'Pune',               'Pune',                'Maharashtra',      '411057', 'NH-48',           18.5987, 73.7684, '24 Hours',      true,  '+91 20 2727 8911', '["Air/Nitrogen","Restrooms","Service Bay","UPI/Cards"]',               4.2, 149, 'available',   'operator_reported',  0.84, now(), now(), true),
  ('st-nag-01', NULL,              'src-govt-open',    'BPCL Zero Mile Highway Plaza â€” Nagpur',          'BPCL',                 'Wardha Road, NH-44 Interchange',              'Nagpur',             'Nagpur',              'Maharashtra',      '440015', 'NH-44',           21.1066, 79.0642, '24 Hours',      true,  '+91 712 228 4501', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen","UPI/Cards"]',     4.3, 156, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-nsk-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Agro Corridor â€” Ambad Nashik',         'IndianOil',            'Mumbaiâ€“Agra NH-3, Ambad MIDC',                'Nashik',             'Nashik',              'Maharashtra',      '422010', 'NH-60',           19.9544, 73.7327, '24 Hours',      true,  '+91 253 238 4412', '["Truck Parking","Restrooms","Air/Nitrogen","UPI/Cards"]',             4.2, 112, 'available',   'verified_live',      0.91, now(), now(), true),

  -- Delhi NCR, Haryana, UP, Punjab, Chandigarh, Uttarakhand
  ('st-del-01', 'op-igl-ncr',      'src-operator-api', 'IGL CNG & Petrol Hub â€” Connaught Place',         'IGL',                  'Baba Kharak Singh Marg, CP',                  'New Delhi',          'New Delhi',           'Delhi',            '110001', NULL,              28.6289, 77.2111, '24 Hours',      true,  '+91 11 2334 7810', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.2, 274, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-del-02', NULL,              'src-govt-open',    'IndianOil R&D Hydrogen Dispensing Pilot',        'IndianOil',            'Sector 13, Faridabad (Demo Pilot Station)',  'Faridabad',          'Faridabad',           'Haryana',          '121007', 'NH-19',           28.3974, 77.3198, '09:00 â€“ 18:00', false, '+91 129 229 4501', '["Safety Desk","Pilot Fleet Bay","Authorised Entry"]',                 4.8,  19, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-del-03', 'op-tatapower-ev', 'src-ev-network',   'Statiq EV Hub â€” CyberHub Gurugram',              'Statiq',               'DLF Cyber City, NH-48 Service Lane',          'Gurugram',           'Gurugram',            'Haryana',          '122002', 'NH-48',           28.4949, 77.0895, '24 Hours',      true,  '+91 124 410 9932', '["Food Court","Restrooms","Valet","Wi-Fi"]',                           4.6, 206, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-del-04', 'op-igl-ncr',      'src-operator-sub', 'IGL CNG Mega Station â€” Noida Expressway',        'IGL',                  'Sector 132, Noidaâ€“Greater Noida Expressway',  'Noida',              'Gautam Buddha Nagar', 'Uttar Pradesh',    '201304', 'Yamuna Exp',      28.5112, 77.3761, '24 Hours',      true,  '+91 120 432 8810', '["Air/Nitrogen","Waiting Area","UPI/Cards"]',                          4.0, 138, 'unavailable', 'operator_reported',  0.85, now(), now(), true),
  ('st-chd-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EV â€” Sector 17 Chandigarh',           'Tata Power EZ Charge', 'Madhya Marg, Sector 17',                      'Chandigarh',         'Chandigarh',          'Chandigarh',       '160017', NULL,              30.7410, 76.7830, '24 Hours',      true,  '+91 172 270 1122', '["Parking","Restrooms","UPI/Cards"]',                                  4.4, 118, 'available',   'verified_live',      0.91, now(), now(), true),
  ('st-lko-01', NULL,              'src-operator-sub', 'Green Gas CNG â€” Gomti Nagar',                    'Green Gas',            'Shaheed Path, Vibhuti Khand',                 'Lucknow',            'Lucknow',             'Uttar Pradesh',    '226010', 'NH-27',           26.8620, 81.0050, '24 Hours',      true,  '+91 522 401 2299', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.0,  95, 'limited',     'operator_reported',  0.79, now(), now(), true),
  ('st-ixc-01', 'op-tatapower-ev', 'src-ev-network',   'Jio-bp pulse â€” Rajpur Road Dehradun',            'Jio-bp pulse',         'Rajpur Road, Jakhan Crossing',                'Dehradun',           'Dehradun',            'Uttarakhand',      '248001', 'NH-7',            30.3609, 78.0664, '24 Hours',      true,  '+91 135 273 4190', '["Cafe","Restrooms","Parking","UPI/Cards"]',                           4.5, 109, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-ldh-01', 'op-igl-ncr',      'src-operator-sub', 'HPCL GT Road Energy Hub â€” Ludhiana',             'HPCL',                 'NH-44 Grand Trunk Road, Sahnewal',            'Ludhiana',           'Ludhiana',            'Punjab',           '141120', 'NH-44',           30.8424, 75.9735, '24 Hours',      true,  '+91 161 284 5510', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen"]',                 4.1, 139, 'available',   'operator_reported',  0.83, now(), now(), true),

  -- Tamil Nadu & Kerala
  ('st-chn-01', 'op-iocl-west',    'src-operator-api', 'IndianOil COCO Anna Salai',                      'IndianOil',            'Anna Salai, Teynampet',                       'Chennai',            'Chennai',             'Tamil Nadu',       '600018', 'NH-45',           13.0418, 80.2496, '24 Hours',      true,  '+91 44 2434 1122', '["Air/Nitrogen","Restrooms","Drinking Water","UPI/Cards"]',            4.4, 230, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-chn-02', 'op-tatapower-ev', 'src-ev-network',   'Zeon Charging â€” OMR Sholinganallur',             'Zeon Charging',        'Old Mahabalipuram Road, Elcot Ave',           'Chennai',            'Chennai',             'Tamil Nadu',       '600119', NULL,              12.9010, 80.2279, '24 Hours',      true,  '+91 44 4012 7788', '["Cafe","Restrooms","Parking","UPI/Cards"]',                           4.6, 158, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-chn-03', NULL,              'src-govt-open',    'AG&P Pratham CNG â€” Poonamallee Bypass',          'AG&P Pratham',         'Chennaiâ€“Bengaluru NH-48, Poonamallee',        'Chennai',            'Tiruvallur',          'Tamil Nadu',       '600056', 'NH-48',           13.0473, 80.0945, '06:00 â€“ 22:00', false, '+91 44 2627 3399', '["Air/Nitrogen","UPI/Cards"]',                                         4.0,  66, 'available',   'recently_confirmed', 0.80, now(), now(), true),
  ('st-cbe-01', 'op-tatapower-ev', 'src-ev-network',   'BPCL eDrive â€” Avinashi Road Coimbatore',         'BPCL',                 'Avinashi Road, Peelamedu',                    'Coimbatore',         'Coimbatore',          'Tamil Nadu',       '641004', 'NH-544',          11.0285, 77.0029, '24 Hours',      true,  '+91 422 257 6610', '["Cafe","Restrooms","Air/Nitrogen","UPI/Cards"]',                      4.5, 134, 'available',   'recently_confirmed', 0.89, now(), now(), true),
  ('st-mdu-01', NULL,              'src-govt-open',    'IOCL Madurai Ring Road Plaza',                   'IndianOil',            'NH-44 Bypass, Mattuthavani',                  'Madurai',            'Madurai',             'Tamil Nadu',       '625007', 'NH-44',            9.9510, 78.1560, '24 Hours',      true,  '+91 452 258 4410', '["Restrooms","Dhaba","Truck Parking","Air/Nitrogen"]',                 4.1,  93, 'available',   'operator_reported',  0.82, now(), now(), true),
  ('st-trz-01', NULL,              'src-govt-open',    'BPCL Trichy Bypass Highway Plaza',               'BPCL',                 'NH-45, Panjappur Integrated Corridor',        'Tiruchirappalli',    'Tiruchirappalli',     'Tamil Nadu',       '620012', 'NH-45',           10.7589, 78.6656, '24 Hours',      true,  '+91 431 241 7740', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen","UPI/Cards"]',     4.2, 104, 'available',   'recently_confirmed', 0.84, now(), now(), true),
  ('st-koc-01', 'op-tatapower-ev', 'src-ev-network',   'KSEB / Tata EV Station â€” Edappally',             'Tata Power EZ Charge', 'NH-66 Bypass, Near Lulu Junction',            'Kochi',              'Ernakulam',           'Kerala',           '682024', 'NH-66',           10.0261, 76.3085, '24 Hours',      true,  '+91 484 254 9001', '["Restrooms","Shopping Access","UPI/Cards"]',                          4.4, 176, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-trv-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge â€” Technopark Kazhakkoottam','Tata Power EZ Charge', 'NH-66 Bypass, Technopark Phase 1 Gate',       'Thiruvananthapuram', 'Thiruvananthapuram',  'Kerala',           '695581', 'NH-66',            8.5581, 76.8816, '24 Hours',      true,  '+91 471 270 6620', '["Waiting Lounge","Restrooms","Wi-Fi","UPI/Cards"]',                   4.6, 132, 'available',   'verified_live',      0.94, now(), now(), true),

  -- Telangana, Andhra Pradesh, Odisha, West Bengal, Assam, Bihar
  ('st-hyd-01', 'op-iocl-west',    'src-operator-api', 'HPCL Fuel & EV â€” HITEC City',                    'HPCL',                 'Madhapur Main Rd, Near Cyber Towers',         'Hyderabad',          'Rangareddy',          'Telangana',        '500081', NULL,              17.4486, 78.3908, '24 Hours',      true,  '+91 40 2311 4509', '["Restrooms","Cafe","UPI/Cards","Air/Nitrogen"]',                      4.5, 210, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-hyd-02', NULL,              'src-govt-open',    'Bhagyanagar Gas CNG â€” Shamshabad ORR',           'BGL',                  'Outer Ring Road Exit 16, Airport Rd',         'Hyderabad',          'Rangareddy',          'Telangana',        '501218', 'NH-44',           17.2403, 78.4294, '24 Hours',      true,  '+91 40 2400 8822', '["Parking","Restrooms","UPI/Cards"]',                                  4.2, 108, 'available',   'recently_confirmed', 0.86, now(), now(), true),
  ('st-vzg-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Mobility Plaza â€” Gajuwaka NH-16',      'IndianOil',            'NH-16 Highway Service Rd, Gajuwaka',          'Visakhapatnam',      'Visakhapatnam',       'Andhra Pradesh',   '530026', 'NH-16',           17.6868, 83.2185, '24 Hours',      true,  '+91 891 251 8820', '["Truck Parking","Restrooms","Air/Nitrogen","UPI/Cards"]',             4.3, 118, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-bhu-01', NULL,              'src-govt-open',    'BPCL Highway Care â€” Rasulgarh Square',           'BPCL',                 'NH-16, Rasulgarh Industrial Estate',          'Bhubaneswar',        'Khordha',             'Odisha',           '751010', 'NH-16',           20.2961, 85.8588, '24 Hours',      true,  '+91 674 258 3311', '["Air/Nitrogen","Restrooms","Cafe","UPI/Cards"]',                      4.2,  97, 'available',   'recently_confirmed', 0.85, now(), now(), true),
  ('st-kol-01', 'op-iocl-west',    'src-operator-api', 'BPCL Park Street Mobility Point',                'BPCL',                 'Park Street Crossing, AJC Bose Rd',           'Kolkata',            'Kolkata',             'West Bengal',      '700016', 'NH-16',           22.5488, 88.3536, '24 Hours',      true,  '+91 33 2229 4410', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.3, 194, 'available',   'recently_confirmed', 0.88, now(), now(), true),
  ('st-guw-01', NULL,              'src-govt-open',    'IOCL Brahmaputra Corridor â€” Guwahati',           'IndianOil',            'GS Road, Khanapara NH-27',                    'Guwahati',           'Kamrup Metro',        'Assam',            '781022', 'NH-27',           26.1180, 91.8160, '24 Hours',      true,  '+91 361 236 1122', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.2,  84, 'available',   'recently_confirmed', 0.82, now(), now(), true),
  ('st-pat-01', NULL,              'src-govt-open',    'GAIL CNG & IOCL â€” Bailey Road Danapur',          'IndianOil',            'Bailey Road, Near Saguna More',               'Patna',              'Patna',               'Bihar',            '801503', 'NH-30',           25.6152, 85.0419, '06:00 â€“ 23:00', false, '+91 612 242 5580', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             3.9,  74, 'available',   'operator_reported',  0.78, now(), now(), true),

  -- Gujarat, Rajasthan & Madhya Pradesh
  ('st-amd-01', NULL,              'src-govt-open',    'Adani Total Gas & Fuel â€” SG Highway',            'Adani Total Gas',      'Sarkhejâ€“Gandhinagar Highway, Prahlad Nagar',  'Ahmedabad',          'Ahmedabad',           'Gujarat',          '380015', 'NH-147',          23.0120, 72.5078, '24 Hours',      true,  '+91 79 2692 7701', '["Air/Nitrogen","Restrooms","Cafe","UPI/Cards"]',                      4.5, 264, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-srt-01', NULL,              'src-govt-open',    'Gujarat Gas & HPCL â€” Vesu Ring Road',            'HPCL',                 'VIP Road, Vesu, Outer Ring Junction',         'Surat',              'Surat',               'Gujarat',          '395007', 'NH-48',           21.1418, 72.7709, '24 Hours',      true,  '+91 261 227 4410', '["Air/Nitrogen","Restrooms","UPI/Cards","Drinking Water"]',            4.4, 146, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-vad-01', NULL,              'src-govt-open',    'Reliance Hydrogen Pilot â€” Jamnagar Corridor',    'Jio-bp (Pilot)',       'NH-48 Logistics Park, Vadodara (Demo)',       'Vadodara',           'Vadodara',            'Gujarat',          '390019', 'NH-48',           22.3072, 73.1812, '08:00 â€“ 20:00', false, '+91 265 251 8890', '["Authorised Fleet Bay","Safety Desk","Restrooms"]',                   4.6,  14, 'limited',     'operator_reported',  0.78, now(), now(), true),
  ('st-jai-01', NULL,              'src-govt-open',    'IOCL Green Energy Corridor â€” Jaipur NH-48',      'IndianOil',            'Ajmer Road, Bagru Highway Plaza',             'Jaipur',             'Jaipur',              'Rajasthan',        '303007', 'NH-48',           26.8290, 75.5620, '24 Hours',      true,  '+91 141 286 3301', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen"]',                 4.2, 142, 'available',   'operator_reported',  0.83, now(), now(), true),
  ('st-ind-01', NULL,              'src-operator-sub', 'Avantika Gas CNG & Petrol â€” Vijay Nagar',        'AGL',                  'AB Road, Scheme 54, Vijay Nagar',             'Indore',             'Indore',              'Madhya Pradesh',   '452010', 'NH-52',           22.7533, 75.8937, '24 Hours',      true,  '+91 731 255 9912', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.3, 164, 'available',   'operator_reported',  0.84, now(), now(), true),
  ('st-bpl-01', NULL,              'src-govt-open',    'HPCL Lakeview Energy Hub â€” MP Nagar',            'HPCL',                 'Hoshangabad Road, Zone-II, MP Nagar',         'Bhopal',             'Bhopal',              'Madhya Pradesh',   '462011', 'NH-46',           23.2313, 77.4326, '24 Hours',      true,  '+91 755 257 3102', '["Air/Nitrogen","Restrooms","Convenience Store","UPI/Cards"]',         4.1,  88, 'limited',     'operator_reported',  0.79, now(), now(), true)
ON CONFLICT DO NOTHING;

-- 9. Station Categories
INSERT INTO public.station_categories (station_id, fuel_type) VALUES
  ('st-blr-01','petrol'), ('st-blr-01','diesel'),
  ('st-blr-02','ev'),     ('st-blr-03','ev'),
  ('st-blr-04','petrol'), ('st-blr-04','cng'),
  ('st-blr-05','petrol'), ('st-blr-05','diesel'), ('st-blr-05','cng'),
  ('st-blr-06','petrol'), ('st-blr-06','diesel'),
  ('st-mys-01','ev'),     ('st-mys-01','petrol'), ('st-mys-01','diesel'),
  ('st-ixm-01','petrol'), ('st-ixm-01','diesel'), ('st-ixm-01','cng'),
  ('st-mum-01','petrol'), ('st-mum-01','diesel'), ('st-mum-01','cng'),
  ('st-mum-02','ev'),     ('st-mum-02','petrol'), ('st-mum-02','diesel'),
  ('st-mum-03','petrol'), ('st-mum-03','diesel'), ('st-mum-03','cng'), ('st-mum-03','ev'),
  ('st-pun-01','ev'),
  ('st-pun-02','petrol'), ('st-pun-02','diesel'), ('st-pun-02','cng'),
  ('st-nag-01','petrol'), ('st-nag-01','diesel'), ('st-nag-01','cng'), ('st-nag-01','ev'),
  ('st-nsk-01','petrol'), ('st-nsk-01','diesel'), ('st-nsk-01','cng'),
  ('st-del-01','petrol'), ('st-del-01','diesel'), ('st-del-01','cng'),
  ('st-del-02','hydrogen'),
  ('st-del-03','ev'),
  ('st-del-04','cng'),
  ('st-chd-01','petrol'), ('st-chd-01','diesel'), ('st-chd-01','ev'),
  ('st-lko-01','petrol'), ('st-lko-01','diesel'), ('st-lko-01','cng'),
  ('st-ixc-01','petrol'), ('st-ixc-01','diesel'), ('st-ixc-01','ev'),
  ('st-ldh-01','petrol'), ('st-ldh-01','diesel'), ('st-ldh-01','cng'),
  ('st-chn-01','petrol'), ('st-chn-01','diesel'),
  ('st-chn-02','ev'),
  ('st-chn-03','petrol'), ('st-chn-03','diesel'), ('st-chn-03','cng'),
  ('st-cbe-01','petrol'), ('st-cbe-01','diesel'), ('st-cbe-01','ev'),
  ('st-mdu-01','petrol'), ('st-mdu-01','diesel'), ('st-mdu-01','cng'),
  ('st-trz-01','petrol'), ('st-trz-01','diesel'), ('st-trz-01','ev'),
  ('st-koc-01','petrol'), ('st-koc-01','diesel'), ('st-koc-01','ev'),
  ('st-trv-01','ev'),
  ('st-hyd-01','petrol'), ('st-hyd-01','diesel'), ('st-hyd-01','ev'),
  ('st-hyd-02','petrol'), ('st-hyd-02','diesel'), ('st-hyd-02','cng'),
  ('st-vzg-01','petrol'), ('st-vzg-01','diesel'), ('st-vzg-01','ev'),
  ('st-bhu-01','petrol'), ('st-bhu-01','diesel'), ('st-bhu-01','cng'),
  ('st-kol-01','petrol'), ('st-kol-01','diesel'), ('st-kol-01','cng'), ('st-kol-01','ev'),
  ('st-guw-01','petrol'), ('st-guw-01','diesel'),
  ('st-pat-01','petrol'), ('st-pat-01','diesel'), ('st-pat-01','cng'),
  ('st-amd-01','petrol'), ('st-amd-01','diesel'), ('st-amd-01','cng'), ('st-amd-01','ev'),
  ('st-srt-01','petrol'), ('st-srt-01','diesel'), ('st-srt-01','cng'),
  ('st-vad-01','hydrogen'), ('st-vad-01','ev'),
  ('st-jai-01','petrol'), ('st-jai-01','diesel'), ('st-jai-01','cng'), ('st-jai-01','hydrogen'),
  ('st-ind-01','petrol'), ('st-ind-01','diesel'), ('st-ind-01','cng'),
  ('st-bpl-01','petrol'), ('st-bpl-01','diesel'), ('st-bpl-01','ev')
ON CONFLICT (station_id, fuel_type) DO NOTHING;

-- 10. Fuel Prices (Unique per station_id + fuel_type)
INSERT INTO public.fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type) VALUES
  ('fp-blr-01-p','st-blr-01','petrol',102.86,'L',true,'src-operator-api'),   ('fp-blr-01-d','st-blr-01','diesel',88.94,'L',true,'src-operator-api'),
  ('fp-blr-02-e','st-blr-02','ev',18.50,'kWh',true,'src-ev-network'),
  ('fp-blr-03-e','st-blr-03','ev',21.00,'kWh',true,'src-ev-network'),
  ('fp-blr-04-p','st-blr-04','petrol',102.92,'L',false,'src-operator-sub'),  ('fp-blr-04-c','st-blr-04','cng',85.00,'kg',false,'src-operator-sub'),
  ('fp-blr-05-p','st-blr-05','petrol',102.95,'L',true,'src-user-report'),    ('fp-blr-05-d','st-blr-05','diesel',89.02,'L',true,'src-user-report'), ('fp-blr-05-c','st-blr-05','cng',85.50,'kg',true,'src-user-report'),
  ('fp-blr-06-p','st-blr-06','petrol',102.86,'L',false,'src-demo-seed'),     ('fp-blr-06-d','st-blr-06','diesel',88.94,'L',false,'src-demo-seed'),
  ('fp-mys-01-e','st-mys-01','ev',19.00,'kWh',true,'src-ev-network'),        ('fp-mys-01-p','st-mys-01','petrol',103.10,'L',true,'src-ev-network'), ('fp-mys-01-d','st-mys-01','diesel',89.20,'L',true,'src-ev-network'),
  ('fp-ixm-01-p','st-ixm-01','petrol',102.31,'L',true,'src-govt-open'),      ('fp-ixm-01-d','st-ixm-01','diesel',88.42,'L',true,'src-govt-open'),   ('fp-ixm-01-c','st-ixm-01','cng',85.00,'kg',true,'src-govt-open'),
  ('fp-mum-01-p','st-mum-01','petrol',103.44,'L',true,'src-operator-api'),   ('fp-mum-01-d','st-mum-01','diesel',89.97,'L',true,'src-operator-api'), ('fp-mum-01-c','st-mum-01','cng',77.00,'kg',true,'src-operator-api'),
  ('fp-mum-02-e','st-mum-02','ev',17.90,'kWh',true,'src-ev-network'),        ('fp-mum-02-p','st-mum-02','petrol',103.40,'L',true,'src-ev-network'), ('fp-mum-02-d','st-mum-02','diesel',89.92,'L',true,'src-ev-network'),
  ('fp-mum-03-p','st-mum-03','petrol',103.55,'L',true,'src-operator-sub'),   ('fp-mum-03-d','st-mum-03','diesel',90.05,'L',true,'src-operator-sub'), ('fp-mum-03-c','st-mum-03','cng',77.00,'kg',true,'src-operator-sub'), ('fp-mum-03-e','st-mum-03','ev',20.00,'kWh',true,'src-operator-sub'),
  ('fp-pun-01-e','st-pun-01','ev',18.00,'kWh',true,'src-ev-network'),
  ('fp-pun-02-p','st-pun-02','petrol',103.89,'L',false,'src-govt-open'),     ('fp-pun-02-d','st-pun-02','diesel',90.42,'L',false,'src-govt-open'), ('fp-pun-02-c','st-pun-02','cng',86.00,'kg',false,'src-govt-open'),
  ('fp-nag-01-p','st-nag-01','petrol',103.98,'L',true,'src-govt-open'),      ('fp-nag-01-d','st-nag-01','diesel',90.52,'L',true,'src-govt-open'), ('fp-nag-01-c','st-nag-01','cng',89.20,'kg',true,'src-govt-open'), ('fp-nag-01-e','st-nag-01','ev',18.00,'kWh',true,'src-govt-open'),
  ('fp-nsk-01-p','st-nsk-01','petrol',103.62,'L',true,'src-operator-api'),   ('fp-nsk-01-d','st-nsk-01','diesel',90.14,'L',true,'src-operator-api'), ('fp-nsk-01-c','st-nsk-01','cng',86.20,'kg',true,'src-operator-api'),
  ('fp-del-01-p','st-del-01','petrol',94.72,'L',true,'src-operator-api'),    ('fp-del-01-d','st-del-01','diesel',87.62,'L',true,'src-operator-api'), ('fp-del-01-c','st-del-01','cng',75.09,'kg',true,'src-operator-api'),
  ('fp-del-02-h','st-del-02','hydrogen',520.00,'kg',true,'src-govt-open'),
  ('fp-del-03-e','st-del-03','ev',16.50,'kWh',true,'src-ev-network'),
  ('fp-del-04-c','st-del-04','cng',79.70,'kg',false,'src-operator-sub'),
  ('fp-chd-01-p','st-chd-01','petrol',94.24,'L',true,'src-ev-network'),      ('fp-chd-01-d','st-chd-01','diesel',82.40,'L',true,'src-ev-network'), ('fp-chd-01-e','st-chd-01','ev',15.50,'kWh',true,'src-ev-network'),
  ('fp-lko-01-p','st-lko-01','petrol',94.65,'L',false,'src-operator-sub'),   ('fp-lko-01-d','st-lko-01','diesel',87.76,'L',false,'src-operator-sub'), ('fp-lko-01-c','st-lko-01','cng',92.00,'kg',false,'src-operator-sub'),
  ('fp-ixc-01-p','st-ixc-01','petrol',93.45,'L',true,'src-ev-network'),      ('fp-ixc-01-d','st-ixc-01','diesel',88.32,'L',true,'src-ev-network'), ('fp-ixc-01-e','st-ixc-01','ev',17.50,'kWh',true,'src-ev-network'),
  ('fp-ldh-01-p','st-ldh-01','petrol',97.43,'L',false,'src-operator-sub'),   ('fp-ldh-01-d','st-ldh-01','diesel',87.92,'L',false,'src-operator-sub'), ('fp-ldh-01-c','st-ldh-01','cng',82.80,'kg',false,'src-operator-sub'),
  ('fp-chn-01-p','st-chn-01','petrol',100.75,'L',true,'src-operator-api'),   ('fp-chn-01-d','st-chn-01','diesel',92.34,'L',true,'src-operator-api'),
  ('fp-chn-02-e','st-chn-02','ev',19.50,'kWh',true,'src-ev-network'),
  ('fp-chn-03-p','st-chn-03','petrol',100.82,'L',true,'src-govt-open'),      ('fp-chn-03-d','st-chn-03','diesel',92.41,'L',true,'src-govt-open'), ('fp-chn-03-c','st-chn-03','cng',89.50,'kg',true,'src-govt-open'),
  ('fp-cbe-01-p','st-cbe-01','petrol',101.24,'L',true,'src-ev-network'),     ('fp-cbe-01-d','st-cbe-01','diesel',92.81,'L',true,'src-ev-network'), ('fp-cbe-01-e','st-cbe-01','ev',17.50,'kWh',true,'src-ev-network'),
  ('fp-mdu-01-p','st-mdu-01','petrol',101.35,'L',false,'src-govt-open'),     ('fp-mdu-01-d','st-mdu-01','diesel',92.92,'L',false,'src-govt-open'), ('fp-mdu-01-c','st-mdu-01','cng',90.00,'kg',false,'src-govt-open'),
  ('fp-trz-01-p','st-trz-01','petrol',101.21,'L',true,'src-govt-open'),      ('fp-trz-01-d','st-trz-01','diesel',92.79,'L',true,'src-govt-open'), ('fp-trz-01-e','st-trz-01','ev',18.50,'kWh',true,'src-govt-open'),
  ('fp-koc-01-p','st-koc-01','petrol',105.70,'L',true,'src-ev-network'),     ('fp-koc-01-d','st-koc-01','diesel',94.68,'L',true,'src-ev-network'), ('fp-koc-01-e','st-koc-01','ev',16.00,'kWh',true,'src-ev-network'),
  ('fp-trv-01-e','st-trv-01','ev',16.50,'kWh',true,'src-ev-network'),
  ('fp-hyd-01-p','st-hyd-01','petrol',107.41,'L',true,'src-operator-api'),   ('fp-hyd-01-d','st-hyd-01','diesel',95.65,'L',true,'src-operator-api'), ('fp-hyd-01-e','st-hyd-01','ev',18.20,'kWh',true,'src-operator-api'),
  ('fp-hyd-02-p','st-hyd-02','petrol',107.41,'L',true,'src-govt-open'),      ('fp-hyd-02-d','st-hyd-02','diesel',95.65,'L',true,'src-govt-open'), ('fp-hyd-02-c','st-hyd-02','cng',95.00,'kg',true,'src-govt-open'),
  ('fp-vzg-01-p','st-vzg-01','petrol',109.12,'L',true,'src-operator-api'),   ('fp-vzg-01-d','st-vzg-01','diesel',97.02,'L',true,'src-operator-api'), ('fp-vzg-01-e','st-vzg-01','ev',18.00,'kWh',true,'src-operator-api'),
  ('fp-bhu-01-p','st-bhu-01','petrol',101.06,'L',true,'src-govt-open'),      ('fp-bhu-01-d','st-bhu-01','diesel',92.64,'L',true,'src-govt-open'), ('fp-bhu-01-c','st-bhu-01','cng',89.00,'kg',true,'src-govt-open'),
  ('fp-kol-01-p','st-kol-01','petrol',104.95,'L',true,'src-operator-api'),   ('fp-kol-01-d','st-kol-01','diesel',91.76,'L',true,'src-operator-api'), ('fp-kol-01-c','st-kol-01','cng',85.20,'kg',true,'src-operator-api'), ('fp-kol-01-e','st-kol-01','ev',17.00,'kWh',true,'src-operator-api'),
  ('fp-guw-01-p','st-guw-01','petrol',98.18,'L',true,'src-govt-open'),       ('fp-guw-01-d','st-guw-01','diesel',89.48,'L',true,'src-govt-open'),
  ('fp-pat-01-p','st-pat-01','petrol',105.18,'L',false,'src-govt-open'),     ('fp-pat-01-d','st-pat-01','diesel',92.04,'L',false,'src-govt-open'), ('fp-pat-01-c','st-pat-01','cng',89.90,'kg',false,'src-govt-open'),
  ('fp-amd-01-p','st-amd-01','petrol',94.65,'L',true,'src-govt-open'),       ('fp-amd-01-d','st-amd-01','diesel',90.32,'L',true,'src-govt-open'), ('fp-amd-01-c','st-amd-01','cng',76.25,'kg',true,'src-govt-open'), ('fp-amd-01-e','st-amd-01','ev',15.80,'kWh',true,'src-govt-open'),
  ('fp-srt-01-p','st-srt-01','petrol',94.39,'L',true,'src-govt-open'),       ('fp-srt-01-d','st-srt-01','diesel',90.08,'L',true,'src-govt-open'), ('fp-srt-01-c','st-srt-01','cng',76.25,'kg',true,'src-govt-open'),
  ('fp-vad-01-h','st-vad-01','hydrogen',510.00,'kg',false,'src-govt-open'),  ('fp-vad-01-e','st-vad-01','ev',17.20,'kWh',false,'src-govt-open'),
  ('fp-jai-01-p','st-jai-01','petrol',104.88,'L',false,'src-govt-open'),     ('fp-jai-01-d','st-jai-01','diesel',90.36,'L',false,'src-govt-open'), ('fp-jai-01-c','st-jai-01','cng',89.00,'kg',false,'src-govt-open'), ('fp-jai-01-h','st-jai-01','hydrogen',540.00,'kg',false,'src-govt-open'),
  ('fp-ind-01-p','st-ind-01','petrol',106.48,'L',false,'src-operator-sub'),  ('fp-ind-01-d','st-ind-01','diesel',91.88,'L',false,'src-operator-sub'), ('fp-ind-01-c','st-ind-01','cng',84.50,'kg',false,'src-operator-sub'),
  ('fp-bpl-01-p','st-bpl-01','petrol',106.47,'L',false,'src-govt-open'),     ('fp-bpl-01-d','st-bpl-01','diesel',91.84,'L',false,'src-govt-open'), ('fp-bpl-01-e','st-bpl-01','ev',17.80,'kWh',false,'src-govt-open')
ON CONFLICT DO NOTHING;

-- 11. EV Chargers & Connectors (All 25 chargers / 25 connector groups)
-- Uses ON CONFLICT DO NOTHING so existing rows with different IDs never throw 23505.
INSERT INTO public.ev_chargers (id, station_id, charger_label, current_type, max_power_kw, price_per_kwh, operational_status) VALUES
  ('ch-blr-02-1','st-blr-02','DC Fast #1',          'DC', 60.0,  18.50, 'available'),
  ('ch-blr-02-2','st-blr-02','AC Type2 #2',         'AC', 22.0,  14.00, 'available'),
  ('ch-blr-03-1','st-blr-03','Hypercharger 120kW',  'DC', 120.0, 21.00, 'limited'),
  ('ch-mys-01-1','st-mys-01','DC 60kW Express',     'DC', 60.0,  19.00, 'available'),
  ('ch-mum-02-1','st-mum-02','Pulse DC 120kW',      'DC', 120.0, 17.90, 'available'),
  ('ch-mum-02-2','st-mum-02','Pulse AC 22kW',       'AC', 22.0,  13.50, 'available'),
  ('ch-mum-03-1','st-mum-03','Expressway DC 60kW',  'DC', 60.0,  20.00, 'available'),
  ('ch-pun-01-1','st-pun-01','DC Fast 60kW',        'DC', 60.0,  18.00, 'limited'),
  ('ch-del-03-1','st-del-03','Statiq DC 120kW',     'DC', 120.0, 16.50, 'available'),
  ('ch-del-03-2','st-del-03','CHAdeMO 50kW',        'DC', 50.0,  17.50, 'available'),
  ('ch-chn-02-1','st-chn-02','DC 60kW Dual',        'DC', 60.0,  19.50, 'available'),
  ('ch-cbe-01-1','st-cbe-01','BPCL DC 30kW',        'DC', 30.0,  17.50, 'available'),
  ('ch-hyd-01-1','st-hyd-01','HP eCharge 60kW',     'DC', 60.0,  18.20, 'available'),
  ('ch-koc-01-1','st-koc-01','KSEB/Tata 60kW',      'DC', 60.0,  16.00, 'available'),
  ('ch-kol-01-1','st-kol-01','AC/DC Combo',         'DC', 30.0,  17.00, 'available'),
  ('ch-amd-01-1','st-amd-01','Total EV 60kW',       'DC', 60.0,  15.80, 'available'),
  ('ch-chd-01-1','st-chd-01','DC 60kW',             'DC', 60.0,  15.50, 'available'),
  ('ch-nag-01-1','st-nag-01','NH-44 Fast 60kW',     'DC', 60.0,  18.00, 'available'),
  ('ch-vad-01-1','st-vad-01','Logistics DC 120kW',  'DC', 120.0, 17.20, 'available'),
  ('ch-vzg-01-1','st-vzg-01','IOCL DC 60kW',        'DC', 60.0,  18.00, 'available'),
  ('ch-trv-01-1','st-trv-01','DC Fast 60kW',        'DC', 60.0,  16.50, 'available'),
  ('ch-trv-01-2','st-trv-01','AC Type2 7.4kW',      'AC', 7.4,   13.00, 'available'),
  ('ch-bpl-01-1','st-bpl-01','HP eCharge 30kW',     'DC', 30.0,  17.80, 'limited'),
  ('ch-ixc-01-1','st-ixc-01','Pulse DC 60kW',       'DC', 60.0,  17.50, 'available'),
  ('ch-trz-01-1','st-trz-01','BPCL eDrive 60kW',    'DC', 60.0,  18.50, 'available')
ON CONFLICT DO NOTHING;

-- Attach connectors by resolving the real existing charger_id via (station_id, charger_label)
INSERT INTO public.charger_connectors (id, charger_id, connector_type, total_ports, available_ports)
SELECT v.conn_id, ec.id, v.connector_type, v.total_ports, v.available_ports
FROM (VALUES
  ('cn-blr-02-1','st-blr-02','DC Fast #1',         'CCS2',       2, 2),
  ('cn-blr-02-2','st-blr-02','AC Type2 #2',        'Type2',      2, 1),
  ('cn-blr-03-1','st-blr-03','Hypercharger 120kW', 'CCS2',       2, 1),
  ('cn-mys-01-1','st-mys-01','DC 60kW Express',    'CCS2',       2, 2),
  ('cn-mum-02-1','st-mum-02','Pulse DC 120kW',     'CCS2',       4, 3),
  ('cn-mum-02-2','st-mum-02','Pulse AC 22kW',      'Type2',      2, 2),
  ('cn-mum-03-1','st-mum-03','Expressway DC 60kW', 'CCS2',       2, 1),
  ('cn-pun-01-1','st-pun-01','DC Fast 60kW',       'CCS2',       2, 1),
  ('cn-del-03-1','st-del-03','Statiq DC 120kW',    'CCS2',       4, 2),
  ('cn-del-03-2','st-del-03','CHAdeMO 50kW',       'CHAdeMO',    1, 1),
  ('cn-chn-02-1','st-chn-02','DC 60kW Dual',       'CCS2',       2, 2),
  ('cn-cbe-01-1','st-cbe-01','BPCL DC 30kW',       'CCS2',       2, 2),
  ('cn-hyd-01-1','st-hyd-01','HP eCharge 60kW',    'CCS2',       2, 1),
  ('cn-koc-01-1','st-koc-01','KSEB/Tata 60kW',     'CCS2',       2, 2),
  ('cn-kol-01-1','st-kol-01','AC/DC Combo',        'BharatDC001',2, 1),
  ('cn-amd-01-1','st-amd-01','Total EV 60kW',      'CCS2',       2, 2),
  ('cn-chd-01-1','st-chd-01','DC 60kW',            'CCS2',       2, 2),
  ('cn-nag-01-1','st-nag-01','NH-44 Fast 60kW',    'CCS2',       2, 2),
  ('cn-vad-01-1','st-vad-01','Logistics DC 120kW', 'CCS2',       2, 2),
  ('cn-vzg-01-1','st-vzg-01','IOCL DC 60kW',       'CCS2',       2, 2),
  ('cn-trv-01-1','st-trv-01','DC Fast 60kW',       'CCS2',       2, 2),
  ('cn-trv-01-2','st-trv-01','AC Type2 7.4kW',     'Type2',      2, 2),
  ('cn-bpl-01-1','st-bpl-01','HP eCharge 30kW',    'CCS2',       2, 1),
  ('cn-ixc-01-1','st-ixc-01','Pulse DC 60kW',      'CCS2',       2, 2),
  ('cn-trz-01-1','st-trz-01','BPCL eDrive 60kW',   'CCS2',       2, 2)
) AS v(conn_id, station_id, charger_label, connector_type, total_ports, available_ports)
JOIN public.ev_chargers ec
  ON ec.station_id = v.station_id
 AND lower(trim(ec.charger_label)) = lower(trim(v.charger_label))
ON CONFLICT DO NOTHING;

-- 12. Anonymous Public Reviews (clean, unique)
INSERT INTO public.customer_feedback (id, station_id, user_id, rating, comment) VALUES
  ('fb-001','st-blr-02', NULL, 5, 'Clean lounge and reliable 60kW CCS2 output.'),
  ('fb-002','st-blr-01', NULL, 4, 'Quick service and accurate petrol price listed.'),
  ('fb-003','st-mum-03', NULL, 4, 'Good Expressway stop with both CNG and EV options.'),
  ('fb-004','st-mum-02', NULL, 5, 'Fast 120kW CCS2 output at Vashi Palm Beach, clean waiting cafe.'),
  ('fb-005','st-chn-02', NULL, 5, 'Reliable dual CCS2 ports near Sholinganallur IT corridor.'),
  ('fb-006','st-trv-01', NULL, 4, 'Easy NH-66 access outside Technopark gate, low waiting time.'),
  ('fb-007','st-hyd-01', NULL, 5, 'Good mixed petrol/diesel/EV turnaround near HITEC City.'),
  ('fb-008','st-nsk-01', NULL, 4, 'Well-lit truck bay and clean restrooms on NH-60.')
ON CONFLICT (id) DO NOTHING;

-- 13. Station Verification Queue (Clean, no duplicate station anomaly)
INSERT INTO public.station_verification_records (id, station_id, change_type, payload_json, ai_flag_reason, status) VALUES
  ('vr-001', 'st-blr-04', 'price_update',         '{"cng_price":85.0,"availability_status":"limited"}'::jsonb, NULL, 'pending'),
  ('vr-002', 'st-blr-06', 'availability_refresh', '{"availability_status":"unknown","note":"Last verified over 14 days ago"}'::jsonb, 'Stale availability timestamp â€” request operator confirmation.', 'needs_review')
ON CONFLICT (id) DO NOTHING;

-- 14. AI Settings & Initial Audit Log
INSERT INTO public.ai_settings (id, active_provider, active_model, system_prompt, daily_request_limit) VALUES
  ('default', 'local_tools', 'fuelmap-tool-engine-v1', 'You are FUELMAP Intelligence, a concise, safety-first mobility assistant for India. Never fabricate station availability, fuel prices, distances, or live telemetry. Always cite data freshness and verification status.', 5000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.audit_logs (id, action, entity_type, entity_id, details_json) VALUES
  ('audit-seed-001', 'system.seed', 'database', 'fuelmap_india', '{"is_demo":true,"stations":44,"duplicate_free":true}'::jsonb)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- =====================================================================
-- FINAL VERIFICATION REPORT (Prints row counts in Supabase Studio)
-- =====================================================================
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
UNION ALL SELECT 'audit_logs', COUNT(*) FROM public.audit_logs
ORDER BY table_name;
