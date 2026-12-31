import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save } from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../../api/client';
import type { FuelStation } from '../../types/models';
import { AvailabilityDot, FuelTag, VerificationLabel } from '../../components/StatusTags';

export function OperatorPortalPage() {
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [avail, setAvail] = useState<'available' | 'limited' | 'unavailable' | 'unknown'>('available');
  const [hours, setHours] = useState('24 Hours');
  const [priceVal, setPriceVal] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const [newSt, setNewSt] = useState({
    name: '',
    brand: 'IndianOil',
    address: '',
    city: 'Mumbai',
    district: 'Mumbai Suburban',
    state: 'Maharashtra',
    latitude: 19.076,
    longitude: 72.8777,
    categories: ['petrol', 'diesel'],
    contactPhone: '',
  });

  const { data } = useQuery({
    queryKey: ['operator-stations'],
    queryFn: () =>
      apiFetch<{
        operator: { business_name: string; brand: string; license_ref: string; is_verified: number };
        stations: FuelStation[];
        reviews: { id: string; rating: number; comment: string; created_at: string }[];
        analytics: { totalStations: number; availableStations: number; avgRating: number; estimatedViews30d: number; isViewsDemo: boolean };
      }>('/api/operator/stations'),
  });

  const saveUpdate = async (s: FuelStation) => {
    const primary = s.categories[0] || 'petrol';
    await apiFetch(`/api/operator/stations/${s.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        availabilityStatus: avail,
        operatingHours: hours,
        priceUpdates: priceVal ? [{ fuelType: primary, priceInr: Number(priceVal) }] : undefined,
      }),
    });
    setEditing(null);
    setPriceVal('');
    setMsg('Station update saved as operator_reported.');
    qc.invalidateQueries({ queryKey: ['operator-stations'] });
  };

  const registerStation = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/operator/stations', {
      method: 'POST',
      body: JSON.stringify({ ...newSt, latitude: Number(newSt.latitude), longitude: Number(newSt.longitude) }),
    });
    setShowAdd(false);
    setMsg('Station submitted for administrator verification.');
    qc.invalidateQueries({ queryKey: ['operator-stations'] });
  };

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Fuel Station Operator Portal</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {data?.operator?.business_name || 'Operator Console'}
          </h1>
          <div className="text-xs text-ink-muted">
            Brand: {data?.operator?.brand} · License: <span className="font-mono">{data?.operator?.license_ref || 'Pending'}</span>
          </div>
        </div>
        <button onClick={() => setShowAdd((s) => !s)} className="fm-btn-primary">
          <Plus className="h-4 w-4" /> Register station
        </button>
      </div>

      {msg && <div className="rounded border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">{msg}</div>}

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Managed Stations</div>
          <div className="mt-1 font-mono text-2xl font-semibold">{data?.analytics.totalStations ?? 0}</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Reporting Available</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-signal">{data?.analytics.availableStations ?? 0}</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Avg Rating</div>
          <div className="mt-1 font-mono text-2xl font-semibold">{data?.analytics.avgRating ?? 0}★</div>
        </div>
        <div className="bg-surface-panel p-4">
          <div className="font-mono text-[10px] uppercase text-ink-faint">Views (30d Est.)</div>
          <div className="mt-1 font-mono text-2xl font-semibold">{data?.analytics.estimatedViews30d ?? 0}</div>
          <div className="text-[10px] text-ink-faint">Demo estimate</div>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={registerStation} className="fm-panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <input className="fm-input" required placeholder="Station name" value={newSt.name} onChange={(e) => setNewSt({ ...newSt, name: e.target.value })} />
          <input className="fm-input" required placeholder="Brand" value={newSt.brand} onChange={(e) => setNewSt({ ...newSt, brand: e.target.value })} />
          <input className="fm-input sm:col-span-2" required placeholder="Street address" value={newSt.address} onChange={(e) => setNewSt({ ...newSt, address: e.target.value })} />
          <input className="fm-input" required placeholder="City" value={newSt.city} onChange={(e) => setNewSt({ ...newSt, city: e.target.value })} />
          <input className="fm-input" required placeholder="State" value={newSt.state} onChange={(e) => setNewSt({ ...newSt, state: e.target.value })} />
          <input type="number" step="0.0001" className="fm-input" required placeholder="Latitude" value={newSt.latitude} onChange={(e) => setNewSt({ ...newSt, latitude: Number(e.target.value) })} />
          <input type="number" step="0.0001" className="fm-input" required placeholder="Longitude" value={newSt.longitude} onChange={(e) => setNewSt({ ...newSt, longitude: Number(e.target.value) })} />
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="fm-btn-outline">Cancel</button>
            <button type="submit" className="fm-btn-primary">Submit for verification</button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {(data?.stations || []).map((s) => (
          <div key={s.id} className="fm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  {s.categories.map((c) => <FuelTag key={c} type={c} />)}
                  <VerificationLabel status={s.verificationStatus} />
                </div>
                <div className="text-base font-semibold text-ink">{s.name}</div>
                <div className="text-xs text-ink-muted">{s.address}, {s.city}, {s.state} · Updated {formatRelativeTime(s.lastAvailabilityUpdate)}</div>
              </div>
              <div className="flex items-center gap-3">
                <AvailabilityDot status={s.availabilityStatus} />
                <button
                  onClick={() => {
                    setEditing(editing === s.id ? null : s.id);
                    setAvail(s.availabilityStatus);
                    setHours(s.operatingHours);
                  }}
                  className="fm-btn-outline py-1 px-2.5 text-xs"
                >
                  Update status
                </button>
              </div>
            </div>

            {editing === s.id && (
              <div className="grid gap-2.5 rounded border border-line bg-surface-subtle p-3 sm:grid-cols-4">
                <div>
                  <label className="fm-label">Availability</label>
                  <select className="fm-input py-1.5 text-xs" value={avail} onChange={(e) => setAvail(e.target.value as typeof avail)}>
                    <option value="available">Available</option>
                    <option value="limited">Limited</option>
                    <option value="unavailable">Unavailable</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label className="fm-label">Operating hours</label>
                  <input className="fm-input py-1.5 text-xs" value={hours} onChange={(e) => setHours(e.target.value)} />
                </div>
                <div>
                  <label className="fm-label">New {s.categories[0]?.toUpperCase()} price (₹)</label>
                  <input type="number" step="0.01" className="fm-input py-1.5 text-xs" placeholder="Optional" value={priceVal} onChange={(e) => setPriceVal(e.target.value)} />
                </div>
                <div className="flex items-end">
                  <button onClick={() => saveUpdate(s)} className="fm-btn-signal w-full py-1.5 text-xs">
                    <Save className="h-3.5 w-3.5" /> Save update
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
