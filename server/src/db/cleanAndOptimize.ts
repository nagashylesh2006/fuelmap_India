import { DatabaseSync } from 'node:sqlite';
import { getDb, closeDb } from './connection.js';
import { migrate } from './migrate.js';
import { seedIfEmpty } from './seed.js';
import { seedCleanExpansion } from './seedExpansion.js';
import { haversineKm } from '../services/geoService.js';

function countAll(db: DatabaseSync): Record<string, number> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  const out: Record<string, number> = {};
  for (const { name } of tables) {
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${name}`).get() as { c: number };
    out[name] = row.c;
  }
  return out;
}

export function cleanAndOptimize(db: DatabaseSync) {
  const removed: Record<string, number> = {};
  const addRemoved = (key: string, n: number) => {
    if (n > 0) removed[key] = (removed[key] || 0) + n;
  };

  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('BEGIN TRANSACTION;');

  try {
    // 1. Remove exact duplicate stations (keep highest confidence_score, then verified, then earliest created)
    const exactDupStations = db.prepare(`
      DELETE FROM fuel_stations
      WHERE id NOT IN (
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (
            PARTITION BY lower(trim(name)), lower(trim(city)), round(latitude, 4), round(longitude, 4)
            ORDER BY confidence_score DESC, CASE WHEN last_verified_at IS NOT NULL THEN 0 ELSE 1 END, created_at ASC, id ASC
          ) AS rn
          FROM fuel_stations
        ) WHERE rn = 1
      )
    `).run();
    addRemoved('fuel_stations_exact', Number(exactDupStations.changes));

    // 2. Remove near-duplicate stations (same brand within 250m — keeps highest trust/verified record)
    const allStations = db
      .prepare(
        `SELECT id, name, brand, latitude, longitude, confidence_score, last_verified_at, rating_count
         FROM fuel_stations
         ORDER BY confidence_score DESC, CASE WHEN last_verified_at IS NOT NULL THEN 0 ELSE 1 END, rating_count DESC, id ASC`
      )
      .all() as {
        id: string;
        name: string;
        brand: string;
        latitude: number;
        longitude: number;
        confidence_score: number;
        last_verified_at: string | null;
        rating_count: number;
      }[];

    const kept: typeof allStations = [];
    const nearDupIds: string[] = [];
    for (const s of allStations) {
      const match = kept.find(
        (k) =>
          k.brand.trim().toLowerCase() === s.brand.trim().toLowerCase() &&
          haversineKm(k.latitude, k.longitude, s.latitude, s.longitude) < 0.25
      );
      if (match) {
        // Re-point any favorites/transactions/feedback to the kept record before removing duplicate
        db.prepare('INSERT OR IGNORE INTO favorite_stations (user_id, station_id) SELECT user_id, ? FROM favorite_stations WHERE station_id = ?').run(match.id, s.id);
        db.prepare('UPDATE refueling_transactions SET station_id = ? WHERE station_id = ?').run(match.id, s.id);
        db.prepare('UPDATE customer_feedback SET station_id = ? WHERE station_id = ?').run(match.id, s.id);
        db.prepare('UPDATE emergency_assistance_requests SET recommended_station_id = ? WHERE recommended_station_id = ?').run(match.id, s.id);
        nearDupIds.push(s.id);
      } else {
        kept.push(s);
      }
    }
    const delStation = db.prepare('DELETE FROM fuel_stations WHERE id = ?');
    for (const id of nearDupIds) {
      const r = delStation.run(id);
      addRemoved('fuel_stations_near_dup', Number(r.changes));
    }

    // 3. Deduplicate fuel_prices (keep latest effective_at per station_id + fuel_type)
    addRemoved(
      'fuel_prices',
      Number(
        db.prepare(`
          DELETE FROM fuel_prices
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY station_id, fuel_type
                ORDER BY is_verified DESC, effective_at DESC, id ASC
              ) AS rn
              FROM fuel_prices
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );

    // 4. Deduplicate EV chargers and connectors
    addRemoved(
      'ev_chargers',
      Number(
        db.prepare(`
          DELETE FROM ev_chargers
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY station_id, lower(trim(charger_label))
                ORDER BY max_power_kw DESC, id ASC
              ) AS rn
              FROM ev_chargers
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'charger_connectors',
      Number(
        db.prepare(`
          DELETE FROM charger_connectors
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY charger_id, lower(trim(connector_type))
                ORDER BY updated_at DESC, id ASC
              ) AS rn
              FROM charger_connectors
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );

    // 5. Deduplicate vehicles by owner + registration_number (when provided)
    addRemoved(
      'vehicles',
      Number(
        db.prepare(`
          DELETE FROM vehicles
          WHERE registration_number IS NOT NULL AND id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY owner_user_id, upper(trim(registration_number))
                ORDER BY last_reading_at DESC, created_at ASC, id ASC
              ) AS rn
              FROM vehicles
              WHERE registration_number IS NOT NULL
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );

    // 6. Deduplicate refueling_transactions & orphan fuel_expenses
    addRemoved(
      'refueling_transactions',
      Number(
        db.prepare(`
          DELETE FROM refueling_transactions
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY user_id, vehicle_id, fuel_type, quantity, total_amount_inr, substr(purchased_at, 1, 16)
                ORDER BY id ASC
              ) AS rn
              FROM refueling_transactions
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'fuel_expenses',
      Number(
        db.prepare(`
          DELETE FROM fuel_expenses
          WHERE transaction_id IS NOT NULL
            AND transaction_id NOT IN (SELECT id FROM refueling_transactions)
        `).run().changes
      )
    );

    // 7. Deduplicate customer_feedback, drivers, fleet_vehicles, notifications, routes
    addRemoved(
      'customer_feedback',
      Number(
        db.prepare(`
          DELETE FROM customer_feedback
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY station_id, COALESCE(user_id, ''), rating, lower(trim(COALESCE(comment, '')))
                ORDER BY created_at ASC, id ASC
              ) AS rn
              FROM customer_feedback
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'drivers',
      Number(
        db.prepare(`
          DELETE FROM drivers
          WHERE license_number IS NOT NULL AND id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY fleet_org_id, upper(trim(license_number))
                ORDER BY created_at ASC, id ASC
              ) AS rn
              FROM drivers
              WHERE license_number IS NOT NULL
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'fleet_vehicles',
      Number(
        db.prepare(`
          DELETE FROM fleet_vehicles
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY fleet_org_id, vehicle_id
                ORDER BY id ASC
              ) AS rn
              FROM fleet_vehicles
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'notifications',
      Number(
        db.prepare(`
          DELETE FROM notifications
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY user_id, type, title, message
                ORDER BY is_read DESC, created_at DESC, id ASC
              ) AS rn
              FROM notifications
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );
    addRemoved(
      'routes_and_trips',
      Number(
        db.prepare(`
          DELETE FROM routes_and_trips
          WHERE id NOT IN (
            SELECT id FROM (
              SELECT id, ROW_NUMBER() OVER (
                PARTITION BY user_id, COALESCE(vehicle_id, ''), lower(trim(origin_name)), lower(trim(dest_name))
                ORDER BY is_saved DESC, created_at DESC, id ASC
              ) AS rn
              FROM routes_and_trips
            ) WHERE rn = 1
          )
        `).run().changes
      )
    );

    // 8. Refresh station rating averages from clean feedback rows (keep directory count if higher)
    db.prepare(`
      UPDATE fuel_stations
      SET rating_avg = COALESCE(
        (SELECT ROUND(AVG(cf.rating), 1) FROM customer_feedback cf WHERE cf.station_id = fuel_stations.id),
        rating_avg
      )
    `).run();

    // 9. Prevent future duplicates with unique / performance indexes
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fuel_prices_station_type ON fuel_prices(station_id, fuel_type);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_fleet_vehicles_org_veh ON fleet_vehicles(fleet_org_id, vehicle_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_vehicles_owner_reg ON vehicles(owner_user_id, upper(trim(registration_number)))
        WHERE registration_number IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_tx_user_vehicle_date ON refueling_transactions(user_id, vehicle_id, purchased_at DESC);
      CREATE INDEX IF NOT EXISTS idx_expenses_month_org ON fuel_expenses(expense_month, fleet_org_id);
      CREATE INDEX IF NOT EXISTS idx_tickets_status_priority ON support_tickets(status, priority);
      CREATE INDEX IF NOT EXISTS idx_feedback_station ON customer_feedback(station_id, created_at DESC);
    `);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  // 10. Seed unique expanded India-wide dataset
  const seeded = seedCleanExpansion(db);

  // 11. Optimize & run integrity checks
  db.exec('ANALYZE;');
  db.exec('VACUUM;');
  const fkErrors = db.prepare('PRAGMA foreign_key_check;').all();
  const integrity = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };

  return { removed, seeded, fkErrors, integrity: integrity.integrity_check };
}

// Run when invoked directly via CLI (`npm run db:clean`)
if (import.meta.url.endsWith('cleanAndOptimize.ts') || process.argv[1]?.includes('cleanAndOptimize')) {
  const db = getDb();
  migrate(db);
  seedIfEmpty(db);
  const before = countAll(db);
  const result = cleanAndOptimize(db);
  const after = countAll(db);

  console.log('=== FUELMAP INDIA — DB CLEAN, DEDUPLICATE, SEED & OPTIMIZE ===');
  console.log('Duplicates Removed:', JSON.stringify(result.removed));
  console.log('New Unique Seed Rows Added:', JSON.stringify(result.seeded));
  console.log('Foreign Key Violations:', result.fkErrors.length);
  console.log('Integrity Check:', result.integrity);
  console.log('--- Key Table Counts (Before -> After) ---');
  for (const k of ['fuel_stations', 'station_categories', 'fuel_prices', 'ev_chargers', 'charger_connectors', 'vehicles', 'refueling_transactions', 'fuel_expenses', 'customer_feedback', 'station_verification_records', 'notifications']) {
    console.log(`  ${k.padEnd(30)} ${String(before[k] ?? 0).padStart(4)} -> ${String(after[k] ?? 0).padStart(4)}`);
  }
  closeDb();
}
