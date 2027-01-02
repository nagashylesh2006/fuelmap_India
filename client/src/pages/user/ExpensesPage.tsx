import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Printer, Plus } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch, apiUrl, formatINR, getToken } from '../../api/client';
import type { Vehicle } from '../../types/models';
import { FuelTag } from '../../components/StatusTags';

export function ExpensesPage() {
  const qc = useQueryClient();
  const [filterVehicle, setFilterVehicle] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    vehicleId: '',
    fuelType: 'petrol',
    quantity: 25,
    pricePerUnit: 102.86,
    odometerKm: '',
    notes: '',
  });

  const { data: vData } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
  });
  const vehicles = vData?.vehicles || [];

  const { data } = useQuery({
    queryKey: ['expenses', filterVehicle],
    queryFn: () =>
      apiFetch<{
        transactions: Record<string, unknown>[];
        monthly: { month: string; totalInr: number }[];
        byVehicle: { id: string; label: string; fuelType: string; totalInr: number; fills: number }[];
        summary: { totalSpentInr: number; recordCount: number };
      }>(`/api/expenses${filterVehicle ? `?vehicleId=${filterVehicle}` : ''}`),
  });

  const addRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetVeh = vehicles.find((v) => v.id === (form.vehicleId || vehicles[0]?.id));
    if (!targetVeh) return;
    await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        vehicleId: targetVeh.id,
        fuelType: targetVeh.fuelType,
        quantity: Number(form.quantity),
        pricePerUnit: Number(form.pricePerUnit),
        odometerKm: form.odometerKm ? Number(form.odometerKm) : undefined,
        notes: form.notes,
      }),
    });
    setShowAdd(false);
    setForm({ ...form, notes: '' });
    qc.invalidateQueries({ queryKey: ['expenses'] });
  };

  const downloadCsv = async () => {
    const res = await fetch(apiUrl('/api/expenses/export.csv'), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fuelmap-expenses.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Refueling &amp; Charging Ledger</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Fuel History &amp; Expense Analytics</h1>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button onClick={() => setShowAdd((s) => !s)} className="fm-btn-primary">
            <Plus className="h-4 w-4" /> Log refill / charge
          </button>
          <button onClick={downloadCsv} className="fm-btn-outline">
            <Download className="h-4 w-4" /> CSV
          </button>
          <button onClick={() => window.print()} className="fm-btn-outline">
            <Printer className="h-4 w-4" /> Print PDF
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={addRecord} className="fm-panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="fm-label">Vehicle</label>
            <select className="fm-input" value={form.vehicleId || vehicles[0]?.id || ''} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.manufacturer} {v.model}</option>)}
            </select>
          </div>
          <div>
            <label className="fm-label">Quantity (L/kWh/kg)</label>
            <input type="number" step="0.1" className="fm-input" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
          </div>
          <div>
            <label className="fm-label">Price / Unit (₹)</label>
            <input type="number" step="0.01" className="fm-input" required value={form.pricePerUnit} onChange={(e) => setForm({ ...form, pricePerUnit: Number(e.target.value) })} />
          </div>
          <div>
            <label className="fm-label">Odometer (km)</label>
            <input type="number" className="fm-input" value={form.odometerKm} onChange={(e) => setForm({ ...form, odometerKm: e.target.value })} placeholder="Optional" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="fm-btn-signal w-full">Save Record</button>
          </div>
        </form>
      )}

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="fm-panel p-4 lg:col-span-6">
          <h2 className="mb-3 text-sm font-semibold text-ink">Monthly Expenditure (INR)</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.monthly || []}>
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip formatter={(val: number) => [formatINR(val), 'Total']} />
                <Bar dataKey="totalInr" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="fm-panel p-4 lg:col-span-6">
          <h2 className="mb-3 text-sm font-semibold text-ink">Vehicle-Wise Spend Comparison</h2>
          <div className="space-y-2.5">
            {(data?.byVehicle || []).map((bv) => {
              const max = Math.max(1, ...(data?.byVehicle || []).map((x) => x.totalInr));
              return (
                <div key={bv.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{bv.label} <span className="text-ink-faint">({bv.fills} fills)</span></span>
                    <span className="font-mono font-semibold tabular-nums">{formatINR(bv.totalInr)}</span>
                  </div>
                  <div className="h-2 w-full rounded-sm bg-surface-subtle overflow-hidden">
                    <div className="h-full bg-signal" style={{ width: `${(bv.totalInr / max) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="fm-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="text-sm font-semibold text-ink">
            Transactions ({data?.summary.recordCount || 0}) · Total {formatINR(data?.summary.totalSpentInr || 0)}
          </div>
          <select value={filterVehicle} onChange={(e) => setFilterVehicle(e.target.value)} className="rounded border border-line bg-surface-panel px-2 py-1 text-xs">
            <option value="">All vehicles</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.manufacturer} {v.model}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="fm-th">Date</th>
                <th className="fm-th">Vehicle</th>
                <th className="fm-th">Fuel</th>
                <th className="fm-th">Station</th>
                <th className="fm-th text-right">Qty</th>
                <th className="fm-th text-right">Rate</th>
                <th className="fm-th text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(data?.transactions || []).map((tx) => (
                <tr key={String(tx.id)} className="hover:bg-surface-subtle/50">
                  <td className="fm-td font-mono text-xs">{String(tx.purchased_at).slice(0, 10)}</td>
                  <td className="fm-td text-xs font-medium">{String(tx.manufacturer)} {String(tx.model)}</td>
                  <td className="fm-td"><FuelTag type={String(tx.fuel_type)} /></td>
                  <td className="fm-td text-xs text-ink-muted">{String(tx.station_name || 'Manual entry')}</td>
                  <td className="fm-td text-right font-mono text-xs tabular-nums">{String(tx.quantity)} {String(tx.unit)}</td>
                  <td className="fm-td text-right font-mono text-xs tabular-nums">₹{String(tx.price_per_unit)}</td>
                  <td className="fm-td text-right font-mono text-xs font-semibold tabular-nums">{formatINR(Number(tx.total_amount_inr))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
