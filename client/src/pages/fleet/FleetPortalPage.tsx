import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Printer } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch, apiUrl, formatINR, getToken } from '../../api/client';
import { FuelGauge } from '../../components/FuelGauge';
import { FuelTag } from '../../components/StatusTags';

export function FleetPortalPage() {
  const qc = useQueryClient();
  const [orgId, setOrgId] = useState('');
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverLicense, setDriverLicense] = useState('');

  const { data } = useQuery({
    queryKey: ['fleet-overview', orgId],
    queryFn: () =>
      apiFetch<{
        organisation: { id: string; name: string; gst_ref: string; city: string; state: string; monthly_budget_inr: number };
        vehicles: Record<string, unknown>[];
        drivers: { id: string; full_name: string; phone: string; license_number: string; status: string }[];
        monthlySpend: { month: string; totalInr: number }[];
        summary: { totalVehicles: number; activeVehicles: number; lowFuelVehicles: number; totalSpendInr: number; monthlyBudgetInr: number; driverCount: number };
        aiInsights: string[];
        allOrgs?: { id: string; name: string }[];
      }>(`/api/fleet/overview${orgId ? `?orgId=${orgId}` : ''}`),
  });

  const addDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch(`/api/fleet/drivers${orgId ? `?orgId=${orgId}` : ''}`, {
      method: 'POST',
      body: JSON.stringify({ fullName: driverName, phone: driverPhone, licenseNumber: driverLicense }),
    });
    setDriverName('');
    setDriverPhone('');
    setDriverLicense('');
    setShowAddDriver(false);
    qc.invalidateQueries({ queryKey: ['fleet-overview'] });
  };

  const downloadCsv = async () => {
    const res = await fetch(apiUrl(`/api/fleet/export.csv${orgId ? `?orgId=${orgId}` : ''}`), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fleet-fuel-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">
            Fleet Management Portal · Org-Isolated Workspace
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {data?.organisation.name || 'Loading fleet...'}
          </h1>
          <div className="text-xs text-ink-muted">
            {data?.organisation.city}, {data?.organisation.state} · GSTIN: <span className="font-mono">{data?.organisation.gst_ref || '—'}</span>
          </div>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          {data?.allOrgs && (
            <select value={orgId || data.organisation.id} onChange={(e) => setOrgId(e.target.value)} className="rounded border border-line bg-surface-panel px-2.5 py-2 text-xs">
              {data.allOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <button onClick={() => setShowAddDriver((s) => !s)} className="fm-btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" /> Add driver
          </button>
          <button onClick={downloadCsv} className="fm-btn-outline text-xs">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button onClick={() => window.print()} className="fm-btn-outline text-xs">
            <Printer className="h-3.5 w-3.5" /> Print PDF
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Fleet Units</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{data?.summary.totalVehicles ?? 0}</div>
          <div className="text-xs text-ink-muted">{data?.summary.activeVehicles ?? 0} active</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Low Fuel Alerts</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-600">{data?.summary.lowFuelVehicles ?? 0}</div>
          <div className="text-xs text-ink-muted">≤ 20% level</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Logged Spend</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{formatINR(data?.summary.totalSpendInr)}</div>
          <div className="text-xs text-ink-muted">Budget {formatINR(data?.summary.monthlyBudgetInr)}</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Drivers Assigned</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{data?.summary.driverCount ?? 0}</div>
          <div className="text-xs text-ink-muted">Active roster</div>
        </div>
      </div>

      {showAddDriver && (
        <form onSubmit={addDriver} className="fm-panel grid gap-3 p-4 sm:grid-cols-4">
          <input className="fm-input" required placeholder="Driver full name" value={driverName} onChange={(e) => setDriverName(e.target.value)} />
          <input className="fm-input" placeholder="+91 Mobile" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} />
          <input className="fm-input" placeholder="DL Number" value={driverLicense} onChange={(e) => setDriverLicense(e.target.value)} />
          <button type="submit" className="fm-btn-signal">Save Driver</button>
        </form>
      )}

      {/* Vehicles Table */}
      <section className="fm-panel overflow-hidden">
        <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">
          Assigned Fleet Vehicles &amp; Fuel Status
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="fm-th">Registration / Unit</th>
                <th className="fm-th">Fuel</th>
                <th className="fm-th">Driver</th>
                <th className="fm-th">Corridor</th>
                <th className="fm-th w-64">Level &amp; Range</th>
              </tr>
            </thead>
            <tbody>
              {(data?.vehicles || []).map((v) => (
                <tr key={String(v.id)}>
                  <td className="fm-td">
                    <div className="font-mono text-xs font-semibold text-ink">{String(v.registration_number)}</div>
                    <div className="text-xs text-ink-muted">{String(v.manufacturer)} {String(v.model)}</div>
                  </td>
                  <td className="fm-td"><FuelTag type={String(v.fuel_type)} /></td>
                  <td className="fm-td text-xs">
                    <div>{String(v.driver_name || 'Unassigned')}</div>
                    <div className="font-mono text-[10px] text-ink-faint">{String(v.driver_phone || '')}</div>
                  </td>
                  <td className="fm-td text-xs text-ink-muted">{String(v.department || '—')}</td>
                  <td className="fm-td">
                    <FuelGauge
                      levelPct={Number(v.current_level_pct)}
                      unitLabel={`${v.tank_or_battery_capacity} ${v.capacity_unit}`}
                      estimatedRangeKm={Number(v.estimatedRangeKm)}
                      source={String(v.last_reading_source)}
                      compact
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="fm-panel p-4 lg:col-span-7">
          <h2 className="mb-3 text-sm font-semibold text-ink">Monthly Fleet Fuel Expenditure</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.monthlySpend || []}>
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} width={56} />
                <Tooltip formatter={(val: number) => [formatINR(val), 'Spend']} />
                <Bar dataKey="totalInr" fill="#00A86B" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="fm-panel p-4 space-y-3 lg:col-span-5">
          <h2 className="text-sm font-semibold text-ink">AI Fleet Insights</h2>
          {(data?.aiInsights || []).map((ins, i) => (
            <div key={i} className="border-l-2 border-navy-900 pl-3 text-xs text-ink-muted dark:border-signal">
              {ins}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
