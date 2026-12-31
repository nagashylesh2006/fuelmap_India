import { Router, type Request } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';
import { calculateEstimatedRangeKm } from '../services/reachabilityService.js';

export const fleetRouter = Router();
fleetRouter.use(requireAuth, requireRoles('fleet_admin', 'super_admin'));

function getOrgId(req: Request): string | null {
  if (req.user!.role === 'super_admin' && typeof req.query?.orgId === 'string') {
    return req.query.orgId;
  }
  return req.user!.fleetOrgId || 'org-deccan-001';
}

fleetRouter.get('/overview', (req, res) => {
  const orgId = getOrgId(req);
  const db = getDb();
  const org = db.prepare('SELECT * FROM fleet_organisations WHERE id = ?').get(orgId) as Record<string, unknown> | undefined;
  if (!org) {
    res.status(404).json({ error: 'Fleet organisation not found' });
    return;
  }

  const vehicles = db
    .prepare(
      `SELECT fv.id as fleet_vehicle_id, fv.department, fv.insurance_expiry, fv.puc_expiry, fv.status as fleet_status,
              fv.last_lat, fv.last_lng, fv.location_authorized,
              d.id as driver_id, d.full_name as driver_name, d.phone as driver_phone,
              v.*
       FROM fleet_vehicles fv
       JOIN vehicles v ON v.id = fv.vehicle_id
       LEFT JOIN drivers d ON d.id = fv.assigned_driver_id
       WHERE fv.fleet_org_id = ?`
    )
    .all(orgId) as Record<string, unknown>[];

  const drivers = db.prepare('SELECT * FROM drivers WHERE fleet_org_id = ? ORDER BY full_name ASC').all(orgId);
  const expenses = db
    .prepare(
      `SELECT fe.*, v.registration_number, v.manufacturer, v.model, v.fuel_type
       FROM fuel_expenses fe
       JOIN vehicles v ON v.id = fe.vehicle_id
       WHERE fe.fleet_org_id = ? ORDER BY fe.created_at DESC`
    )
    .all(orgId) as Record<string, unknown>[];

  const monthlySpend = db
    .prepare(
      `SELECT expense_month as month, ROUND(SUM(amount_inr), 2) as totalInr
       FROM fuel_expenses WHERE fleet_org_id = ?
       GROUP BY expense_month ORDER BY expense_month ASC`
    )
    .all(orgId);

  const totalSpendInr = expenses.reduce((s, e) => s + Number(e.amount_inr || 0), 0);
  const hydratedVehicles = vehicles.map((v) => ({
    ...v,
    estimatedRangeKm: calculateEstimatedRangeKm({
      fuelType: String(v.fuel_type),
      capacity: Number(v.tank_or_battery_capacity),
      capacityUnit: String(v.capacity_unit),
      avgEfficiency: Number(v.avg_efficiency),
      currentLevelPct: Number(v.current_level_pct),
    }),
  }));

  const lowLevelCount = hydratedVehicles.filter((v) => Number((v as Record<string, unknown>).current_level_pct) <= 20).length;
  const aiInsights: string[] = [];
  if (lowLevelCount > 0) {
    aiInsights.push(`${lowLevelCount} fleet vehicle(s) are at or below 20% fuel/battery. Schedule refueling before highway dispatch.`);
  }
  const budget = Number(org.monthly_budget_inr || 0);
  if (budget > 0) {
    const util = Math.round((totalSpendInr / budget) * 100);
    aiInsights.push(`Logged spend is ₹${Math.round(totalSpendInr).toLocaleString('en-IN')} (${util}% of ₹${Math.round(budget).toLocaleString('en-IN')} monthly budget).`);
  }
  const highSpend = hydratedVehicles.sort((a, b) => Number((a as Record<string, unknown>).avg_efficiency) - Number((b as Record<string, unknown>).avg_efficiency))[0];
  if (highSpend) {
    const hv = highSpend as Record<string, unknown>;
    aiInsights.push(`Lowest efficiency unit: ${hv.registration_number || hv.model} (${hv.avg_efficiency} km/${hv.capacity_unit}). Review route idling and tire pressure.`);
  }

  res.json({
    organisation: org,
    vehicles: hydratedVehicles,
    drivers,
    expenses,
    monthlySpend,
    summary: {
      totalVehicles: vehicles.length,
      activeVehicles: vehicles.filter((v) => v.fleet_status === 'active').length,
      lowFuelVehicles: lowLevelCount,
      totalSpendInr: Math.round(totalSpendInr * 100) / 100,
      monthlyBudgetInr: budget,
      driverCount: drivers.length,
    },
    aiInsights,
    allOrgs: req.user!.role === 'super_admin' ? db.prepare('SELECT id, name FROM fleet_organisations').all() : undefined,
  });
});

fleetRouter.post('/drivers', (req, res, next) => {
  try {
    const schema = z.object({ fullName: z.string().min(2), phone: z.string().optional(), licenseNumber: z.string().optional() });
    const d = schema.parse(req.body);
    const orgId = getOrgId(req);
    const db = getDb();
    const id = newId();
    db.prepare('INSERT INTO drivers (id, fleet_org_id, full_name, phone, license_number) VALUES (?, ?, ?, ?, ?)').run(
      id, orgId, d.fullName, d.phone || null, d.licenseNumber || null
    );
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

fleetRouter.post('/vehicles', (req, res, next) => {
  try {
    const schema = z.object({
      registrationNumber: z.string().min(3),
      manufacturer: z.string().min(1),
      model: z.string().min(1),
      fuelType: z.enum(['petrol', 'diesel', 'ev', 'cng', 'hydrogen']),
      capacity: z.number().positive(),
      avgEfficiency: z.number().positive(),
      currentLevelPct: z.number().min(0).max(100).default(70),
      department: z.string().optional(),
      assignedDriverId: z.string().optional().nullable(),
    });
    const d = schema.parse(req.body);
    const orgId = getOrgId(req);
    const db = getDb();
    const vid = newId();
    const unit = d.fuelType === 'ev' ? 'kWh' : d.fuelType === 'cng' || d.fuelType === 'hydrogen' ? 'kg' : 'L';
    db.prepare(
      `INSERT INTO vehicles (id, owner_user_id, fleet_org_id, registration_number, manufacturer, model, vehicle_category, fuel_type, tank_or_battery_capacity, capacity_unit, avg_efficiency, current_level_pct, last_reading_source)
       VALUES (?, ?, ?, ?, ?, ?, 'commercial', ?, ?, ?, ?, ?, 'manual')`
    ).run(vid, req.user!.id, orgId, d.registrationNumber, d.manufacturer, d.model, d.fuelType, d.capacity, unit, d.avgEfficiency, d.currentLevelPct);

    db.prepare(
      `INSERT INTO fleet_vehicles (id, fleet_org_id, vehicle_id, assigned_driver_id, department, status, location_authorized)
       VALUES (?, ?, ?, ?, ?, 'active', 0)`
    ).run(newId(), orgId, vid, d.assignedDriverId || null, d.department || 'Operations');
    res.status(201).json({ id: vid });
  } catch (err) {
    next(err);
  }
});

fleetRouter.get('/export.csv', (req, res) => {
  const orgId = getOrgId(req);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT fe.expense_month, v.registration_number, v.manufacturer || ' ' || v.model as vehicle, v.fuel_type, fe.amount_inr, fe.notes
       FROM fuel_expenses fe
       JOIN vehicles v ON v.id = fe.vehicle_id
       WHERE fe.fleet_org_id = ? ORDER BY fe.created_at DESC`
    )
    .all(orgId) as Record<string, unknown>[];

  const header = 'Month,Registration,Vehicle,Fuel Type,Amount (INR),Notes\n';
  const body = rows
    .map((r) =>
      [r.expense_month, r.registration_number, r.vehicle, r.fuel_type, r.amount_inr, r.notes]
        .map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`)
        .join(',')
    )
    .join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="fleet-fuel-report.csv"');
  res.send(header + body);
});
