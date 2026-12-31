import { getDb } from '../db/connection.js';
import { newId } from '../utils/crypto.js';

export function createNotification(
  userId: string,
  type: string,
  title: string,
  message: string,
  channel = 'in_app',
  metadata?: Record<string, unknown>
): string {
  const db = getDb();
  const id = newId();
  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, message, channel, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, type, title, message, channel, metadata ? JSON.stringify(metadata) : null);
  return id;
}

export function evaluateVehicleAlerts(
  userId: string,
  vehicleId: string,
  label: string,
  levelPct: number,
  estimatedRangeKm: number,
  lowThreshold: number,
  criticalThreshold: number
): void {
  if (levelPct <= criticalThreshold) {
    createNotification(
      userId,
      'critical_range',
      `Critical Level — ${label}`,
      `Fuel/battery is at ${Math.round(levelPct)}% (approx. ${Math.round(estimatedRangeKm)} km remaining). Locate a compatible station immediately.`,
      'in_app',
      { vehicleId, levelPct, estimatedRangeKm }
    );
  } else if (levelPct <= lowThreshold) {
    createNotification(
      userId,
      'low_fuel',
      `Low Level — ${label}`,
      `Fuel/battery is at ${Math.round(levelPct)}% (approx. ${Math.round(estimatedRangeKm)} km remaining). Refueling recommended.`,
      'in_app',
      { vehicleId, levelPct, estimatedRangeKm }
    );
  }
}
