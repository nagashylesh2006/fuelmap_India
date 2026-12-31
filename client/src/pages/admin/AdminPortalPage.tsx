import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X, ShieldCheck, Database, Cpu, FileText, Users } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch } from '../../api/client';

type Tab = 'overview' | 'quality' | 'users' | 'ai' | 'audit';

export function AdminPortalPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('overview');
  const [msg, setMsg] = useState<string | null>(null);

  const { data: ov } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () =>
      apiFetch<{
        metrics: { totalUsers: number; totalVehicles: number; totalStations: number; activeOperators: number; fleetOrgs: number; openTickets: number; pendingVerifications: number };
        fuelDistribution: { fuelType: string; count: number }[];
        verificationDistribution: { status: string; count: number }[];
        aiUsage: { requests: number; totalTokens: number };
        qualitySummary: { high: number; medium: number; low: number };
      }>('/api/admin/overview'),
  });

  const { data: dq, refetch: refetchDq } = useQuery({
    queryKey: ['admin-dq'],
    queryFn: () =>
      apiFetch<{
        report: { checkedStations: number; issueCount: number; issues: { id: string; stationName: string; issueType: string; severity: string; description: string; suggestedAction: string }[] };
        sources: { id: string; name: string; source_type: string; trust_weight: number }[];
        verifications: { id: string; station_name: string; city: string; change_type: string; ai_flag_reason: string | null; status: string; submitted_by: string }[];
      }>('/api/admin/data-quality'),
    enabled: tab === 'quality' || tab === 'overview',
  });

  const { data: usersData } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<{ users: { id: string; full_name: string; email: string; role: string; role_name: string; is_active: number }[]; roles: { slug: string; name: string }[] }>('/api/admin/users'),
    enabled: tab === 'users',
  });

  const { data: aiData } = useQuery({
    queryKey: ['admin-ai'],
    queryFn: () =>
      apiFetch<{
        settings: { active_provider: string; active_model: string; system_prompt: string; daily_request_limit: number };
        usage: { id: string; provider: string; model: string; prompt_tokens: number; completion_tokens: number; latency_ms: number; created_at: string }[];
        configuredKeys: { openai: boolean; gemini: boolean };
      }>('/api/admin/ai-settings'),
    enabled: tab === 'ai',
  });

  const { data: auditData } = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => apiFetch<{ logs: { id: string; actor_email: string; action: string; entity_type: string; entity_id: string; created_at: string }[] }>('/api/admin/audit-logs'),
    enabled: tab === 'audit',
  });

  const [provider, setProvider] = useState('local_tools');
  const [model, setModel] = useState('fuelmap-tool-engine-v1');
  const [prompt, setPrompt] = useState('');
  const [limit, setLimit] = useState(5000);

  const decideVerif = async (id: string, decision: 'approved' | 'rejected') => {
    await apiFetch(`/api/admin/verifications/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNotes: `Reviewed via Admin Portal (${decision})` }),
    });
    setMsg(`Verification record ${decision}.`);
    refetchDq();
    qc.invalidateQueries({ queryKey: ['admin-overview'] });
  };

  const saveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/ai-settings', {
      method: 'PATCH',
      body: JSON.stringify({
        activeProvider: provider,
        activeModel: model,
        systemPrompt: prompt || aiData?.settings.system_prompt || 'Be concise and honest.',
        dailyRequestLimit: Number(limit),
      }),
    });
    setMsg('AI provider settings saved. Keys remain server-side only.');
    qc.invalidateQueries({ queryKey: ['admin-ai'] });
  };

  const tabs: { id: Tab; label: string; icon: typeof ShieldCheck }[] = [
    { id: 'overview', label: 'Overview', icon: ShieldCheck },
    { id: 'quality', label: `Data Quality (${ov?.qualitySummary.high ?? 0} high)`, icon: Database },
    { id: 'users', label: 'Users & RBAC', icon: Users },
    { id: 'ai', label: 'AI Admin', icon: Cpu },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
  ];

  return (
    <div className="mx-auto max-w-[1420px] space-y-5 p-4 md:p-6">
      <div className="border-b border-line pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Company Administration Portal</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Platform Governance, Reliability &amp; Audit</h1>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === t.id ? 'border-navy-900 text-navy-900 dark:border-signal dark:text-white' : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {msg && <div className="rounded border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">{msg}</div>}

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
            <div className="bg-surface-panel p-4"><div className="font-mono text-[10px] uppercase text-ink-faint">Users</div><div className="mt-1 font-mono text-2xl font-semibold">{ov?.metrics.totalUsers ?? 0}</div></div>
            <div className="bg-surface-panel p-4"><div className="font-mono text-[10px] uppercase text-ink-faint">Stations</div><div className="mt-1 font-mono text-2xl font-semibold">{ov?.metrics.totalStations ?? 0}</div></div>
            <div className="bg-surface-panel p-4"><div className="font-mono text-[10px] uppercase text-ink-faint">Pending Verifications</div><div className="mt-1 font-mono text-2xl font-semibold text-amber-600">{ov?.metrics.pendingVerifications ?? 0}</div></div>
            <div className="bg-surface-panel p-4"><div className="font-mono text-[10px] uppercase text-ink-faint">AI Requests</div><div className="mt-1 font-mono text-2xl font-semibold text-signal">{ov?.aiUsage.requests ?? 0}</div></div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="fm-panel p-4">
              <h2 className="mb-3 text-sm font-semibold">Fuel Category Coverage</h2>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ov?.fuelDistribution || []}>
                    <XAxis dataKey="fuelType" tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} width={32} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="fm-panel p-4">
              <h2 className="mb-3 text-sm font-semibold">Station Verification Distribution</h2>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ov?.verificationDistribution || []}>
                    <XAxis dataKey="status" tick={{ fontSize: 10, fill: '#6f8096' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} width={32} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#00A86B" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'quality' && dq && (
        <div className="space-y-4">
          <div className="fm-panel overflow-hidden">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">
              Verification Queue (Human Approval Required)
            </div>
            <div className="divide-y divide-line">
              {dq.verifications.map((v) => (
                <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                  <div>
                    <div className="font-semibold text-ink">{v.station_name} <span className="text-ink-faint font-normal">({v.city}) · {v.change_type}</span></div>
                    {v.ai_flag_reason && <div className="mt-0.5 text-amber-800 dark:text-amber-300">AI Flag: {v.ai_flag_reason}</div>}
                    <div className="mt-0.5 font-mono text-[10px] uppercase text-ink-faint">Status: {v.status} · By: {v.submitted_by || 'System'}</div>
                  </div>
                  {(v.status === 'pending' || v.status === 'needs_review') && (
                    <div className="flex gap-1.5">
                      <button onClick={() => decideVerif(v.id, 'approved')} className="fm-btn-signal py-1 px-2.5 text-xs"><Check className="h-3 w-3" /> Approve</button>
                      <button onClick={() => decideVerif(v.id, 'rejected')} className="fm-btn-outline py-1 px-2.5 text-xs text-red-700"><X className="h-3 w-3" /> Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="fm-panel overflow-x-auto">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">
              Automated Data Quality Checks ({dq.report.issueCount} findings across {dq.report.checkedStations} stations)
            </div>
            <table className="w-full border-collapse">
              <thead><tr><th className="fm-th">Severity</th><th className="fm-th">Station</th><th className="fm-th">Issue</th><th className="fm-th">Finding</th></tr></thead>
              <tbody>
                {dq.report.issues.map((i) => (
                  <tr key={i.id}>
                    <td className="fm-td font-mono text-[10px] uppercase font-semibold">{i.severity}</td>
                    <td className="fm-td text-xs font-medium">{i.stationName}</td>
                    <td className="fm-td font-mono text-xs">{i.issueType}</td>
                    <td className="fm-td text-xs text-ink-muted">{i.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="fm-panel overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr><th className="fm-th">Name</th><th className="fm-th">Email</th><th className="fm-th">Role</th><th className="fm-th">Status</th></tr></thead>
            <tbody>
              {(usersData?.users || []).map((u) => (
                <tr key={u.id}>
                  <td className="fm-td text-xs font-semibold">{u.full_name}</td>
                  <td className="fm-td font-mono text-xs text-ink-muted">{u.email}</td>
                  <td className="fm-td font-mono text-xs uppercase">{u.role}</td>
                  <td className="fm-td text-xs">{u.is_active ? 'Active' : 'Disabled'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ai' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <form onSubmit={saveAiConfig} className="fm-panel p-5 space-y-3 lg:col-span-6">
            <h2 className="text-sm font-semibold">AI Provider Configuration</h2>
            <div className="text-xs text-ink-muted">
              Server keys detected — OpenAI: <strong>{aiData?.configuredKeys.openai ? 'Set' : 'Not set'}</strong> · Gemini: <strong>{aiData?.configuredKeys.gemini ? 'Set' : 'Not set'}</strong>. API keys are never sent to the browser.
            </div>
            <div>
              <label className="fm-label">Active provider</label>
              <select className="fm-input" value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="local_tools">Local Deterministic Tool Engine (Zero external key)</option>
                <option value="openai">OpenAI (requires OPENAI_API_KEY)</option>
                <option value="gemini">Google Gemini (requires GEMINI_API_KEY)</option>
              </select>
            </div>
            <div>
              <label className="fm-label">Model ID</label>
              <input className="fm-input" value={model} onChange={(e) => setModel(e.target.value)} />
            </div>
            <div>
              <label className="fm-label">Daily request limit</label>
              <input type="number" className="fm-input" value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
            </div>
            <div>
              <label className="fm-label">System prompt</label>
              <textarea rows={3} className="fm-input" value={prompt || aiData?.settings.system_prompt || ''} onChange={(e) => setPrompt(e.target.value)} />
            </div>
            <button type="submit" className="fm-btn-primary text-xs">Save AI Settings</button>
          </form>

          <div className="fm-panel overflow-x-auto lg:col-span-6">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">Recent AI Usage</div>
            <table className="w-full border-collapse">
              <thead><tr><th className="fm-th">Provider</th><th className="fm-th">Tokens</th><th className="fm-th">Latency</th><th className="fm-th">Time</th></tr></thead>
              <tbody>
                {(aiData?.usage || []).map((u) => (
                  <tr key={u.id}>
                    <td className="fm-td font-mono text-xs">{u.provider}</td>
                    <td className="fm-td font-mono text-xs">{u.prompt_tokens + u.completion_tokens}</td>
                    <td className="fm-td font-mono text-xs">{u.latency_ms}ms</td>
                    <td className="fm-td font-mono text-[10px] text-ink-faint">{u.created_at.slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="fm-panel overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr><th className="fm-th">Time</th><th className="fm-th">Actor</th><th className="fm-th">Action</th><th className="fm-th">Entity</th></tr></thead>
            <tbody>
              {(auditData?.logs || []).map((l) => (
                <tr key={l.id}>
                  <td className="fm-td font-mono text-[11px]">{l.created_at.slice(0, 19)}</td>
                  <td className="fm-td font-mono text-xs">{l.actor_email || 'system'}</td>
                  <td className="fm-td font-mono text-xs font-medium">{l.action}</td>
                  <td className="fm-td text-xs text-ink-muted">{l.entity_type} · {l.entity_id || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
