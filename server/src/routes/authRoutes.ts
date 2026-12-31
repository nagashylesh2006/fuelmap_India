import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { hashPassword, newId, signJwt, verifyPassword } from '../utils/crypto.js';
import { requireAuth } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(100),
  phone: z.string().optional(),
  preferredLanguage: z.enum(['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr']).default('en'),
  role: z.enum(['vehicle_owner', 'fleet_admin', 'station_operator']).default('vehicle_owner'),
  defaultCity: z.string().optional(),
  defaultState: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const profileUpdateSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  phone: z.string().optional(),
  preferredLanguage: z.enum(['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr']).optional(),
  themeMode: z.enum(['light', 'dark']).optional(),
  locationConsent: z.boolean().optional(),
  defaultCity: z.string().optional(),
  defaultState: z.string().optional(),
  defaultLat: z.number().optional(),
  defaultLng: z.number().optional(),
  lowFuelThreshold: z.number().min(5).max(50).optional(),
  criticalFuelThreshold: z.number().min(1).max(25).optional(),
  notifyInApp: z.boolean().optional(),
  notifyEmail: z.boolean().optional(),
  notifyPush: z.boolean().optional(),
  notifySms: z.boolean().optional(),
});

authRouter.get('/languages', (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM language_preferences WHERE is_enabled = 1').all();
  res.json({ languages: rows });
});

authRouter.post('/register', (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(data.email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const roleRow = db.prepare('SELECT id, slug FROM roles WHERE slug = ?').get(data.role) as
      | { id: string; slug: string }
      | undefined;
    if (!roleRow) {
      res.status(400).json({ error: 'Invalid role selected' });
      return;
    }

    const userId = newId();
    let fleetOrgId: string | null = null;
    let operatorId: string | null = null;

    if (data.role === 'fleet_admin') {
      fleetOrgId = newId();
      db.prepare(
        'INSERT INTO fleet_organisations (id, name, city, state, monthly_budget_inr) VALUES (?, ?, ?, ?, 200000)'
      ).run(fleetOrgId, `${data.fullName} Fleet`, data.defaultCity || 'Bengaluru', data.defaultState || 'Karnataka');
    } else if (data.role === 'station_operator') {
      operatorId = newId();
      db.prepare(
        'INSERT INTO station_operators (id, business_name, brand, contact_name, contact_email, contact_phone, is_verified) VALUES (?, ?, ?, ?, ?, ?, 0)'
      ).run(operatorId, `${data.fullName} Fuel Services`, 'Independent', data.fullName, data.email, data.phone || null);
    }

    db.prepare(
      `INSERT INTO users (id, email, phone, password_hash, role_id, full_name, fleet_org_id, operator_id, is_email_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(userId, data.email.toLowerCase(), data.phone || null, hashPassword(data.password), roleRow.id, data.fullName, fleetOrgId, operatorId);

    db.prepare(
      `INSERT INTO user_profiles (user_id, preferred_language, default_city, default_state, default_lat, default_lng)
       VALUES (?, ?, ?, ?, 12.9716, 77.5946)`
    ).run(userId, data.preferredLanguage, data.defaultCity || 'Bengaluru', data.defaultState || 'Karnataka');

    db.prepare(
      'INSERT INTO crm_customers (id, user_id, full_name, email, phone, segment) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), userId, data.fullName, data.email.toLowerCase(), data.phone || null, data.role === 'fleet_admin' ? 'enterprise_fleet' : 'standard');

    const token = signJwt({ sub: userId, email: data.email.toLowerCase(), role: roleRow.slug, fleetOrgId, operatorId });
    logAudit(userId, 'auth.register', 'user', userId, { role: roleRow.slug }, req.ip);

    res.status(201).json({
      token,
      user: {
        id: userId,
        email: data.email.toLowerCase(),
        fullName: data.fullName,
        role: roleRow.slug,
        fleetOrgId,
        operatorId,
        preferredLanguage: data.preferredLanguage,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const db = getDb();
    const row = db
      .prepare(
        `SELECT u.*, r.slug as role_slug, p.preferred_language, p.theme_mode, p.location_consent,
                p.default_city, p.default_state, p.default_lat, p.default_lng, p.low_fuel_threshold, p.critical_fuel_threshold
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE lower(u.email) = lower(?)`
      )
      .get(data.email) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(data.password, String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    if (!row.is_active) {
      res.status(403).json({ error: 'Account is deactivated. Contact support.' });
      return;
    }

    const token = signJwt({
      sub: String(row.id),
      email: String(row.email),
      role: String(row.role_slug),
      fleetOrgId: (row.fleet_org_id as string | null) || null,
      operatorId: (row.operator_id as string | null) || null,
    });
    logAudit(String(row.id), 'auth.login', 'user', String(row.id), { role: row.role_slug }, req.ip);

    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        phone: row.phone,
        fullName: row.full_name,
        role: row.role_slug,
        fleetOrgId: row.fleet_org_id,
        operatorId: row.operator_id,
        isEmailVerified: Boolean(row.is_email_verified),
        isPhoneVerified: Boolean(row.is_phone_verified),
        preferredLanguage: row.preferred_language || 'en',
        themeMode: row.theme_mode || 'light',
        locationConsent: Boolean(row.location_consent),
        defaultCity: row.default_city,
        defaultState: row.default_state,
        defaultLat: row.default_lat,
        defaultLng: row.default_lng,
        lowFuelThreshold: row.low_fuel_threshold ?? 20,
        criticalFuelThreshold: row.critical_fuel_threshold ?? 10,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email) {
    res.status(400).json({ error: 'Email is required' });
    return;
  }
  res.json({
    ok: true,
    message: 'If an account matches that email, a password reset link has been queued (SMTP simulation — configure SMTP_* env vars for real email delivery).',
  });
});

authRouter.get('/me', requireAuth, (req, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.full_name, u.is_email_verified, u.is_phone_verified, u.fleet_org_id, u.operator_id,
              r.slug as role_slug, r.name as role_name,
              p.preferred_language, p.theme_mode, p.location_consent, p.default_city, p.default_state, p.default_lat, p.default_lng,
              p.low_fuel_threshold, p.critical_fuel_threshold, p.notify_in_app, p.notify_email, p.notify_push, p.notify_sms
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = ?`
    )
    .get(req.user!.id) as Record<string, unknown>;

  res.json({
    user: {
      id: row.id,
      email: row.email,
      phone: row.phone,
      fullName: row.full_name,
      role: row.role_slug,
      roleName: row.role_name,
      fleetOrgId: row.fleet_org_id,
      operatorId: row.operator_id,
      isEmailVerified: Boolean(row.is_email_verified),
      isPhoneVerified: Boolean(row.is_phone_verified),
      preferredLanguage: row.preferred_language || 'en',
      themeMode: row.theme_mode || 'light',
      locationConsent: Boolean(row.location_consent),
      defaultCity: row.default_city,
      defaultState: row.default_state,
      defaultLat: row.default_lat,
      defaultLng: row.default_lng,
      lowFuelThreshold: row.low_fuel_threshold ?? 20,
      criticalFuelThreshold: row.critical_fuel_threshold ?? 10,
      notifyInApp: Boolean(row.notify_in_app),
      notifyEmail: Boolean(row.notify_email),
      notifyPush: Boolean(row.notify_push),
      notifySms: Boolean(row.notify_sms),
    },
  });
});

authRouter.patch('/profile', requireAuth, (req, res, next) => {
  try {
    const data = profileUpdateSchema.parse(req.body);
    const db = getDb();
    if (data.fullName !== undefined || data.phone !== undefined) {
      db.prepare(
        `UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), updated_at = datetime('now') WHERE id = ?`
      ).run(data.fullName ?? null, data.phone ?? null, req.user!.id);
    }
    db.prepare(
      `UPDATE user_profiles SET
        preferred_language = COALESCE(?, preferred_language),
        theme_mode = COALESCE(?, theme_mode),
        location_consent = COALESCE(?, location_consent),
        default_city = COALESCE(?, default_city),
        default_state = COALESCE(?, default_state),
        default_lat = COALESCE(?, default_lat),
        default_lng = COALESCE(?, default_lng),
        low_fuel_threshold = COALESCE(?, low_fuel_threshold),
        critical_fuel_threshold = COALESCE(?, critical_fuel_threshold),
        notify_in_app = COALESCE(?, notify_in_app),
        notify_email = COALESCE(?, notify_email),
        notify_push = COALESCE(?, notify_push),
        notify_sms = COALESCE(?, notify_sms),
        updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      data.preferredLanguage ?? null,
      data.themeMode ?? null,
      data.locationConsent === undefined ? null : data.locationConsent ? 1 : 0,
      data.defaultCity ?? null,
      data.defaultState ?? null,
      data.defaultLat ?? null,
      data.defaultLng ?? null,
      data.lowFuelThreshold ?? null,
      data.criticalFuelThreshold ?? null,
      data.notifyInApp === undefined ? null : data.notifyInApp ? 1 : 0,
      data.notifyEmail === undefined ? null : data.notifyEmail ? 1 : 0,
      data.notifyPush === undefined ? null : data.notifyPush ? 1 : 0,
      data.notifySms === undefined ? null : data.notifySms ? 1 : 0,
      req.user!.id
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/export-my-data', requireAuth, (req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT id, email, phone, full_name, created_at FROM users WHERE id = ?').get(req.user!.id);
  const vehicles = db.prepare('SELECT * FROM vehicles WHERE owner_user_id = ?').all(req.user!.id);
  const expenses = db.prepare('SELECT * FROM fuel_expenses WHERE user_id = ?').all(req.user!.id);
  const tickets = db.prepare('SELECT ticket_number, category, status, subject, created_at FROM support_tickets WHERE created_by_user_id = ?').all(req.user!.id);
  logAudit(req.user!.id, 'privacy.data_export', 'user', req.user!.id, undefined, req.ip);
  res.json({ exportedAt: new Date().toISOString(), user, vehicles, expenses, tickets });
});
