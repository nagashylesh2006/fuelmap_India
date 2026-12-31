import { DatabaseSync } from 'node:sqlite';

export function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      module TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS language_preferences (
      code TEXT PRIMARY KEY,
      native_name TEXT NOT NULL,
      english_name TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      rtl INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS fleet_organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gst_ref TEXT,
      city TEXT,
      state TEXT,
      monthly_budget_inr REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS station_operators (
      id TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      brand TEXT NOT NULL,
      contact_name TEXT,
      contact_email TEXT,
      contact_phone TEXT,
      license_ref TEXT,
      is_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role_id TEXT NOT NULL REFERENCES roles(id),
      full_name TEXT NOT NULL,
      is_email_verified INTEGER NOT NULL DEFAULT 0,
      is_phone_verified INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      fleet_org_id TEXT REFERENCES fleet_organisations(id) ON DELETE SET NULL,
      operator_id TEXT REFERENCES station_operators(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      preferred_language TEXT NOT NULL DEFAULT 'en',
      theme_mode TEXT NOT NULL DEFAULT 'light',
      location_consent INTEGER NOT NULL DEFAULT 0,
      default_city TEXT,
      default_state TEXT,
      default_lat REAL,
      default_lng REAL,
      low_fuel_threshold INTEGER NOT NULL DEFAULT 20,
      critical_fuel_threshold INTEGER NOT NULL DEFAULT 10,
      notify_in_app INTEGER NOT NULL DEFAULT 1,
      notify_email INTEGER NOT NULL DEFAULT 1,
      notify_push INTEGER NOT NULL DEFAULT 0,
      notify_sms INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fleet_org_id TEXT REFERENCES fleet_organisations(id) ON DELETE SET NULL,
      registration_number TEXT,
      manufacturer TEXT NOT NULL,
      model TEXT NOT NULL,
      vehicle_category TEXT NOT NULL,
      fuel_type TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
      tank_or_battery_capacity REAL NOT NULL,
      capacity_unit TEXT NOT NULL CHECK (capacity_unit IN ('L','kWh','kg')),
      avg_efficiency REAL NOT NULL,
      manufacturing_year INTEGER,
      image_url TEXT,
      current_level_pct REAL NOT NULL DEFAULT 50 CHECK (current_level_pct BETWEEN 0 AND 100),
      alert_threshold_low INTEGER NOT NULL DEFAULT 20,
      alert_threshold_critical INTEGER NOT NULL DEFAULT 10,
      preferred_ev_connector TEXT,
      last_reading_source TEXT NOT NULL DEFAULT 'manual',
      last_reading_at TEXT NOT NULL DEFAULT (datetime('now')),
      odometer_km REAL NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicle_fuel_readings (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      level_pct REAL NOT NULL CHECK (level_pct BETWEEN 0 AND 100),
      estimated_range_km REAL NOT NULL,
      odometer_km REAL,
      source TEXT NOT NULL CHECK (source IN ('manual','estimated','telemetry','obd2','manufacturer_api')),
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicle_telemetry (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      lat REAL,
      lng REAL,
      battery_health_pct REAL,
      range_km REAL,
      captured_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS station_data_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_type TEXT NOT NULL,
      trust_weight REAL NOT NULL DEFAULT 0.5,
      api_endpoint TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_sync_at TEXT
    );

    CREATE TABLE IF NOT EXISTS fuel_stations (
      id TEXT PRIMARY KEY,
      operator_id TEXT REFERENCES station_operators(id) ON DELETE SET NULL,
      data_source_id TEXT REFERENCES station_data_sources(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      district TEXT NOT NULL,
      state TEXT NOT NULL,
      pin_code TEXT,
      highway_ref TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      operating_hours TEXT NOT NULL DEFAULT '24 Hours',
      is_open_24x7 INTEGER NOT NULL DEFAULT 1,
      contact_phone TEXT,
      facilities_json TEXT NOT NULL DEFAULT '[]',
      rating_avg REAL NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      availability_status TEXT NOT NULL DEFAULT 'unknown' CHECK (availability_status IN ('available','limited','unavailable','unknown')),
      verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified_live','recently_confirmed','operator_reported','user_reported','stale','unverified')),
      confidence_score REAL NOT NULL DEFAULT 0.4,
      last_verified_at TEXT,
      last_availability_update TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_stations_lat_lng ON fuel_stations(latitude, longitude);
    CREATE INDEX IF NOT EXISTS idx_stations_state_city ON fuel_stations(state, city);
    CREATE INDEX IF NOT EXISTS idx_stations_availability ON fuel_stations(availability_status);

    CREATE TABLE IF NOT EXISTS station_categories (
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      fuel_type TEXT NOT NULL CHECK (fuel_type IN ('petrol','diesel','ev','cng','hydrogen')),
      PRIMARY KEY (station_id, fuel_type)
    );

    CREATE TABLE IF NOT EXISTS station_availability (
      id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      fuel_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('available','limited','unavailable','unknown')),
      note TEXT,
      reported_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      source_type TEXT NOT NULL,
      reported_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fuel_prices (
      id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      fuel_type TEXT NOT NULL,
      price_inr REAL NOT NULL CHECK (price_inr > 0),
      unit TEXT NOT NULL CHECK (unit IN ('L','kWh','kg')),
      is_verified INTEGER NOT NULL DEFAULT 0,
      source_type TEXT NOT NULL,
      effective_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_fuel_prices_station ON fuel_prices(station_id, fuel_type);

    CREATE TABLE IF NOT EXISTS ev_chargers (
      id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      charger_label TEXT NOT NULL,
      current_type TEXT NOT NULL CHECK (current_type IN ('AC','DC')),
      max_power_kw REAL NOT NULL,
      price_per_kwh REAL,
      operational_status TEXT NOT NULL DEFAULT 'unknown'
    );

    CREATE TABLE IF NOT EXISTS charger_connectors (
      id TEXT PRIMARY KEY,
      charger_id TEXT NOT NULL REFERENCES ev_chargers(id) ON DELETE CASCADE,
      connector_type TEXT NOT NULL,
      total_ports INTEGER NOT NULL DEFAULT 1,
      available_ports INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS station_verification_records (
      id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      submitted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      change_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      ai_flag_reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_review')),
      review_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS favorite_stations (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      station_id TEXT NOT NULL REFERENCES fuel_stations(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, station_id)
    );

    CREATE TABLE IF NOT EXISTS refueling_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      station_id TEXT REFERENCES fuel_stations(id) ON DELETE SET NULL,
      fuel_type TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      price_per_unit REAL NOT NULL,
      total_amount_inr REAL NOT NULL,
      odometer_km REAL,
      source TEXT NOT NULL DEFAULT 'manual',
      purchased_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fuel_expenses (
      id TEXT PRIMARY KEY,
      transaction_id TEXT REFERENCES refueling_transactions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      fleet_org_id TEXT REFERENCES fleet_organisations(id) ON DELETE SET NULL,
      category TEXT NOT NULL DEFAULT 'fuel',
      amount_inr REAL NOT NULL,
      expense_month TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS routes_and_trips (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
      origin_name TEXT NOT NULL,
      origin_lat REAL NOT NULL,
      origin_lng REAL NOT NULL,
      dest_name TEXT NOT NULL,
      dest_lat REAL NOT NULL,
      dest_lng REAL NOT NULL,
      distance_km REAL NOT NULL,
      estimated_cost_inr REAL,
      is_saved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      fleet_org_id TEXT NOT NULL REFERENCES fleet_organisations(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      phone TEXT,
      license_number TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fleet_vehicles (
      id TEXT PRIMARY KEY,
      fleet_org_id TEXT NOT NULL REFERENCES fleet_organisations(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      assigned_driver_id TEXT REFERENCES drivers(id) ON DELETE SET NULL,
      department TEXT,
      insurance_expiry TEXT,
      puc_expiry TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      last_lat REAL,
      last_lng REAL,
      location_authorized INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS crm_customers (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      segment TEXT NOT NULL DEFAULT 'standard',
      satisfaction_score REAL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT UNIQUE NOT NULL,
      customer_id TEXT REFERENCES crm_customers(id) ON DELETE SET NULL,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assigned_agent_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','pending','escalated','resolved','closed')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      internal_notes TEXT,
      ai_summary TEXT,
      ai_suggested_reply TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ticket_replies (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      body TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0,
      ai_assisted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_feedback (
      id TEXT PRIMARY KEY,
      station_id TEXT REFERENCES fuel_stations(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'in_app',
      is_read INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS emergency_assistance_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
      fuel_type TEXT NOT NULL,
      level_pct REAL,
      estimated_range_km REAL,
      latitude REAL,
      longitude REAL,
      location_shared INTEGER NOT NULL DEFAULT 0,
      recommended_station_id TEXT REFERENCES fuel_stations(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','dispatched_simulated','resolved','cancelled')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      portal TEXT NOT NULL DEFAULT 'user',
      language TEXT NOT NULL DEFAULT 'en',
      title TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user','assistant','system','tool')),
      content TEXT NOT NULL,
      tool_calls_json TEXT,
      sources_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_usage_records (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER,
      status TEXT NOT NULL DEFAULT 'ok',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_settings (
      id TEXT PRIMARY KEY,
      active_provider TEXT NOT NULL DEFAULT 'local_tools',
      active_model TEXT NOT NULL DEFAULT 'fuelmap-tool-engine-v1',
      system_prompt TEXT NOT NULL,
      daily_request_limit INTEGER NOT NULL DEFAULT 5000,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
