import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { findReachableStations } from '../services/reachabilityService.js';
import { createNotification } from '../services/notificationService.js';
import { logAudit } from '../services/auditService.js';
import { newId } from '../utils/crypto.js';

export const emergencyRouter = Router();
emergencyRouter.use(requireAuth);

const createRequestSchema = z.object({
  vehicleId: z.string().optional().nullable(),
  fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']),
  levelPct: z.number().min(0).max(100),
  estimatedRangeKm: z.number().min(0),
  latitude: z.number().optional().nullable(),
  longitude: z.number().optional().nullable(),
  locationShared: z.boolean().default(false),
  recommendedStationId: z.string().optional().nullable(),
  notes: z.string().max(400).optional(),
});

emergencyRouter.get('/status', (req, res) => {
  const lat = Number(req.query.lat ?? 12.9716);
  const lng = Number(req.query.lng ?? 77.5946);
  const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : undefined;
  const db = getDb();
  const v = (vehicleId
    ? db.prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?').get(vehicleId, req.user!.id)
    : db.prepare('SELECT * FROM vehicles WHERE owner_user_id = ? ORDER BY current_level_pct ASC LIMIT 1').get(req.user!.id)) as
    | Record<string, unknown>
    | undefined;

  let reachability = null;
  let triggers: string[] = [];
  if (v) {
    const pct = Number(v.current_level_pct);
    reachability = findReachableStations(
      {
        fuelType: String(v.fuel_type),
        capacity: Number(v.tank_or_battery_capacity),
        capacityUnit: String(v.capacity_unit),
        avgEfficiency: Number(v.avg_efficiency),
        currentLevelPct: pct,
        preferredConnector: (v.preferred_ev_connector as string | null) || null,
      },
      lat,
      lng,
      req.user!.id
    );
    if (pct <= 10) triggers.push('Critical fuel/battery level (<= 10%)');
    else if (pct <= 19) triggers.push('Low fuel/battery level (<= 19%)');
    if (reachability.recommended.length === 0) triggers.push('No verified compatible station within safe 85% range buffer');
  }

  const requests = db
    .prepare(
      `SELECT er.*, fs.name as recommended_station_name, v.manufacturer, v.model
       FROM emergency_assistance_requests er
       LEFT JOIN fuel_stations fs ON fs.id = er.recommended_station_id
       LEFT JOIN vehicles v ON v.id = er.vehicle_id
       WHERE er.user_id = ? ORDER BY er.created_at DESC LIMIT 10`
    )
    .all(req.user!.id);

  res.json({
    activeVehicle: v ? { id: v.id, label: `${v.manufacturer} ${v.model}`, fuelType: v.fuel_type, levelPct: v.current_level_pct } : null,
    triggers,
    reachability,
    requests,
    emergencyContacts: [
      { label: 'National Emergency (India)', number: '112', type: 'official' },
      { label: 'National Highway Helpline', number: '1033', type: 'official' },
      { label: 'FUELMAP Demo Roadside Desk', number: '+91 1800 000 0000', type: 'demo_placeholder' },
    ],
    honestyNotice:
      'Emergency requests created here are logged inside FUELMAP INDIA for tracking. External emergency services (112/1033) are NOT automatically dispatched.',
  });
});

emergencyRouter.post('/requests', (req, res, next) => {
  try {
    const d = createRequestSchema.parse(req.body);
    const db = getDb();
    const id = newId();
    db.prepare(
      `INSERT INTO emergency_assistance_requests (
        id, user_id, vehicle_id, fuel_type, level_pct, estimated_range_km,
        latitude, longitude, location_shared, recommended_station_id, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    ).run(
      id, req.user!.id, d.vehicleId || null, d.fuelType, d.levelPct, d.estimatedRangeKm,
      d.locationShared ? d.latitude ?? null : null,
      d.locationShared ? d.longitude ?? null : null,
      d.locationShared ? 1 : 0,
      d.recommendedStationId || null,
      d.notes || null
    );

    createNotification(
      req.user!.id,
      'emergency',
      'Emergency Request Logged',
      `Assistance request ${id.slice(0, 8)} recorded (${d.fuelType.toUpperCase()} at ${d.levelPct}%). This does not auto-dial 112/1033.`,
      'in_app',
      { requestId: id }
    );
    logAudit(req.user!.id, 'emergency.create', 'emergency_request', id, { fuelType: d.fuelType, levelPct: d.levelPct }, req.ip);

    res.status(201).json({
      id,
      status: 'open',
      notice: 'Request saved locally. No external emergency service has been contacted automatically.',
    });
  } catch (err) {
    next(err);
  }
});
