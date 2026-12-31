import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';

export const expenseRouter = Router();
expenseRouter.use(requireAuth);

const createTxSchema = z.object({
  vehicleId: z.string().min(1),
  stationId: z.string().optional().nullable(),
  fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']),
  quantity: z.number().positive().max(1000),
  pricePerUnit: z.number().positive().max(2000),
  odometerKm: z.number().min(0).optional(),
  purchasedAt: z.string().optional(),
  notes: z.string().max(200).optional(),
});

expenseRouter.get('/', (req, res) => {
  const db = getDb();
  const vehicleId = typeof req.query.vehicleId === 'string' && req.query.vehicleId ? req.query.vehicleId : null;
  const sql = vehicleId
    ? `SELECT rt.*, v.manufacturer, v.model, v.registration_number, fs.name as station_name
       FROM refueling_transactions rt
       JOIN vehicles v ON v.id = rt.vehicle_id
       LEFT JOIN fuel_stations fs ON fs.id = rt.station_id
       WHERE rt.user_id = ? AND rt.vehicle_id = ?
       ORDER BY rt.purchased_at DESC`
    : `SELECT rt.*, v.manufacturer, v.model, v.registration_number, fs.name as station_name
       FROM refueling_transactions rt
       JOIN vehicles v ON v.id = rt.vehicle_id
       LEFT JOIN fuel_stations fs ON fs.id = rt.station_id
       WHERE rt.user_id = ?
       ORDER BY rt.purchased_at DESC`;
  const rows = (vehicleId
    ? db.prepare(sql).all(req.user!.id, vehicleId)
    : db.prepare(sql).all(req.user!.id)) as Record<string, unknown>[];

  const monthly = db
    .prepare(
      `SELECT expense_month as month, ROUND(SUM(amount_inr), 2) as totalInr, COUNT(*) as count
       FROM fuel_expenses WHERE user_id = ?
       GROUP BY expense_month ORDER BY expense_month ASC`
    )
    .all(req.user!.id);

  const byVehicle = db
    .prepare(
      `SELECT v.id, v.manufacturer || ' ' || v.model as label, v.fuel_type as fuelType, ROUND(SUM(fe.amount_inr), 2) as totalInr, COUNT(*) as fills
       FROM fuel_expenses fe
       JOIN vehicles v ON v.id = fe.vehicle_id
       WHERE fe.user_id = ?
       GROUP BY v.id ORDER BY totalInr DESC`
    )
    .all(req.user!.id);

  const totalSpentInr = rows.reduce((sum, r) => sum + Number(r.total_amount_inr || 0), 0);

  res.json({
    transactions: rows,
    monthly,
    byVehicle,
    summary: {
      totalSpentInr: Math.round(totalSpentInr * 100) / 100,
      recordCount: rows.length,
    },
  });
});

expenseRouter.post('/', (req, res, next) => {
  try {
    const d = createTxSchema.parse(req.body);
    const db = getDb();
    const vehicle = db
      .prepare('SELECT id, fleet_org_id FROM vehicles WHERE id = ? AND owner_user_id = ?')
      .get(d.vehicleId, req.user!.id) as { id: string; fleet_org_id: string | null } | undefined;
    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }
    const unit = d.fuelType === 'ev' ? 'kWh' : d.fuelType === 'cng' || d.fuelType === 'hydrogen' ? 'kg' : 'L';
    const total = Math.round(d.quantity * d.pricePerUnit * 100) / 100;
    const purchasedAt = d.purchasedAt || new Date().toISOString();
    const month = purchasedAt.slice(0, 7);
    const txId = newId();

    db.prepare(
      `INSERT INTO refueling_transactions (id, user_id, vehicle_id, station_id, fuel_type, quantity, unit, price_per_unit, total_amount_inr, odometer_km, source, purchased_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`
    ).run(txId, req.user!.id, d.vehicleId, d.stationId || null, d.fuelType, d.quantity, unit, d.pricePerUnit, total, d.odometerKm ?? null, purchasedAt);

    db.prepare(
      `INSERT INTO fuel_expenses (id, transaction_id, user_id, vehicle_id, fleet_org_id, category, amount_inr, expense_month, notes, created_at)
       VALUES (?, ?, ?, ?, ?, 'fuel', ?, ?, ?, ?)`
    ).run(newId(), txId, req.user!.id, d.vehicleId, vehicle.fleet_org_id, total, month, d.notes || `${d.fuelType.toUpperCase()} refill`, purchasedAt);

    res.status(201).json({ id: txId, totalAmountInr: total });
  } catch (err) {
    next(err);
  }
});

expenseRouter.get('/export.csv', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT rt.purchased_at, v.manufacturer || ' ' || v.model as vehicle, rt.fuel_type, rt.quantity, rt.unit, rt.price_per_unit, rt.total_amount_inr, rt.odometer_km, COALESCE(fs.name, 'Manual entry') as station
       FROM refueling_transactions rt
       JOIN vehicles v ON v.id = rt.vehicle_id
       LEFT JOIN fuel_stations fs ON fs.id = rt.station_id
       WHERE rt.user_id = ? ORDER BY rt.purchased_at DESC`
    )
    .all(req.user!.id) as Record<string, unknown>[];

  const header = 'Date,Vehicle,Fuel Type,Quantity,Unit,Price per Unit (INR),Total (INR),Odometer (km),Station\n';
  const body = rows
    .map((r) =>
      [r.purchased_at, r.vehicle, r.fuel_type, r.quantity, r.unit, r.price_per_unit, r.total_amount_inr, r.odometer_km ?? '', r.station]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',')
    )
    .join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="fuelmap-expenses.csv"');
  res.send(header + body);
});
