import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Phone, Navigation, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { FuelStation } from '../../types/models';
import { AvailabilityDot } from '../../components/StatusTags';

export function EmergencyPage() {
  const { user, activeVehicleId } = useAuth();
  const qc = useQueryClient();
  const [shareLocation, setShareLocation] = useState(true);
  const [notes, setNotes] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const lat = user?.defaultLat ?? 12.9716;
  const lng = user?.defaultLng ?? 77.5946;

  const { data } = useQuery({
    queryKey: ['emergency-status', activeVehicleId, lat, lng],
    queryFn: () =>
      apiFetch<{
        activeVehicle: { id: string; label: string; fuelType: string; levelPct: number } | null;
        triggers: string[];
        reachability: { estimatedRangeKm: number; safeRangeKm: number; recommended: FuelStation[]; reachable: FuelStation[] } | null;
        requests: { id: string; fuel_type: string; level_pct: number; status: string; created_at: string; recommended_station_name: string | null }[];
        emergencyContacts: { label: string; number: string; type: string }[];
        honestyNotice: string;
      }>(`/api/emergency/status?lat=${lat}&lng=${lng}${activeVehicleId ? `&vehicleId=${activeVehicleId}` : ''}`),
  });

  const submitEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.activeVehicle) return;
    const res = await apiFetch<{ id: string; notice: string }>('/api/emergency/requests', {
      method: 'POST',
      body: JSON.stringify({
        vehicleId: data.activeVehicle.id,
        fuelType: data.activeVehicle.fuelType,
        levelPct: data.activeVehicle.levelPct,
        estimatedRangeKm: data.reachability?.estimatedRangeKm ?? 0,
        latitude: shareLocation ? lat : null,
        longitude: shareLocation ? lng : null,
        locationShared: shareLocation,
        recommendedStationId: data.reachability?.recommended?.[0]?.id || null,
        notes,
      }),
    });
    setNotes('');
    setSubmittedMsg(`Logged request ${res.id.slice(0, 8)}. ${res.notice}`);
    qc.invalidateQueries({ queryKey: ['emergency-status'] });
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 p-4 md:p-6">
      <div className="border-b border-line pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-red-700 dark:text-red-400">Low-Range &amp; Roadside Safety</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Emergency Fuel &amp; Battery Assistance</h1>
      </div>

      {/* Honesty Notice */}
      <div className="flex items-start gap-2.5 rounded-md border border-red-600/35 bg-red-600/10 p-3.5 text-xs text-red-900 dark:text-red-200">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{data?.honestyNotice}</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Status + Create Request */}
        <div className="space-y-4 lg:col-span-6">
          <div className="fm-panel p-5 space-y-3">
            <h2 className="text-sm font-semibold text-ink">Active Safety Evaluation</h2>
            {data?.activeVehicle ? (
              <div className="rounded border border-line bg-surface-subtle p-3 text-xs space-y-1">
                <div className="text-sm font-semibold text-ink">{data.activeVehicle.label}</div>
                <div className="font-mono text-ink-muted">
                  Level: {data.activeVehicle.levelPct}% · Est. range: ~{data.reachability?.estimatedRangeKm ?? 0} km · Safe buffer: ~{data.reachability?.safeRangeKm ?? 0} km
                </div>
              </div>
            ) : null}

            {(data?.triggers || []).length > 0 ? (
              <div className="space-y-1.5">
                {data!.triggers.map((t) => (
                  <div key={t} className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {t}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" /> No critical threshold triggers detected.
              </div>
            )}

            <form onSubmit={submitEmergency} className="space-y-3 border-t border-line pt-3">
              <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                <input type="checkbox" checked={shareLocation} onChange={(e) => setShareLocation(e.target.checked)} />
                Share my active coordinates ({lat.toFixed(4)}, {lng.toFixed(4)}) with this request
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Landmark, highway KM marker, or assistance needed..."
                className="fm-input"
              />
              <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-800">
                <AlertTriangle className="h-4 w-4" /> Log Emergency Assistance Request
              </button>
              {submittedMsg && (
                <div className="rounded border border-emerald-600/30 bg-emerald-600/10 p-2 text-xs text-emerald-800 dark:text-emerald-300">
                  {submittedMsg}
                </div>
              )}
            </form>
          </div>

          {/* Official Helplines */}
          <div className="fm-panel p-4 space-y-2">
            <h2 className="text-sm font-semibold text-ink">India Emergency Helplines</h2>
            <div className="divide-y divide-line">
              {(data?.emergencyContacts || []).map((c) => (
                <div key={c.number} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <div className="font-medium text-ink">{c.label}</div>
                    <div className="font-mono text-[10px] uppercase text-ink-faint">{c.type.replace('_', ' ')}</div>
                  </div>
                  <a href={`tel:${c.number}`} className="inline-flex items-center gap-1.5 rounded border border-line px-2.5 py-1 font-mono font-semibold text-ink hover:bg-surface-subtle">
                    <Phone className="h-3 w-3" /> {c.number}
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Reachable Options & History */}
        <div className="space-y-4 lg:col-span-6">
          <div className="fm-panel overflow-hidden">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">
              Nearest Reachable Compatible Stations
            </div>
            <div className="divide-y divide-line">
              {[...(data?.reachability?.recommended || []), ...(data?.reachability?.reachable || [])].slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <div className="font-semibold text-ink">{s.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-ink-muted">
                      <span className="font-mono">{s.roadDistanceKm} km road</span>
                      <AvailabilityDot status={s.availabilityStatus} />
                    </div>
                  </div>
                  <a
                    href={`https://www.openstreetmap.org/directions?to=${s.latitude}%2C${s.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="fm-btn-outline py-1 px-2 text-xs shrink-0"
                  >
                    <Navigation className="h-3 w-3" /> Go
                  </a>
                </div>
              ))}
            </div>
          </div>

          <div className="fm-panel overflow-hidden">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">
              Assistance Request History
            </div>
            <div className="divide-y divide-line text-xs">
              {(data?.requests || []).length === 0 ? (
                <div className="p-4 text-ink-faint">No emergency requests logged.</div>
              ) : (
                data!.requests.map((r) => (
                  <div key={r.id} className="flex items-center justify-between p-3">
                    <div>
                      <div className="font-mono font-semibold text-ink">#{r.id.slice(0, 8)} · {r.fuel_type.toUpperCase()} ({r.level_pct}%)</div>
                      <div className="text-ink-muted">{r.recommended_station_name || 'No station assigned'} · {r.created_at.slice(0, 16)}</div>
                    </div>
                    <span className="rounded-sm border border-line bg-surface-subtle px-2 py-0.5 font-mono text-[10px] uppercase">{r.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
