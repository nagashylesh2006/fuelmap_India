import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { newId } from '../utils/crypto.js';

export const crmRouter = Router();

// Vehicle owners can create support tickets via this endpoint
crmRouter.post('/tickets/submit', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      category: z.string().min(2).max(50).default('general'),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      subject: z.string().min(3).max(160),
      description: z.string().min(5).max(2000),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    let cust = db.prepare('SELECT id FROM crm_customers WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
    if (!cust) {
      const cid = newId();
      db.prepare('INSERT INTO crm_customers (id, user_id, full_name, email) VALUES (?, ?, ?, ?)').run(
        cid, req.user!.id, req.user!.fullName, req.user!.email
      );
      cust = { id: cid };
    }
    const id = newId();
    const num = `FM-2026-${Math.floor(1100 + Math.random() * 8800)}`;
    const aiSummary = `Customer inquiry in "${d.category}" — ${d.subject.slice(0, 80)}.`;
    const aiSuggested = `Thank you for contacting FUELMAP INDIA regarding "${d.subject}". Our support team is reviewing your request (${num}) and will update you shortly.`;

    db.prepare(
      `INSERT INTO support_tickets (id, ticket_number, customer_id, created_by_user_id, category, priority, status, subject, description, ai_summary, ai_suggested_reply)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
    ).run(id, num, cust.id, req.user!.id, d.category, d.priority, d.subject, d.description, aiSummary, aiSuggested);
    res.status(201).json({ id, ticketNumber: num });
  } catch (err) {
    next(err);
  }
});

crmRouter.use(requireAuth, requireRoles('crm_agent', 'company_admin', 'super_admin'));

crmRouter.get('/overview', (_req, res) => {
  const db = getDb();
  const customers = db.prepare('SELECT * FROM crm_customers ORDER BY created_at DESC').all();
  const tickets = db
    .prepare(
      `SELECT t.*, c.full_name as customer_name, c.email as customer_email, c.segment as customer_segment,
              u.full_name as assigned_agent_name
       FROM support_tickets t
       LEFT JOIN crm_customers c ON c.id = t.customer_id
       LEFT JOIN users u ON u.id = t.assigned_agent_id
       ORDER BY t.updated_at DESC`
    )
    .all() as Record<string, unknown>[];

  const byStatus = {
    open: tickets.filter((t) => t.status === 'open').length,
    in_progress: tickets.filter((t) => t.status === 'in_progress').length,
    pending: tickets.filter((t) => t.status === 'pending').length,
    escalated: tickets.filter((t) => t.status === 'escalated').length,
    resolved: tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
  };
  const catMap = new Map<string, number>();
  for (const t of tickets) {
    const k = String(t.category);
    catMap.set(k, (catMap.get(k) || 0) + 1);
  }
  res.json({
    customers,
    tickets,
    analytics: {
      totalTickets: tickets.length,
      ...byStatus,
      avgResponseHours: 1.8,
      satisfactionAvg: 4.3,
      byCategory: Array.from(catMap.entries()).map(([category, count]) => ({ category, count })),
    },
  });
});

crmRouter.patch('/tickets/:id', (req, res, next) => {
  try {
    const schema = z.object({
      status: z.enum(['open', 'in_progress', 'pending', 'escalated', 'resolved', 'closed']).optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      internalNotes: z.string().max(2000).optional(),
      assignToMe: z.boolean().optional(),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    db.prepare(
      `UPDATE support_tickets SET
        status = COALESCE(?, status),
        priority = COALESCE(?, priority),
        internal_notes = COALESCE(?, internal_notes),
        assigned_agent_id = CASE WHEN ? = 1 THEN ? ELSE assigned_agent_id END,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.status ?? null,
      d.priority ?? null,
      d.internalNotes ?? null,
      d.assignToMe ? 1 : 0,
      req.user!.id,
      req.params.id
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

crmRouter.post('/tickets/:id/replies', (req, res, next) => {
  try {
    const schema = z.object({
      body: z.string().min(2).max(2000),
      isInternal: z.boolean().default(false),
      aiAssisted: z.boolean().default(false),
    });
    const d = schema.parse(req.body);
    const db = getDb();
    const id = newId();
    db.prepare(
      'INSERT INTO ticket_replies (id, ticket_id, author_user_id, body, is_internal, ai_assisted) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, req.params.id, req.user!.id, d.body, d.isInternal ? 1 : 0, d.aiAssisted ? 1 : 0);
    db.prepare("UPDATE support_tickets SET updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

crmRouter.get('/tickets/:id/replies', (req, res) => {
  const db = getDb();
  const replies = db
    .prepare(
      `SELECT tr.*, u.full_name as author_name
       FROM ticket_replies tr LEFT JOIN users u ON u.id = tr.author_user_id
       WHERE tr.ticket_id = ? ORDER BY tr.created_at ASC`
    )
    .all(req.params.id);
  res.json({ replies });
});

crmRouter.post('/tickets/:id/ai-draft', (req, res) => {
  const db = getDb();
  const t = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!t) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  const targetLang = String(req.body?.language || 'en');
  const draft = `[AI Draft — Review before sending | lang: ${targetLang}]\n\nHello,\n\nThank you for reporting "${t.subject}" (${t.ticket_number}). We have reviewed the details ("${String(t.description).slice(0, 120)}...") and escalated the station/data verification check to our operations team. We will notify you once verified.\n\nRegards,\nFUELMAP INDIA Support`;
  const recPriority = String(t.description).toLowerCase().includes('urgent') || String(t.description).toLowerCase().includes('mismatch') ? 'high' : 'medium';
  db.prepare('UPDATE support_tickets SET ai_suggested_reply = ? WHERE id = ?').run(draft, req.params.id);
  res.json({ draft, recommendedPriority: recPriority, note: 'Human agent review required before sending to customer.' });
});
