import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { getStationById, listStations } from '../services/stationService.js';
import { findReachableStations, planRefuelingRoute } from '../services/reachabilityService.js';
import { resolvePlaceCoords, INDIA_CITY_COORDS } from '../services/geoService.js';
import { newId } from '../utils/crypto.js';

export const stationRouter = Router();

stationRouter.get('/cities', (_req, res) => {
  const list = Object.entries(INDIA_CITY_COORDS)
    .filter(([k]) => !['bangalore', 'mysore', 'gurgaon', 'new delhi'].includes(k))
    .map(([name, c]) => ({
      name: name.replace(/\b\w/g, (l) => l.toUpperCase()),
      ...c,
    }));
  res.json({ cities: list });
});

stationRouter.get('/', optionalAuth, (req, res) => {
  const cats = typeof req.query.categories === 'string' && req.query.categories
    ? req.query.categories.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const avail = typeof req.query.availability === 'string' && req.query.availability
    ? req.query.availability.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;

  const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
  const radiusKm = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : undefined;
  const minRating = req.query.minRating !== undefined ? Number(req.query.minRating) : undefined;
  const minPowerKw = req.query.minPowerKw !== undefined ? Number(req.query.minPowerKw) : undefined;

  const stations = listStations({
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
    categories: cats,
    availability: avail,
    brand: typeof req.query.brand === 'string' ? req.query.brand : undefined,
    state: typeof req.query.state === 'string' ? req.query.state : undefined,
    open24x7: req.query.open24x7 === 'true',
    minRating: Number.isFinite(minRating) ? minRating : undefined,
    connectorType: typeof req.query.connectorType === 'string' && req.query.connectorType ? req.query.connectorType : undefined,
    minPowerKw: Number.isFinite(minPowerKw) ? minPowerKw : undefined,
    lat: Number.isFinite(lat) ? lat : undefined,
    lng: Number.isFinite(lng) ? lng : undefined,
    radiusKm: Number.isFinite(radiusKm) ? radiusKm : undefined,
    userId: req.user?.id,
  });

  res.json({ count: stations.length, stations });
});

stationRouter.get('/reachability', requireAuth, (req, res) => {
  const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : undefined;
  const lat = Number(req.query.lat ?? 12.9716);
  const lng = Number(req.query.lng ?? 77.5946);
  const db = getDb();
  const v = (vehicleId
    ? db.prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?').get(vehicleId, req.user!.id)
    : db.prepare('SELECT * FROM vehicles WHERE owner_user_id = ? ORDER BY created_at ASC LIMIT 1').get(req.user!.id)) as
    | Record<string, unknown>
    | undefined;
  if (!v) {
    res.status(404).json({ error: 'No registered vehicle found for reachability check' });
    return;
  }
  const result = findReachableStations(
    {
      fuelType: String(v.fuel_type),
      capacity: Number(v.tank_or_battery_capacity),
      capacityUnit: String(v.capacity_unit),
      avgEfficiency: Number(v.avg_efficiency),
      currentLevelPct: Number(req.query.levelPct ?? v.current_level_pct),
      preferredConnector: (v.preferred_ev_connector as string | null) || null,
    },
    lat,
    lng,
    req.user!.id
  );
  res.json({ vehicleId: v.id, vehicleLabel: `${v.manufacturer} ${v.model}`, fuelType: v.fuel_type, ...result });
});

const routePlanSchema = z.object({
  origin: z.string().min(1),
  destination: z.string().min(1),
  vehicleId: z.string().optional(),
  levelPct: z.number().min(0).max(100).optional(),
  saveRoute: z.boolean().optional(),
});

stationRouter.post('/plan-route', requireAuth, async (req, res, next) => {
  try {
    const data = routePlanSchema.parse(req.body);
    const origin = resolvePlaceCoords(data.origin);
    const dest = resolvePlaceCoords(data.destination);
    if (!origin || !dest) {
      res.status(400).json({
        error: 'Could not resolve city/PIN code. Supported demo hubs include Bengaluru, Mysuru, Mumbai, Pune, Delhi, Gurugram, Noida, Chennai, Coimbatore, Madurai, Hyderabad, Kochi, Kolkata, Ahmedabad, Vadodara, Jaipur, Chandigarh, Lucknow, Nagpur, Guwahati.',
      });
      return;
    }
    const db = getDb();
    const v = (data.vehicleId
      ? db.prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?').get(data.vehicleId, req.user!.id)
      : db.prepare('SELECT * FROM vehicles WHERE owner_user_id = ? ORDER BY created_at ASC LIMIT 1').get(req.user!.id)) as
      | Record<string, unknown>
      | undefined;
    if (!v) {
      res.status(404).json({ error: 'Please register a vehicle first' });
      return;
    }
    const plan = await planRefuelingRoute({
      originLat: origin.lat,
      originLng: origin.lng,
      destLat: dest.lat,
      destLng: dest.lng,
      vehicle: {
        fuelType: String(v.fuel_type),
        capacity: Number(v.tank_or_battery_capacity),
        capacityUnit: String(v.capacity_unit),
        avgEfficiency: Number(v.avg_efficiency),
        currentLevelPct: data.levelPct ?? Number(v.current_level_pct),
        preferredConnector: (v.preferred_ev_connector as string | null) || null,
      },
      userId: req.user!.id,
    });

    if (data.saveRoute) {
      db.prepare(
        `INSERT INTO routes_and_trips (id, user_id, vehicle_id, origin_name, origin_lat, origin_lng, dest_name, dest_lat, dest_lng, distance_km, estimated_cost_inr, is_saved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        newId(), req.user!.id, String(v.id), origin.name, origin.lat, origin.lng,
        dest.name, dest.lat, dest.lng, plan.route.distanceKm, plan.totalEstimatedCostInr
      );
    }

    res.json({
      origin,
      destination: dest,
      vehicle: { id: v.id, label: `${v.manufacturer} ${v.model}`, fuelType: v.fuel_type },
      ...plan,
    });
  } catch (err) {
    next(err);
  }
});

stationRouter.get('/saved-routes/list', requireAuth, (req, res) => {
  const db = getDb();
  const routes = db
    .prepare('SELECT * FROM routes_and_trips WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id);
  res.json({ routes });
});

stationRouter.get('/favorites/list', requireAuth, (req, res) => {
  const all = listStations({ userId: req.user!.id });
  res.json({ stations: all.filter((s) => s.isFavorite) });
});

stationRouter.get('/:id', optionalAuth, (req, res) => {
  const sid = String(req.params.id);
  const station = getStationById(sid, req.user?.id);
  if (!station) {
    res.status(404).json({ error: 'Station not found' });
    return;
  }
  const db = getDb();
  const reviews = db
    .prepare(
      `SELECT cf.id, cf.rating, cf.comment, cf.created_at, u.full_name as author_name
       FROM customer_feedback cf
       LEFT JOIN users u ON u.id = cf.user_id
       WHERE cf.station_id = ? ORDER BY cf.created_at DESC LIMIT 15`
    )
    .all(sid);
  res.json({ station, reviews });
});

stationRouter.post('/:id/favorite', requireAuth, (req, res) => {
  const sid = String(req.params.id);
  const db = getDb();
  const exists = db
    .prepare('SELECT 1 FROM favorite_stations WHERE user_id = ? AND station_id = ?')
    .get(req.user!.id, sid);
  if (exists) {
    db.prepare('DELETE FROM favorite_stations WHERE user_id = ? AND station_id = ?').run(req.user!.id, sid);
    res.json({ isFavorite: false });
  } else {
    db.prepare('INSERT INTO favorite_stations (user_id, station_id) VALUES (?, ?)').run(req.user!.id, sid);
    res.json({ isFavorite: true });
  }
});

stationRouter.post('/:id/reviews', requireAuth, (req, res, next) => {
  try {
    const sid = String(req.params.id);
    const schema = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().min(2).max(500) });
    const data = schema.parse(req.body);
    const db = getDb();
    db.prepare(
      'INSERT INTO customer_feedback (id, station_id, user_id, rating, comment) VALUES (?, ?, ?, ?, ?)'
    ).run(newId(), sid, req.user!.id, data.rating, data.comment);

    const stats = db
      .prepare('SELECT AVG(rating) as avg_r, COUNT(*) as cnt FROM customer_feedback WHERE station_id = ?')
      .get(sid) as { avg_r: number; cnt: number };
    db.prepare('UPDATE fuel_stations SET rating_avg = ?, rating_count = ? WHERE id = ?').run(
      Math.round((stats.avg_r || 0) * 10) / 10,
      stats.cnt,
      sid
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

stationRouter.post('/:id/report-status', requireAuth, (req, res, next) => {
  try {
    const sid = String(req.params.id);
    const schema = z.object({
      fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']),
      status: z.enum(['available', 'limited', 'unavailable', 'unknown']),
      note: z.string().max(300).optional(),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    db.prepare(
      `INSERT INTO station_availability (id, station_id, fuel_type, status, note, reported_by_user_id, source_type)
       VALUES (?, ?, ?, ?, ?, ?, 'user_report')`
    ).run(newId(), sid, d.fuelType, d.status, d.note || null, req.user!.id);

    db.prepare(
      `INSERT INTO station_verification_records (id, station_id, submitted_by_user_id, change_type, payload_json, status)
       VALUES (?, ?, ?, 'availability_report', ?, 'pending')`
    ).run(newId(), sid, req.user!.id, JSON.stringify(d));
    res.status(201).json({ ok: true, message: 'Report submitted for verification. Live status updates after review.' });
  } catch (err) {
    next(err);
  }
});
