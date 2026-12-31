import { getDb, closeDb } from './connection.js';
import { migrate } from './migrate.js';
import { seedIfEmpty } from './seed.js';
import { getSupabase, getSupabaseKeyMode, isSupabaseConfigured } from './supabase.js';

async function pushDemoToSupabase() {
  if (!isSupabaseConfigured()) {
    console.error('Error: SUPABASE_URL and key must be set in .env');
    process.exit(1);
  }
  if (getSupabaseKeyMode() !== 'service_role') {
    console.error(
      'Error: SUPABASE_SERVICE_ROLE_KEY is required in .env to push seed data past Row Level Security (RLS).'
    );
    process.exit(1);
  }

  const supabase = getSupabase()!;
  const db = getDb();
  migrate(db);
  seedIfEmpty(db);

  const tableOrder = [
    'roles',
    'permissions',
    'role_permissions',
    'language_preferences',
    'fleet_organisations',
    'station_operators',
    'users',
    'user_profiles',
    'station_data_sources',
    'fuel_stations',
    'station_categories',
    'fuel_prices',
    'ev_chargers',
    'charger_connectors',
    'vehicles',
    'vehicle_fuel_readings',
    'favorite_stations',
    'refueling_transactions',
    'fuel_expenses',
    'routes_and_trips',
    'drivers',
    'fleet_vehicles',
    'station_verification_records',
    'crm_customers',
    'support_tickets',
    'customer_feedback',
    'notifications',
    'ai_settings',
    'audit_logs',
  ];

  const boolCols = new Set([
    'is_enabled',
    'rtl',
    'is_active',
    'is_verified',
    'is_email_verified',
    'is_phone_verified',
    'location_consent',
    'notify_in_app',
    'notify_email',
    'notify_push',
    'notify_sms',
    'is_open_24x7',
    'is_demo',
    'is_saved',
    'location_authorized',
    'is_internal',
    'ai_assisted',
    'is_read',
    'location_shared',
  ]);

  const jsonCols = new Set(['facilities_json', 'payload_json', 'metadata_json', 'tool_calls_json', 'sources_json', 'details_json']);

  for (const tbl of tableOrder) {
    const rows = db.prepare(`SELECT * FROM ${tbl}`).all() as Record<string, unknown>[];
    if (rows.length === 0) continue;

    const normalized = rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (boolCols.has(k) && (v === 0 || v === 1)) {
          out[k] = Boolean(v);
        } else if (jsonCols.has(k) && typeof v === 'string') {
          try {
            out[k] = JSON.parse(v);
          } catch {
            out[k] = v;
          }
        } else {
          out[k] = v;
        }
      }
      return out;
    });

    const { error } = await supabase.from(tbl).upsert(normalized);
    if (error) {
      console.error(`Failed syncing table "${tbl}": ${error.message}`);
      closeDb();
      process.exit(1);
    }
    console.log(`Synced ${normalized.length} rows -> ${tbl}`);
  }

  console.log('All FUELMAP INDIA demo tables synced to Supabase successfully.');
  closeDb();
}

pushDemoToSupabase().catch((err) => {
  console.error('Supabase sync failed:', err);
  closeDb();
  process.exit(1);
});
