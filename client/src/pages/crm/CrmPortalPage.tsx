import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../../api/client';

interface Ticket {
  id: string;
  ticket_number: string;
  customer_name: string;
  customer_email: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  ai_summary: string;
  ai_suggested_reply: string;
  assigned_agent_name: string | null;
}

export function CrmPortalPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [internal, setInternal] = useState(false);

  const { data } = useQuery({
    queryKey: ['crm-overview'],
    queryFn: () =>
      apiFetch<{
        customers: { id: string; full_name: string; email: string; segment: string; satisfaction_score: number }[];
        tickets: Ticket[];
        analytics: { totalTickets: number; open: number; in_progress: number; resolved: number; avgResponseHours: number; satisfactionAvg: number };
      }>('/api/crm/overview'),
  });

  const tickets = data?.tickets || [];
  const active = tickets.find((t) => t.id === selectedId) || tickets[0] || null;

  const { data: repliesData, refetch: refetchReplies } = useQuery({
    queryKey: ['ticket-replies', active?.id],
    queryFn: () => apiFetch<{ replies: { id: string; author_name: string; body: string; is_internal: number; created_at: string }[] }>(`/api/crm/tickets/${active!.id}/replies`),
    enabled: Boolean(active),
  });

  const updateTicket = async (patch: Record<string, unknown>) => {
    if (!active) return;
    await apiFetch(`/api/crm/tickets/${active.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    qc.invalidateQueries({ queryKey: ['crm-overview'] });
  };

  const generateDraft = async () => {
    if (!active) return;
    const res = await apiFetch<{ draft: string }>(`/api/crm/tickets/${active.id}/ai-draft`, {
      method: 'POST',
      body: JSON.stringify({ language: 'en' }),
    });
    setReplyBody(res.draft);
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !replyBody.trim()) return;
    await apiFetch(`/api/crm/tickets/${active.id}/replies`, {
      method: 'POST',
      body: JSON.stringify({ body: replyBody, isInternal: internal, aiAssisted: replyBody.includes('AI Draft') }),
    });
    setReplyBody('');
    refetchReplies();
  };

  return (
    <div className="mx-auto max-w-[1420px] space-y-5 p-4 md:p-6">
      <div className="border-b border-line pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">CRM &amp; Customer Support Desk</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Tickets, Customers &amp; Human-Reviewed AI Replies</h1>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-5">
        <div className="bg-surface-panel p-3.5"><div className="font-mono text-[10px] uppercase text-ink-faint">Total</div><div className="mt-1 font-mono text-xl font-semibold">{data?.analytics.totalTickets ?? 0}</div></div>
        <div className="bg-surface-panel p-3.5"><div className="font-mono text-[10px] uppercase text-ink-faint">Open</div><div className="mt-1 font-mono text-xl font-semibold text-amber-600">{data?.analytics.open ?? 0}</div></div>
        <div className="bg-surface-panel p-3.5"><div className="font-mono text-[10px] uppercase text-ink-faint">In Progress</div><div className="mt-1 font-mono text-xl font-semibold">{data?.analytics.in_progress ?? 0}</div></div>
        <div className="bg-surface-panel p-3.5"><div className="font-mono text-[10px] uppercase text-ink-faint">Resolved</div><div className="mt-1 font-mono text-xl font-semibold text-signal">{data?.analytics.resolved ?? 0}</div></div>
        <div className="bg-surface-panel p-3.5"><div className="font-mono text-[10px] uppercase text-ink-faint">CSAT (Demo)</div><div className="mt-1 font-mono text-xl font-semibold">{data?.analytics.satisfactionAvg ?? 0}★</div></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Ticket Queue */}
        <div className="fm-panel overflow-hidden lg:col-span-5">
          <div className="border-b border-line px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Support Queue
          </div>
          <div className="divide-y divide-line max-h-[560px] overflow-y-auto">
            {tickets.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedId(t.id)}
                className={`w-full p-3.5 text-left transition-colors hover:bg-surface-subtle ${active?.id === t.id ? 'bg-surface-subtle border-l-2 border-navy-900 dark:border-signal' : ''}`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-ink-faint">{t.ticket_number}</span>
                  <span className="uppercase">{t.priority} · {t.status}</span>
                </div>
                <div className="mt-1 text-sm font-semibold text-ink">{t.subject}</div>
                <div className="mt-0.5 text-xs text-ink-muted">{t.customer_name || 'Customer'} · {t.category}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Active Ticket */}
        <div className="fm-panel flex flex-col p-4 space-y-4 lg:col-span-7">
          {active ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                <div>
                  <div className="font-mono text-xs text-ink-faint">{active.ticket_number} · {active.customer_name}</div>
                  <h2 className="text-lg font-semibold text-ink">{active.subject}</h2>
                </div>
                <div className="flex gap-2">
                  <select value={active.status} onChange={(e) => updateTicket({ status: e.target.value })} className="rounded border border-line bg-surface-panel px-2 py-1 text-xs">
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="pending">Pending</option>
                    <option value="escalated">Escalated</option>
                    <option value="resolved">Resolved</option>
                  </select>
                  <select value={active.priority} onChange={(e) => updateTicket({ priority: e.target.value })} className="rounded border border-line bg-surface-panel px-2 py-1 text-xs">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div className="rounded border border-line bg-surface-subtle p-3 text-sm text-ink">
                {active.description}
              </div>

              {active.ai_summary && (
                <div className="border-l-2 border-signal pl-3 text-xs text-ink-muted">
                  <span className="font-semibold text-ink">AI Summary:</span> {active.ai_summary}
                </div>
              )}

              {/* Replies */}
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {(repliesData?.replies || []).map((r) => (
                  <div key={r.id} className={`rounded border p-2.5 text-xs ${r.is_internal ? 'border-amber-500/35 bg-amber-500/10' : 'border-line bg-surface-panel'}`}>
                    <div className="flex justify-between font-semibold text-ink">
                      <span>{r.author_name || 'Agent'} {r.is_internal ? '(Internal Note)' : ''}</span>
                      <span className="font-mono text-[10px] text-ink-faint">{r.created_at.slice(0, 16)}</span>
                    </div>
                    <div className="mt-1 whitespace-pre-line text-ink-muted">{r.body}</div>
                  </div>
                ))}
              </div>

              {/* Composer */}
              <form onSubmit={sendReply} className="space-y-2 border-t border-line pt-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={generateDraft} className="fm-btn-outline py-1 px-2.5 text-xs">
                    <Sparkles className="h-3.5 w-3.5 text-signal" /> Draft AI Reply (review required)
                  </button>
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                    Internal note only
                  </label>
                </div>
                <textarea rows={4} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write or edit reply before sending..." className="fm-input" />
                <div className="flex justify-end">
                  <button type="submit" disabled={!replyBody.trim()} className="fm-btn-primary text-xs">
                    <Send className="h-3.5 w-3.5" /> {internal ? 'Add internal note' : 'Send approved reply'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="py-12 text-center text-sm text-ink-faint">Select a support ticket.</div>
          )}
        </div>
      </div>
    </div>
  );
}
