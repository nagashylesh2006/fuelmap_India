import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { runDataQualityChecks } from '../services/dataQualityService.js';
import { logAudit } from '../services/auditService.js';

export const adminRouter = Router();

// Notifications endpoint shared by all authenticated users
adminRouter.get('/notifications/mine', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user!.id);
  res.json({ notifications: rows });
});

adminRouter.post('/notifications/:id/read', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
  res.json({ ok: true });
});

adminRouter.use(requireAuth, requireRoles('company_admin', 'super_admin'));

adminRouter.get('/overview', (_req, res) => {
  const db = getDb();
  const count = (tbl: string) => (db.prepare(`SELECT COUNT(*) as c FROM ${tbl}`).get() as { c: number }).c;
  const openTickets = (db.prepare("SELECT COUNT(*) as c FROM support_tickets WHERE status IN ('open','in_progress','pending','escalated')").get() as { c: number }).c;
  const pendingVerifications = (db.prepare("SELECT COUNT(*) as c FROM station_verification_records WHERE status IN ('pending','needs_review')").get() as { c: number }).c;
  const catDist = db
    .prepare('SELECT fuel_type as fuelType, COUNT(*) as count FROM station_categories GROUP BY fuel_type')
    .all();
  const verifDist = db
    .prepare('SELECT verification_status as status, COUNT(*) as count FROM fuel_stations GROUP BY verification_status')
    .all();
  const aiUsage = db
    .prepare('SELECT COUNT(*) as requests, COALESCE(SUM(prompt_tokens + completion_tokens), 0) as totalTokens FROM ai_usage_records')
    .get();

  res.json({
    metrics: {
      totalUsers: count('users'),
      totalVehicles: count('vehicles'),
      totalStations: count('fuel_stations'),
      activeOperators: count('station_operators'),
      fleetOrgs: count('fleet_organisations'),
      openTickets,
      pendingVerifications,
    },
    fuelDistribution: catDist,
    verificationDistribution: verifDist,
    aiUsage,
    qualitySummary: runDataQualityChecks().bySeverity,
  });
});

adminRouter.get('/users', (_req, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.full_name, u.is_active, u.is_email_verified, u.created_at,
              r.slug as role, r.name as role_name, fo.name as fleet_org_name, so.business_name as operator_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN fleet_organisations fo ON fo.id = u.fleet_org_id
       LEFT JOIN station_operators so ON so.id = u.operator_id
       ORDER BY u.created_at DESC`
    )
    .all();
  const roles = db.prepare('SELECT * FROM roles').all();
  res.json({ users, roles });
});

adminRouter.patch('/users/:id/role', requireRoles('super_admin'), (req, res, next) => {
  try {
    const schema = z.object({ roleSlug: z.string(), isActive: z.boolean().optional() });
    const d = schema.parse(req.body);
    const db = getDb();
    const role = db.prepare('SELECT id FROM roles WHERE slug = ?').get(d.roleSlug) as { id: string } | undefined;
    if (!role) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    db.prepare('UPDATE users SET role_id = ?, is_active = COALESCE(?, is_active) WHERE id = ?').run(
      role.id,
      d.isActive === undefined ? null : d.isActive ? 1 : 0,
      String(req.params.id)
    );
    logAudit(req.user!.id, 'admin.change_role', 'user', String(req.params.id), { roleSlug: d.roleSlug }, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/data-quality', (_req, res) => {
  const db = getDb();
  const report = runDataQualityChecks();
  const sources = db.prepare('SELECT * FROM station_data_sources ORDER BY trust_weight DESC').all();
  const verifications = db
    .prepare(
      `SELECT vr.*, fs.name as station_name, fs.city, fs.brand, u.full_name as submitted_by
       FROM station_verification_records vr
       JOIN fuel_stations fs ON fs.id = vr.station_id
       LEFT JOIN users u ON u.id = vr.submitted_by_user_id
       ORDER BY vr.created_at DESC`
    )
    .all();
  res.json({ report, sources, verifications });
});

adminRouter.post('/verifications/:id/decision', (req, res, next) => {
  try {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected', 'needs_review']),
      reviewNotes: z.string().max(500).optional(),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    const rec = db.prepare('SELECT * FROM station_verification_records WHERE id = ?').get(req.params.id) as
      | { id: string; station_id: string }
      | undefined;
    if (!rec) {
      res.status(404).json({ error: 'Verification record not found' });
      return;
    }
    db.prepare(
      `UPDATE station_verification_records SET status = ?, review_notes = ?, reviewed_by_user_id = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(d.decision, d.reviewNotes || null, req.user!.id, req.params.id);

    if (d.decision === 'approved') {
      db.prepare(
        `UPDATE fuel_stations SET verification_status = 'recently_confirmed', confidence_score = 0.88, last_verified_at = datetime('now') WHERE id = ?`
      ).run(rec.station_id);
    }
    logAudit(req.user!.id, 'verification.decision', 'station_verification', req.params.id, { decision: d.decision }, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/ai-settings', (_req, res) => {
  const db = getDb();
  const settings = db.prepare("SELECT * FROM ai_settings WHERE id = 'default'").get();
  const usage = db.prepare('SELECT * FROM ai_usage_records ORDER BY created_at DESC LIMIT 30').all();
  res.json({
    settings,
    usage,
    configuredKeys: {
      openai: Boolean(process.env.OPENAI_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
    },
  });
});

adminRouter.patch('/ai-settings', (req, res, next) => {
  try {
    const schema = z.object({
      activeProvider: z.enum(['local_tools', 'openai', 'gemini']),
      activeModel: z.string().min(1),
      systemPrompt: z.string().min(10).max(2000),
      dailyRequestLimit: z.number().int().min(10).max(1000000),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    db.prepare(
      `UPDATE ai_settings SET active_provider = ?, active_model = ?, system_prompt = ?, daily_request_limit = ?, updated_at = datetime('now') WHERE id = 'default'`
    ).run(d.activeProvider, d.activeModel, d.systemPrompt, d.dailyRequestLimit);
    logAudit(req.user!.id, 'admin.update_ai_settings', 'ai_settings', 'default', { provider: d.activeProvider }, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/audit-logs', (_req, res) => {
  const db = getDb();
  const logs = db
    .prepare(
      `SELECT al.*, u.email as actor_email, u.full_name as actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC LIMIT 80`
    )
    .all();
  res.json({ logs });
});
