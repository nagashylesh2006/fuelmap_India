import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MapPin, Route, AlertTriangle, ArrowUpRight, Plus, Gauge } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch, formatINR, formatRelativeTime } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { FuelStation, Vehicle } from '../../types/models';
import { FuelGauge } from '../../components/FuelGauge';
import { AvailabilityDot, FuelTag, VerificationLabel } from '../../components/StatusTags';

export function DashboardPage() {
  const { user, activeVehicleId, setActiveVehicleId } = useAuth();

  const { data: vData } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
  });
  const vehicles = vData?.vehicles || [];
  const active = vehicles.find((v) => v.id === activeVehicleId) || vehicles[0];

  const { data: reachData } = useQuery({
    queryKey: ['reachability', active?.id, user?.defaultLat, user?.defaultLng],
    queryFn: () =>
      apiFetch<{
        estimatedRangeKm: number;
        safeRangeKm: number;
        recommended: FuelStation[];
        reachable: FuelStation[];
        unreachable: FuelStation[];
      }>(
        `/api/stations/reachability?vehicleId=${active!.id}&lat=${user?.defaultLat ?? 12.9716}&lng=${user?.defaultLng ?? 77.5946}`
      ),
    enabled: Boolean(active),
  });

  const { data: expData } = useQuery({
    queryKey: ['expenses'],
    queryFn: () =>
      apiFetch<{
        monthly: { month: string; totalInr: number }[];
        summary: { totalSpentInr: number; recordCount: number };
      }>('/api/expenses'),
  });

  const { data: insightsData } = useQuery({
    queryKey: ['ai-insights'],
    queryFn: () =>
      apiFetch<{ insights: { title: string; detail: string; kind: string }[] }>('/api/ai/insights'),
  });

  const recommended = reachData?.recommended || [];
  const reachable = reachData?.reachable || [];
  const lowVehicles = vehicles.filter((v) => v.currentLevelPct <= v.alertThresholdLow);

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 p-4 md:p-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">
            Vehicle Owner Console · {user?.defaultCity || 'Bengaluru'}, India
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Mobility &amp; Fuel Overview
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/map" className="fm-btn-primary">
            <MapPin className="h-4 w-4" /> Find stations
          </Link>
          <Link to="/routes" className="fm-btn-outline">
            <Route className="h-4 w-4" /> Plan route
          </Link>
          <Link to="/emergency" className="fm-btn-outline border-red-600/35 text-red-700 hover:bg-red-50 dark:text-red-400">
            <AlertTriangle className="h-4 w-4" /> Emergency
          </Link>
        </div>
      </div>

      {/* Low-fuel alert strip */}
      {lowVehicles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>{lowVehicles.map((v) => `${v.manufacturer} ${v.model} (${v.currentLevelPct}%)`).join(', ')}</strong>{' '}
              below alert threshold. Refueling recommended before longer highway trips.
            </span>
          </div>
          <Link to="/map" className="font-mono text-xs font-semibold uppercase text-amber-900 underline dark:text-amber-200">
            Locate compatible stop
          </Link>
        </div>
      )}

      {/* Primary Asymmetric Grid: Active Vehicle Instrument + KPI Strip */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="fm-panel p-5 lg:col-span-7">
          {active ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <FuelTag type={active.fuelType} />
                    <span className="font-mono text-[11px] text-ink-faint">
                      {active.registrationNumber || 'Unregistered'}
                    </span>
                  </div>
                  <h2 className="mt-2 text-xl font-semibold text-ink">
                    {active.manufacturer} {active.model}
                  </h2>
                  <div className="mt-0.5 text-xs text-ink-muted">
                    Capacity {active.tankOrBatteryCapacity} {active.capacityUnit} · Avg {active.avgEfficiency} km/{active.capacityUnit} · Updated {formatRelativeTime(active.lastReadingAt)}
                  </div>
                </div>
                <Link to="/vehicles" className="fm-btn-outline text-xs py-1.5">
                  <Gauge className="h-3.5 w-3.5" /> Update reading
                </Link>
              </div>

              <div className="mt-5">
                <FuelGauge
                  levelPct={active.currentLevelPct}
                  unitLabel={`${active.tankOrBatteryCapacity} ${active.capacityUnit}`}
                  estimatedRangeKm={active.estimatedRangeKm}
                  source={active.lastReadingSource}
                />
              </div>

              {/* Vehicle switcher tabs */}
              <div className="mt-5 flex flex-wrap gap-1.5 border-t border-line pt-3">
                {vehicles.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setActiveVehicleId(v.id)}
                    className={`rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors ${
                      v.id === active.id
                        ? 'border-navy-900 bg-navy-900 text-white dark:border-signal dark:bg-signal'
                        : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
                    }`}
                  >
                    {v.model.split(' ')[0]} · <span className="font-mono tabular-nums">{v.currentLevelPct}%</span>
                  </button>
                ))}
                <Link to="/vehicles" className="inline-flex items-center gap-1 rounded-sm border border-dashed border-line-strong px-2.5 py-1 text-xs text-ink-muted hover:text-ink">
                  <Plus className="h-3 w-3" /> Add
                </Link>
              </div>
            </>
          ) : (
            <div className="py-10 text-center">
              <p className="text-sm text-ink-muted">Register your first vehicle to calculate range and reachable stations.</p>
              <Link to="/vehicles" className="fm-btn-primary mt-3">Register Vehicle</Link>
            </div>
          )}
        </section>

        {/* Right KPI Stack */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line lg:col-span-5">
          <div className="bg-surface-panel p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Safe Reach (85%)</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-ink">
              {reachData ? `${Math.round(reachData.safeRangeKm)} km` : '—'}
            </div>
            <div className="mt-1 text-xs text-ink-muted">Includes 15% buffer</div>
          </div>
          <div className="bg-surface-panel p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Reachable Stops</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-signal">
              {recommended.length + reachable.length}
            </div>
            <div className="mt-1 text-xs text-ink-muted">{recommended.length} verified available</div>
          </div>
          <div className="bg-surface-panel p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Logged Fuel Spend</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-ink">
              {formatINR(expData?.summary.totalSpentInr || 0)}
            </div>
            <div className="mt-1 text-xs text-ink-muted">{expData?.summary.recordCount || 0} recorded fills</div>
          </div>
          <div className="bg-surface-panel p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Registered Garage</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-ink">
              {vehicles.length}
            </div>
            <div className="mt-1 text-xs text-ink-muted">Multi-fuel monitoring</div>
          </div>
        </div>
      </div>

      {/* Reachable Station Table + Expense Chart & Insights */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="fm-panel overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">Recommended Compatible Stations</h2>
              <div className="text-xs text-ink-muted">
                Filtered by active vehicle fuel type ({active?.fuelType.toUpperCase() || '—'}) &amp; road distance
              </div>
            </div>
            <Link to="/map" className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline dark:text-signal">
              Open map <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="fm-th">Station</th>
                  <th className="fm-th">Road Dist</th>
                  <th className="fm-th">Status</th>
                  <th className="fm-th text-right">Price</th>
                  <th className="fm-th">Trust</th>
                </tr>
              </thead>
              <tbody>
                {[...recommended, ...reachable].slice(0, 6).map((s) => {
                  const p = active ? s.prices[active.fuelType] : undefined;
                  return (
                    <tr key={s.id} className="hover:bg-surface-subtle/50">
                      <td className="fm-td">
                        <Link to={`/map?station=${s.id}`} className="font-medium text-ink hover:underline">
                          {s.name}
                        </Link>
                        <div className="text-[11px] text-ink-faint">{s.city}, {s.state}</div>
                      </td>
                      <td className="fm-td font-mono text-xs tabular-nums">
                        {s.roadDistanceKm ? `${s.roadDistanceKm} km` : '—'}
                      </td>
                      <td className="fm-td">
                        <AvailabilityDot status={s.availabilityStatus} />
                      </td>
                      <td className="fm-td text-right font-mono text-xs tabular-nums">
                        {p ? `₹${p.priceInr}/${p.unit}` : '—'}
                      </td>
                      <td className="fm-td">
                        <VerificationLabel status={s.verificationStatus} />
                      </td>
                    </tr>
                  );
                })}
                {recommended.length + reachable.length === 0 && (
                  <tr>
                    <td colSpan={5} className="fm-td py-6 text-center text-xs text-ink-faint">
                      No compatible stations within current estimated range. Open the Fuel Finder map to broaden distance.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-4 lg:col-span-5">
          <section className="fm-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">Monthly Fuel Spend (INR)</h2>
              <Link to="/expenses" className="text-xs text-navy-700 hover:underline dark:text-signal">Details</Link>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expData?.monthly || []}>
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#6f8096' }} axisLine={false} tickLine={false} width={48} />
                  <Tooltip formatter={(val: number) => [formatINR(val), 'Spend']} />
                  <Bar dataKey="totalInr" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="fm-panel p-4">
            <h2 className="mb-2.5 text-sm font-semibold text-ink">Automated Insights</h2>
            <div className="space-y-2.5">
              {(insightsData?.insights || []).map((ins) => (
                <div key={ins.title} className="border-l-2 border-signal pl-3">
                  <div className="text-xs font-semibold text-ink">{ins.title}</div>
                  <div className="mt-0.5 text-xs text-ink-muted">{ins.detail}</div>
                </div>
              ))}
              {(!insightsData || insightsData.insights.length === 0) && (
                <div className="text-xs text-ink-faint">Log refueling transactions to generate consumption trends.</div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
