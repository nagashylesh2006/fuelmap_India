import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Gauge, Check } from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { Vehicle } from '../../types/models';
import { FuelGauge } from '../../components/FuelGauge';
import { FuelTag } from '../../components/StatusTags';

export function VehiclesPage() {
  const { activeVehicleId, setActiveVehicleId } = useAuth();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
  });
  const vehicles = data?.vehicles || [];

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    manufacturer: '',
    model: '',
    registrationNumber: '',
    vehicleCategory: 'suv',
    fuelType: 'ev',
    tankOrBatteryCapacity: 40,
    avgEfficiency: 7.5,
    manufacturingYear: 2025,
    currentLevelPct: 65,
    preferredEvConnector: 'CCS2',
  });
  const [readingTarget, setReadingTarget] = useState<string | null>(null);
  const [readingVal, setReadingVal] = useState(50);
  const [readingSource, setReadingSource] = useState<'manual' | 'estimated' | 'telemetry' | 'obd2' | 'manufacturer_api'>('manual');
  const [msg, setMsg] = useState<string | null>(null);

  const addVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        tankOrBatteryCapacity: Number(form.tankOrBatteryCapacity),
        avgEfficiency: Number(form.avgEfficiency),
        manufacturingYear: Number(form.manufacturingYear),
        currentLevelPct: Number(form.currentLevelPct),
        preferredEvConnector: form.fuelType === 'ev' ? form.preferredEvConnector : null,
      }),
    });
    setShowAdd(false);
    setForm({ ...form, manufacturer: '', model: '', registrationNumber: '' });
    setMsg('Vehicle added to your garage.');
    qc.invalidateQueries({ queryKey: ['vehicles'] });
  };

  const submitReading = async (vid: string) => {
    await apiFetch(`/api/vehicles/${vid}/readings`, {
      method: 'POST',
      body: JSON.stringify({ levelPct: readingVal, source: readingSource }),
    });
    setReadingTarget(null);
    setMsg('Fuel/battery reading logged.');
    qc.invalidateQueries({ queryKey: ['vehicles'] });
    qc.invalidateQueries({ queryKey: ['reachability'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const deleteVehicle = async (vid: string) => {
    await apiFetch(`/api/vehicles/${vid}`, { method: 'DELETE' });
    qc.invalidateQueries({ queryKey: ['vehicles'] });
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Garage &amp; Telemetry Readiness</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Registered Vehicles</h1>
        </div>
        <button type="button" onClick={() => setShowAdd((s) => !s)} className="fm-btn-primary">
          <Plus className="h-4 w-4" /> Register vehicle
        </button>
      </div>

      {msg && <div className="rounded-md border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">{msg}</div>}

      {showAdd && (
        <form onSubmit={addVehicle} className="fm-panel p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="fm-label">Manufacturer</label>
            <input className="fm-input" required value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} placeholder="Tata Motors" />
          </div>
          <div>
            <label className="fm-label">Model</label>
            <input className="fm-input" required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Curvv.ev 55" />
          </div>
          <div>
            <label className="fm-label">Registration (optional)</label>
            <input className="fm-input" value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} placeholder="KA-01-XX-1234" />
          </div>
          <div>
            <label className="fm-label">Fuel / Energy Type</label>
            <select className="fm-input" value={form.fuelType} onChange={(e) => setForm({ ...form, fuelType: e.target.value })}>
              <option value="petrol">Petrol</option>
              <option value="diesel">Diesel</option>
              <option value="ev">Electric (EV)</option>
              <option value="cng">CNG</option>
              <option value="hydrogen">Hydrogen FCEV</option>
            </select>
          </div>
          <div>
            <label className="fm-label">Capacity ({form.fuelType === 'ev' ? 'kWh' : form.fuelType === 'cng' || form.fuelType === 'hydrogen' ? 'kg' : 'L'})</label>
            <input type="number" step="0.1" className="fm-input" required value={form.tankOrBatteryCapacity} onChange={(e) => setForm({ ...form, tankOrBatteryCapacity: Number(e.target.value) })} />
          </div>
          <div>
            <label className="fm-label">Avg Efficiency (km/unit)</label>
            <input type="number" step="0.1" className="fm-input" required value={form.avgEfficiency} onChange={(e) => setForm({ ...form, avgEfficiency: Number(e.target.value) })} />
          </div>
          <div>
            <label className="fm-label">Current Level (%)</label>
            <input type="number" min={0} max={100} className="fm-input" required value={form.currentLevelPct} onChange={(e) => setForm({ ...form, currentLevelPct: Number(e.target.value) })} />
          </div>
          {form.fuelType === 'ev' ? (
            <div>
              <label className="fm-label">EV Connector</label>
              <select className="fm-input" value={form.preferredEvConnector} onChange={(e) => setForm({ ...form, preferredEvConnector: e.target.value })}>
                <option value="CCS2">CCS2</option>
                <option value="Type2">Type2</option>
                <option value="CHAdeMO">CHAdeMO</option>
                <option value="BharatDC001">BharatDC001</option>
              </select>
            </div>
          ) : (
            <div>
              <label className="fm-label">Year</label>
              <input type="number" className="fm-input" value={form.manufacturingYear} onChange={(e) => setForm({ ...form, manufacturingYear: Number(e.target.value) })} />
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAdd(false)} className="fm-btn-outline">Cancel</button>
            <button type="submit" className="fm-btn-primary">Save Vehicle</button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {vehicles.map((v) => {
          const isActive = v.id === (activeVehicleId || vehicles[0]?.id);
          return (
            <div key={v.id} className={`fm-panel p-5 space-y-4 ${isActive ? 'border-navy-900 dark:border-signal' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <FuelTag type={v.fuelType} />
                    <span className="font-mono text-[11px] text-ink-faint">{v.registrationNumber || 'No reg #'}</span>
                    {v.isDemo && <span className="font-mono text-[10px] uppercase text-ink-faint">Demo</span>}
                  </div>
                  <h2 className="mt-1.5 text-lg font-semibold text-ink">{v.manufacturer} {v.model}</h2>
                  <div className="text-xs text-ink-muted">
                    {v.tankOrBatteryCapacity} {v.capacityUnit} · {v.avgEfficiency} km/{v.capacityUnit} · {v.odometerKm.toLocaleString('en-IN')} km odo · {formatRelativeTime(v.lastReadingAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {!isActive ? (
                    <button onClick={() => setActiveVehicleId(v.id)} className="fm-btn-outline py-1 px-2 text-xs">Set active</button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-sm bg-navy-900 px-2 py-1 text-[11px] font-medium text-white dark:bg-signal">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                  <button onClick={() => deleteVehicle(v.id)} className="rounded p-1.5 text-ink-faint hover:bg-red-50 hover:text-red-700" title="Remove vehicle">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <FuelGauge
                levelPct={v.currentLevelPct}
                unitLabel={`${v.tankOrBatteryCapacity} ${v.capacityUnit}`}
                estimatedRangeKm={v.estimatedRangeKm}
                source={v.lastReadingSource}
              />

              {readingTarget === v.id ? (
                <div className="rounded-md border border-line bg-surface-subtle p-3 space-y-2.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium">Update fuel / battery level</span>
                    <span className="font-mono font-semibold">{readingVal}%</span>
                  </div>
                  <input type="range" min={0} max={100} value={readingVal} onChange={(e) => setReadingVal(Number(e.target.value))} className="w-full accent-[#00A86B]" />
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={readingSource} onChange={(e) => setReadingSource(e.target.value as typeof readingSource)} className="rounded border border-line bg-surface-panel px-2 py-1 text-xs">
                      <option value="manual">Manual entry</option>
                      <option value="estimated">Estimated</option>
                      <option value="obd2">OBD-II sensor (adapter-ready)</option>
                      <option value="telemetry">Vehicle telemetry (simulated)</option>
                      <option value="manufacturer_api">OEM API (adapter-ready)</option>
                    </select>
                    <button onClick={() => submitReading(v.id)} className="fm-btn-signal py-1 px-3 text-xs">Save reading</button>
                    <button onClick={() => setReadingTarget(null)} className="fm-btn-outline py-1 px-2 text-xs">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between border-t border-line pt-3 text-xs">
                  <span className="text-ink-faint">Alert thresholds: Low {v.alertThresholdLow}% · Critical {v.alertThresholdCritical}%</span>
                  <button
                    onClick={() => {
                      setReadingTarget(v.id);
                      setReadingVal(Math.round(v.currentLevelPct));
                    }}
                    className="inline-flex items-center gap-1 font-medium text-navy-900 hover:underline dark:text-signal"
                  >
                    <Gauge className="h-3.5 w-3.5" /> Update reading
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
