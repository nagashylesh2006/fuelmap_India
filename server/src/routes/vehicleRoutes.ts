import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { calculateEstimatedRangeKm, getLevelStatus } from '../services/reachabilityService.js';
import { evaluateVehicleAlerts } from '../services/notificationService.js';

export const vehicleRouter = Router();
vehicleRouter.use(requireAuth);

const createVehicleSchema = z.object({
  registrationNumber: z.string().max(24).optional().nullable(),
  manufacturer: z.string().min(1).max(80),
  model: z.string().min(1).max(100),
  vehicleCategory: z.enum(['hatchback', 'sedan', 'suv', 'mpv', 'two_wheeler', 'commercial']).default('suv'),
  fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']),
  tankOrBatteryCapacity: z.number().positive().max(1000),
  avgEfficiency: z.number().positive().max(300),
  manufacturingYear: z.number().int().min(1980).max(2027).optional().nullable(),
  currentLevelPct: z.number().min(0).max(100).default(50),
  preferredEvConnector: z.string().optional().nullable(),
  odometerKm: z.number().min(0).default(0),
  alertThresholdLow: z.number().int().min(5).max(50).default(20),
  alertThresholdCritical: z.number().int().min(1).max(25).default(10),
});

const readingSchema = z.object({
  levelPct: z.number().min(0).max(100),
  source: z.enum(['manual', 'estimated', 'telemetry', 'obd2', 'manufacturer_api']).default('manual'),
  odometerKm: z.number().min(0).optional(),
});

function formatVehicle(row: Record<string, unknown>) {
  const levelPct = Number(row.current_level_pct);
  const capacity = Number(row.tank_or_battery_capacity);
  const avgEfficiency = Number(row.avg_efficiency);
  const estimatedRangeKm = calculateEstimatedRangeKm({
    fuelType: String(row.fuel_type),
    capacity,
    capacityUnit: String(row.capacity_unit),
    avgEfficiency,
    currentLevelPct: levelPct,
  });
  const fullRangeKm = Math.round(capacity * avgEfficiency);
  const status = getLevelStatus(levelPct);
  return {
    id: row.id,
    registrationNumber: row.registration_number,
    manufacturer: row.manufacturer,
    model: row.model,
    vehicleCategory: row.vehicle_category,
    fuelType: row.fuel_type,
    tankOrBatteryCapacity: capacity,
    capacityUnit: row.capacity_unit,
    avgEfficiency,
    manufacturingYear: row.manufacturing_year,
    currentLevelPct: levelPct,
    estimatedRangeKm,
    fullRangeKm,
    statusBand: status.band,
    statusLabel: status.label,
    alertThresholdLow: Number(row.alert_threshold_low),
    alertThresholdCritical: Number(row.alert_threshold_critical),
    preferredEvConnector: row.preferred_ev_connector,
    lastReadingSource: row.last_reading_source,
    lastReadingAt: row.last_reading_at,
    odometerKm: Number(row.odometer_km),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

vehicleRouter.get('/', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM vehicles WHERE owner_user_id = ? ORDER BY created_at ASC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ vehicles: rows.map(formatVehicle) });
});

vehicleRouter.post('/', (req, res, next) => {
  try {
    const d = createVehicleSchema.parse(req.body);
    const db = getDb();
    const id = newId();
    const unit = d.fuelType === 'ev' ? 'kWh' : d.fuelType === 'cng' || d.fuelType === 'hydrogen' ? 'kg' : 'L';
    db.prepare(
      `INSERT INTO vehicles (
        id, owner_user_id, registration_number, manufacturer, model, vehicle_category, fuel_type,
        tank_or_battery_capacity, capacity_unit, avg_efficiency, manufacturing_year, current_level_pct,
        preferred_ev_connector, alert_threshold_low, alert_threshold_critical, odometer_km, last_reading_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')`
    ).run(
      id, req.user!.id, d.registrationNumber || null, d.manufacturer, d.model, d.vehicleCategory, d.fuelType,
      d.tankOrBatteryCapacity, unit, d.avgEfficiency, d.manufacturingYear ?? null, d.currentLevelPct,
      d.preferredEvConnector || null, d.alertThresholdLow, d.alertThresholdCritical, d.odometerKm
    );

    const est = calculateEstimatedRangeKm({
      fuelType: d.fuelType,
      capacity: d.tankOrBatteryCapacity,
      capacityUnit: unit,
      avgEfficiency: d.avgEfficiency,
      currentLevelPct: d.currentLevelPct,
    });
    db.prepare(
      'INSERT INTO vehicle_fuel_readings (id, vehicle_id, level_pct, estimated_range_km, odometer_km, source) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), id, d.currentLevelPct, est, d.odometerKm, 'manual');

    const created = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ vehicle: formatVehicle(created) });
  } catch (err) {
    next(err);
  }
});

vehicleRouter.patch('/:id', (req, res, next) => {
  try {
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }
    const d = createVehicleSchema.partial().parse(req.body);
    const fuelType = d.fuelType ?? String(existing.fuel_type);
    const unit = fuelType === 'ev' ? 'kWh' : fuelType === 'cng' || fuelType === 'hydrogen' ? 'kg' : 'L';
    db.prepare(
      `UPDATE vehicles SET
        registration_number = COALESCE(?, registration_number),
        manufacturer = COALESCE(?, manufacturer),
        model = COALESCE(?, model),
        vehicle_category = COALESCE(?, vehicle_category),
        fuel_type = ?,
        capacity_unit = ?,
        tank_or_battery_capacity = COALESCE(?, tank_or_battery_capacity),
        avg_efficiency = COALESCE(?, avg_efficiency),
        manufacturing_year = COALESCE(?, manufacturing_year),
        preferred_ev_connector = COALESCE(?, preferred_ev_connector),
        alert_threshold_low = COALESCE(?, alert_threshold_low),
        alert_threshold_critical = COALESCE(?, alert_threshold_critical),
        odometer_km = COALESCE(?, odometer_km)
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      d.registrationNumber ?? null,
      d.manufacturer ?? null,
      d.model ?? null,
      d.vehicleCategory ?? null,
      fuelType,
      unit,
      d.tankOrBatteryCapacity ?? null,
      d.avgEfficiency ?? null,
      d.manufacturingYear ?? null,
      d.preferredEvConnector ?? null,
      d.alertThresholdLow ?? null,
      d.alertThresholdCritical ?? null,
      d.odometerKm ?? null,
      req.params.id,
      req.user!.id
    );
    const updated = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ vehicle: formatVehicle(updated) });
  } catch (err) {
    next(err);
  }
});

vehicleRouter.delete('/:id', (req, res) => {
  const db = getDb();
  const r = db.prepare('DELETE FROM vehicles WHERE id = ? AND owner_user_id = ?').run(req.params.id, req.user!.id);
  if (r.changes === 0) {
    res.status(404).json({ error: 'Vehicle not found' });
    return;
  }
  res.json({ ok: true });
});

vehicleRouter.post('/:id/readings', (req, res, next) => {
  try {
    const data = readingSchema.parse(req.body);
    const db = getDb();
    const v = db
      .prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!v) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }
    const est = calculateEstimatedRangeKm({
      fuelType: String(v.fuel_type),
      capacity: Number(v.tank_or_battery_capacity),
      capacityUnit: String(v.capacity_unit),
      avgEfficiency: Number(v.avg_efficiency),
      currentLevelPct: data.levelPct,
    });
    const odo = data.odometerKm ?? Number(v.odometer_km);
    db.prepare(
      `UPDATE vehicles SET current_level_pct = ?, last_reading_source = ?, odometer_km = ?, last_reading_at = datetime('now')
       WHERE id = ?`
    ).run(data.levelPct, data.source, odo, req.params.id);

    const rid = newId();
    db.prepare(
      'INSERT INTO vehicle_fuel_readings (id, vehicle_id, level_pct, estimated_range_km, odometer_km, source) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(rid, req.params.id, data.levelPct, est, odo, data.source);

    evaluateVehicleAlerts(
      req.user!.id,
      String(v.id),
      `${v.manufacturer} ${v.model}`,
      data.levelPct,
      est,
      Number(v.alert_threshold_low),
      Number(v.alert_threshold_critical)
    );

    const updated = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.status(201).json({ vehicle: formatVehicle(updated) });
  } catch (err) {
    next(err);
  }
});

vehicleRouter.get('/:id/readings', (req, res) => {
  const db = getDb();
  const v = db.prepare('SELECT id FROM vehicles WHERE id = ? AND owner_user_id = ?').get(req.params.id, req.user!.id);
  if (!v) {
    res.status(404).json({ error: 'Vehicle not found' });
    return;
  }
  const readings = db
    .prepare('SELECT * FROM vehicle_fuel_readings WHERE vehicle_id = ? ORDER BY recorded_at DESC LIMIT 30')
    .all(req.params.id);
  res.json({ readings });
});
