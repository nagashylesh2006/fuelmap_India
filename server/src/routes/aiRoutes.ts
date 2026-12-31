import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { handleAiChat } from '../services/aiService.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);

const chatSchema = z.object({
  message: z.string().min(1).max(1500),
  conversationId: z.string().optional(),
  vehicleId: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  language: z.string().max(5).optional(),
  portal: z.string().max(30).optional(),
});

aiRouter.post('/chat', async (req, res, next) => {
  try {
    const d = chatSchema.parse(req.body);
    const result = await handleAiChat({
      user: req.user!,
      message: d.message,
      conversationId: d.conversationId,
      vehicleId: d.vehicleId,
      lat: d.lat,
      lng: d.lng,
      language: d.language,
      portal: d.portal,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

aiRouter.get('/conversations', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, portal, language, title, created_at, updated_at FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
    .all(req.user!.id);
  res.json({ conversations: rows });
});

aiRouter.get('/conversations/:id/messages', (req, res) => {
  const db = getDb();
  const conv = db
    .prepare('SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const messages = db
    .prepare('SELECT id, role, content, tool_calls_json, sources_json, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(req.params.id);
  res.json({ messages });
});

aiRouter.delete('/conversations/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM ai_conversations WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

aiRouter.get('/insights', (req, res) => {
  const db = getDb();
  const monthly = db
    .prepare(
      `SELECT expense_month as month, ROUND(SUM(amount_inr), 2) as total
       FROM fuel_expenses WHERE user_id = ?
       GROUP BY expense_month ORDER BY expense_month DESC LIMIT 3`
    )
    .all(req.user!.id) as { month: string; total: number }[];
  const vehicles = db
    .prepare('SELECT id, manufacturer, model, fuel_type, current_level_pct, tank_or_battery_capacity, avg_efficiency, capacity_unit FROM vehicles WHERE owner_user_id = ?')
    .all(req.user!.id) as Record<string, unknown>[];

  const insights: { title: string; detail: string; kind: 'estimate' | 'alert' | 'trend' }[] = [];
  for (const v of vehicles) {
    const pct = Number(v.current_level_pct);
    const estRange = Math.round(Number(v.tank_or_battery_capacity) * (pct / 100) * Number(v.avg_efficiency));
    if (pct < 20) {
      insights.push({
        title: `Refuel Soon: ${v.manufacturer} ${v.model}`,
        detail: `Level at ${pct}% (~${estRange} km estimated remaining range). Schedule a ${String(v.fuel_type).toUpperCase()} stop before long trips.`,
        kind: 'alert',
      });
    }
  }
  if (monthly.length >= 2) {
    const delta = Math.round(((monthly[0].total - monthly[1].total) / Math.max(1, monthly[1].total)) * 100);
    insights.push({
      title: 'Monthly Spend Trend (Estimated)',
      detail: `${monthly[0].month} spend (₹${Math.round(monthly[0].total).toLocaleString('en-IN')}) is ${delta >= 0 ? '+' : ''}${delta}% compared to ${monthly[1].month} (₹${Math.round(monthly[1].total).toLocaleString('en-IN')}).`,
      kind: 'trend',
    });
  }
  if (vehicles.length > 0 && insights.length < 3) {
    const avgFill = monthly.length > 0 ? Math.round(monthly[0].total) : 3200;
    insights.push({
      title: 'Projected Next 30-Day Fuel Spend',
      detail: `Approx. ₹${avgFill.toLocaleString('en-IN')} based on logged usage patterns. Prediction is approximate.`,
      kind: 'estimate',
    });
  }
  res.json({ insights });
});
