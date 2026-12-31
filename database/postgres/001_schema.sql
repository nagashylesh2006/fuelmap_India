-- FUELMAP INDIA — Production PostgreSQL 16 + PostGIS 3.4 Schema
-- Normalized 31+ table relational and geospatial schema

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Roles & Permissions
CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  module TEXT NOT NULL,
  description TEXT
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 2. Users & Profiles
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role_id UUID NOT NULL REFERENCES roles(id),
  full_name TEXT NOT NULL,
  is_email_verified BOOLEAN NOT NULL DEFAULT false,
  is_phone_verified BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  fleet_org_id UUID,
  operator_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  theme_mode TEXT NOT NULL DEFAULT 'light',
  location_consent BOOLEAN NOT NULL DEFAULT false,
  default_city TEXT,
  default_state TEXT,
  default_lat DOUBLE PRECISION,
  default_lng DOUBLE PRECISION,
  low_fuel_threshold INT NOT NULL DEFAULT 20,
  critical_fuel_threshold INT NOT NULL DEFAULT 10,
  notify_in_app BOOLEAN NOT NULL DEFAULT true,
  notify_email BOOLEAN NOT NULL DEFAULT true,
  notify_push BOOLEAN NOT NULL DEFAULT false,
  notify_sms BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE language_preferences (
  code TEXT PRIMARY KEY,
  native_name TEXT NOT NULL,
  english_name TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  rtl BOOLEAN NOT NULL DEFAULT false
);

-- 3. Vehicles & Monitoring
CREATE TABLE vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fleet_org_id UUID,
  registration_number TEXT,
  manufacturer TEXT NOT NULL,
  model TEXT NOT NULL,
  vehicle_category TEXT NOT NULL, -- hatchback, sedan, suv, two_wheeler, commercial
  fuel_type TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  tank_or_battery_capacity DOUBLE PRECISION NOT NULL,
  capacity_unit TEXT NOT NULL CHECK (capacity_unit IN ('L','kWh','kg')),
  avg_efficiency DOUBLE PRECISION NOT NULL, -- km/L, km/kWh, km/kg
  manufacturing_year INT,
  image_url TEXT,
  current_level_pct DOUBLE PRECISION NOT NULL DEFAULT 50 CHECK (current_level_pct BETWEEN 0 AND 100),
  alert_threshold_low INT NOT NULL DEFAULT 20,
  alert_threshold_critical INT NOT NULL DEFAULT 10,
  preferred_ev_connector TEXT,
  last_reading_source TEXT NOT NULL DEFAULT 'manual',
  last_reading_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  odometer_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vehicle_fuel_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  level_pct DOUBLE PRECISION NOT NULL CHECK (level_pct BETWEEN 0 AND 100),
  estimated_range_km DOUBLE PRECISION NOT NULL,
  odometer_km DOUBLE PRECISION,
  source TEXT NOT NULL CHECK (source IN ('manual','estimated','telemetry','obd2','manufacturer_api')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vehicle_telemetry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  location geography(Point, 4326),
  battery_health_pct DOUBLE PRECISION,
  range_km DOUBLE PRECISION,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Data Sources, Operators & Stations
CREATE TABLE station_data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('govt_open_data','operator_api','ev_network_api','operator_submission','admin_approved','user_report','demo_seed')),
  trust_weight DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  api_endpoint TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_sync_at TIMESTAMPTZ
);

CREATE TABLE station_operators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name TEXT NOT NULL,
  brand TEXT NOT NULL,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  license_ref TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fuel_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id UUID REFERENCES station_operators(id),
  data_source_id UUID REFERENCES station_data_sources(id),
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  district TEXT NOT NULL,
  state TEXT NOT NULL,
  pin_code TEXT,
  highway_ref TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  location geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
  operating_hours TEXT NOT NULL DEFAULT '24 Hours',
  is_open_24x7 BOOLEAN NOT NULL DEFAULT true,
  contact_phone TEXT,
  facilities TEXT[] DEFAULT '{}',
  rating_avg DOUBLE PRECISION NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  availability_status TEXT NOT NULL DEFAULT 'unknown' CHECK (availability_status IN ('available','limited','unavailable','unknown')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified_live','recently_confirmed','operator_reported','user_reported','stale','unverified')),
  confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.4,
  last_verified_at TIMESTAMPTZ,
  last_availability_update TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_fuel_stations_geo ON fuel_stations USING GIST (location);
CREATE INDEX idx_fuel_stations_state_city ON fuel_stations (state, city);

CREATE TABLE station_categories (
  station_id UUID NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
  fuel_type TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
  PRIMARY KEY (station_id, fuel_type)
);

CREATE TABLE station_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
  fuel_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('available','limited','unavailable','unknown')),
  note TEXT,
  reported_by_user_id UUID REFERENCES users(id),
  source_type TEXT NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fuel_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
  fuel_type TEXT NOT NULL,
  price_inr DOUBLE PRECISION NOT NULL CHECK (price_inr > 0),
  unit TEXT NOT NULL CHECK (unit IN ('L','kWh','kg')),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  source_type TEXT NOT NULL,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ev_chargers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
  charger_label TEXT NOT NULL,
  current_type TEXT NOT NULL CHECK (current_type IN ('AC','DC')),
  max_power_kw DOUBLE PRECISION NOT NULL,
  price_per_kwh DOUBLE PRECISION,
  operational_status TEXT NOT NULL DEFAULT 'unknown'
);

CREATE TABLE charger_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  charger_id UUID NOT NULL REFERENCES ev_chargers(id) ON DELETE CASCADE,
  connector_type TEXT NOT NULL, -- CCS2, Type2, CHAdeMO, GB/T, BharatDC001
  total_ports INT NOT NULL DEFAULT 1,
  available_ports INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE station_verification_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
  submitted_by_user_id UUID REFERENCES users(id),
  reviewed_by_user_id UUID REFERENCES users(id),
  change_type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  ai_flag_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_review')),
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

-- 5. Transactions, Expenses & Routes
CREATE TABLE refueling_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  station_id UUID REFERENCES fuel_stations(id),
  fuel_type TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  price_per_unit DOUBLE PRECISION NOT NULL,
  total_amount_inr DOUBLE PRECISION NOT NULL,
  odometer_km DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT 'manual',
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fuel_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID REFERENCES refueling_transactions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  fleet_org_id UUID,
  category TEXT NOT NULL DEFAULT 'fuel',
  amount_inr DOUBLE PRECISION NOT NULL,
  expense_month TEXT NOT NULL, -- YYYY-MM
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE routes_and_trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id UUID REFERENCES vehicles(id),
  origin_name TEXT NOT NULL,
  origin_lat DOUBLE PRECISION NOT NULL,
  origin_lng DOUBLE PRECISION NOT NULL,
  dest_name TEXT NOT NULL,
  dest_lat DOUBLE PRECISION NOT NULL,
  dest_lng DOUBLE PRECISION NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL,
  estimated_cost_inr DOUBLE PRECISION,
  is_saved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Fleet Management (Org-Isolated)
CREATE TABLE fleet_organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  gst_ref TEXT,
  city TEXT,
  state TEXT,
  monthly_budget_inr DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE drivers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_org_id UUID NOT NULL REFERENCES fleet_organisations(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  license_number TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fleet_vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_org_id UUID NOT NULL REFERENCES fleet_organisations(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  assigned_driver_id UUID REFERENCES drivers(id),
  department TEXT,
  insurance_expiry DATE,
  puc_expiry DATE,
  status TEXT NOT NULL DEFAULT 'active',
  last_lat DOUBLE PRECISION,
  last_lng DOUBLE PRECISION,
  location_authorized BOOLEAN NOT NULL DEFAULT false
);

-- 7. CRM & Customer Support
CREATE TABLE crm_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  segment TEXT NOT NULL DEFAULT 'standard',
  satisfaction_score DOUBLE PRECISION,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES crm_customers(id),
  created_by_user_id UUID REFERENCES users(id),
  assigned_agent_id UUID REFERENCES users(id),
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','pending','escalated','resolved','closed')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  ai_summary TEXT,
  ai_suggested_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customer_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID REFERENCES fuel_stations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Notifications, Emergency, AI & Audit
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  is_read BOOLEAN NOT NULL DEFAULT false,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE emergency_assistance_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  vehicle_id UUID REFERENCES vehicles(id),
  fuel_type TEXT NOT NULL,
  level_pct DOUBLE PRECISION,
  estimated_range_km DOUBLE PRECISION,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  location_shared BOOLEAN NOT NULL DEFAULT false,
  recommended_station_id UUID REFERENCES fuel_stations(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','dispatched_simulated','resolved','cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portal TEXT NOT NULL DEFAULT 'user',
  language TEXT NOT NULL DEFAULT 'en',
  title TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system','tool')),
  content TEXT NOT NULL,
  tool_calls_json JSONB,
  sources_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  latency_ms INT,
  status TEXT NOT NULL DEFAULT 'ok',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
