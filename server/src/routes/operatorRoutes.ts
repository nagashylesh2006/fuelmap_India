import { Router, type Request } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { listStations } from '../services/stationService.js';
import { logAudit } from '../services/auditService.js';
import { newId } from '../utils/crypto.js';

export const operatorRouter = Router();
operatorRouter.use(requireAuth, requireRoles('station_operator', 'super_admin'));

function getOperatorId(req: Request): string {
  return req.user!.operatorId || 'op-iocl-west';
}

operatorRouter.get('/stations', (req, res) => {
  const opId = getOperatorId(req);
  const db = getDb();
  const operator = db.prepare('SELECT * FROM station_operators WHERE id = ?').get(opId);
  const all = listStations();
  const mine = req.user!.role === 'super_admin' ? all.filter((s) => s.operatorId) : all.filter((s) => s.operatorId === opId);
  const stationIds = new Set(mine.map((s) => s.id));
  const reviews = (db.prepare('SELECT * FROM customer_feedback ORDER BY created_at DESC LIMIT 30').all() as Record<string, unknown>[]).filter((r) =>
    stationIds.has(String(r.station_id))
  );
  res.json({
    operator,
    stations: mine,
    reviews,
    analytics: {
      totalStations: mine.length,
      availableStations: mine.filter((s) => s.availabilityStatus === 'available').length,
      avgRating: mine.length > 0 ? Math.round((mine.reduce((a, b) => a + b.ratingAvg, 0) / mine.length) * 10) / 10 : 0,
      estimatedViews30d: mine.length * 412,
      updateCount: mine.filter((s) => s.lastAvailabilityUpdate).length,
      isViewsDemo: true,
    },
  });
});

operatorRouter.post('/stations', (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(3),
      brand: z.string().min(2),
      address: z.string().min(5),
      city: z.string().min(2),
      district: z.string().min(2),
      state: z.string().min(2),
      pinCode: z.string().optional(),
      latitude: z.number().min(6).max(38),
      longitude: z.number().min(68).max(98),
      operatingHours: z.string().default('24 Hours'),
      contactPhone: z.string().optional(),
      categories: z.array(z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen'])).min(1),
      facilities: z.array(z.string()).default([]),
    });
    const d = schema.parse(req.body);
    const opId = getOperatorId(req);
    const db = getDb();
    const sid = newId();
    db.prepare(
      `INSERT INTO fuel_stations (
        id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code,
        latitude, longitude, operating_hours, is_open_24x7, contact_phone, facilities_json,
        availability_status, verification_status, confidence_score, last_availability_update, is_demo
      ) VALUES (?, ?, 'src-operator-sub', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', 'unverified', 0.65, datetime('now'), 0)`
    ).run(
      sid, opId, d.name, d.brand, d.address, d.city, d.district, d.state, d.pinCode || null,
      d.latitude, d.longitude, d.operatingHours, d.operatingHours.toLowerCase().includes('24') ? 1 : 0,
      d.contactPhone || null, JSON.stringify(d.facilities)
    );
    const insCat = db.prepare('INSERT INTO station_categories (station_id, fuel_type) VALUES (?, ?)');
    for (const c of d.categories) insCat.run(sid, c);

    db.prepare(
      `INSERT INTO station_verification_records (id, station_id, submitted_by_user_id, change_type, payload_json, status)
       VALUES (?, ?, ?, 'operator_registration', ?, 'pending')`
    ).run(newId(), sid, req.user!.id, JSON.stringify({ name: d.name, city: d.city, categories: d.categories }));
    logAudit(req.user!.id, 'operator.register_station', 'fuel_station', sid, { name: d.name }, req.ip);
    res.status(201).json({ id: sid });
  } catch (err) {
    next(err);
  }
});

operatorRouter.patch('/stations/:id', (req, res, next) => {
  try {
    const schema = z.object({
      availabilityStatus: z.enum(['available', 'limited', 'unavailable', 'unknown']).optional(),
      operatingHours: z.string().optional(),
      contactPhone: z.string().optional(),
      priceUpdates: z.array(z.object({ fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']), priceInr: z.number().positive() })).optional(),
      connectorUpdates: z.array(z.object({ chargerId: z.string(), connectorType: z.string(), availablePorts: z.number().int().min(0) })).optional(),
    });
    const d = schema.parse(req.body);
    const opId = getOperatorId(req);
    const db = getDb();
    const st = db.prepare('SELECT id, operator_id FROM fuel_stations WHERE id = ?').get(req.params.id) as
      | { id: string; operator_id: string | null }
      | undefined;
    if (!st) {
      res.status(404).json({ error: 'Station not found' });
      return;
    }
    if (req.user!.role !== 'super_admin' && st.operator_id !== opId) {
      res.status(403).json({ error: 'Forbidden: you can only manage your own stations' });
      return;
    }

    if (d.availabilityStatus || d.operatingHours || d.contactPhone) {
      db.prepare(
        `UPDATE fuel_stations SET
          availability_status = COALESCE(?, availability_status),
          operating_hours = COALESCE(?, operating_hours),
          contact_phone = COALESCE(?, contact_phone),
          verification_status = 'operator_reported',
          last_availability_update = datetime('now'),
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(d.availabilityStatus ?? null, d.operatingHours ?? null, d.contactPhone ?? null, req.params.id);
    }
    if (d.priceUpdates) {
      const ins = db.prepare(
        `INSERT INTO fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type, effective_at)
         VALUES (?, ?, ?, ?, ?, 0, 'operator_submission', datetime('now'))
         ON CONFLICT(station_id, fuel_type) DO UPDATE SET
           price_inr = excluded.price_inr,
           is_verified = 0,
           source_type = 'operator_submission',
           effective_at = datetime('now')`
      );
      for (const p of d.priceUpdates) {
        const unit = p.fuelType === 'ev' ? 'kWh' : p.fuelType === 'cng' || p.fuelType === 'hydrogen' ? 'kg' : 'L';
        ins.run(newId(), req.params.id, p.fuelType, p.priceInr, unit);
      }
    }
    if (d.connectorUpdates) {
      const upd = db.prepare(
        `UPDATE charger_connectors SET available_ports = ?, updated_at = datetime('now') WHERE charger_id = ? AND connector_type = ?`
      );
      for (const c of d.connectorUpdates) {
        upd.run(c.availablePorts, c.chargerId, c.connectorType);
      }
    }
    logAudit(req.user!.id, 'operator.update_station', 'fuel_station', req.params.id, d as Record<string, unknown>, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
