import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Route, Navigation, AlertCircle, Bookmark } from 'lucide-react';
import { apiFetch, formatINR } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { FuelStation, Vehicle } from '../../types/models';
import { IndiaMap } from '../../components/IndiaMap';
import { AvailabilityDot, FuelTag } from '../../components/StatusTags';

interface PlanResponse {
  origin: { lat: number; lng: number; name: string };
  destination: { lat: number; lng: number; name: string };
  vehicle: { id: string; label: string; fuelType: string };
  route: { distanceKm: number; durationMin: number; geometry: [number, number][]; source: string };
  currentRangeKm: number;
  fullRangeKm: number;
  needsStop: boolean;
  totalEstimatedCostInr: number;
  unitsNeededForTrip: number;
  suggestedStops: {
    station: FuelStation;
    distanceAlongRouteKm: number;
    detourKm: number;
    estimatedCostInr: number | null;
    estimatedChargeTimeMin?: number;
    reason: string;
  }[];
  corridorStations: { station: FuelStation; corridorOffsetKm: number; distanceAlongRouteKm: number }[];
  disclaimer: string;
}

export function RoutePlannerPage() {
  const { activeVehicleId } = useAuth();
  const [origin, setOrigin] = useState('Bengaluru');
  const [destination, setDestination] = useState('Mysuru');
  const [vehicleId, setVehicleId] = useState(activeVehicleId || '');
  const [levelPct, setLevelPct] = useState(35);
  const [saveRoute, setSaveRoute] = useState(false);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: vData } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
  });
  const { data: citiesData } = useQuery({
    queryKey: ['cities'],
    queryFn: () => apiFetch<{ cities: { name: string; state: string }[] }>('/api/stations/cities'),
  });
  const { data: savedData, refetch: refetchSaved } = useQuery({
    queryKey: ['saved-routes'],
    queryFn: () => apiFetch<{ routes: { id: string; origin_name: string; dest_name: string; distance_km: number; estimated_cost_inr: number }[] }>('/api/stations/saved-routes/list'),
  });

  const vehicles = vData?.vehicles || [];
  const cities = citiesData?.cities || [];

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<PlanResponse>('/api/stations/plan-route', {
        method: 'POST',
        body: JSON.stringify({
          origin,
          destination,
          vehicleId: vehicleId || vehicles[0]?.id,
          levelPct,
          saveRoute,
        }),
      });
      setPlan(res);
      if (saveRoute) refetchSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to plan route');
    } finally {
      setBusy(false);
    }
  };

  const corridorStationsList = plan ? plan.corridorStations.map((c) => c.station) : [];
  const stopStations = plan ? plan.suggestedStops.map((s) => s.station) : [];

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 p-4 md:p-6">
      <div className="border-b border-line pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Route-Based Refueling Planner</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Corridor Stops &amp; Trip Cost Estimator</h1>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <form onSubmit={handlePlan} className="fm-panel p-4 space-y-4 lg:col-span-4 h-fit">
          <div>
            <label className="fm-label">Origin city / PIN</label>
            <input list="india-cities" className="fm-input" value={origin} onChange={(e) => setOrigin(e.target.value)} required />
          </div>
          <div>
            <label className="fm-label">Destination city / PIN</label>
            <input list="india-cities" className="fm-input" value={destination} onChange={(e) => setDestination(e.target.value)} required />
          </div>
          <datalist id="india-cities">
            {cities.map((c) => <option key={c.name} value={c.name}>{c.state}</option>)}
          </datalist>

          <div>
            <label className="fm-label">Vehicle</label>
            <select className="fm-input" value={vehicleId || vehicles[0]?.id || ''} onChange={(e) => setVehicleId(e.target.value)}>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.manufacturer} {v.model} ({v.fuelType.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex justify-between">
              <label className="fm-label">Starting fuel / battery</label>
              <span className="font-mono text-xs font-semibold tabular-nums">{levelPct}%</span>
            </div>
            <input type="range" min={5} max={100} value={levelPct} onChange={(e) => setLevelPct(Number(e.target.value))} className="w-full accent-[#00A86B]" />
          </div>

          <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
            <input type="checkbox" checked={saveRoute} onChange={(e) => setSaveRoute(e.target.checked)} />
            Save route to my history
          </label>

          {error && <div className="rounded border border-red-600/30 bg-red-600/10 p-2 text-xs text-red-700 dark:text-red-300">{error}</div>}

          <button type="submit" disabled={busy} className="fm-btn-primary w-full py-2.5">
            <Route className="h-4 w-4" /> {busy ? 'Calculating route...' : 'Generate refueling plan'}
          </button>

          {/* Saved Routes */}
          {(savedData?.routes || []).length > 0 && (
            <div className="border-t border-line pt-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Bookmark className="h-3.5 w-3.5" /> Saved Routes
              </div>
              <div className="space-y-1.5">
                {savedData!.routes.slice(0, 4).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setOrigin(r.origin_name);
                      setDestination(r.dest_name);
                    }}
                    className="flex w-full items-center justify-between rounded border border-line bg-surface-subtle/60 px-2.5 py-1.5 text-xs hover:border-navy-700"
                  >
                    <span>{r.origin_name} → {r.dest_name}</span>
                    <span className="font-mono text-ink-faint">{r.distance_km} km</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>

        <div className="space-y-4 lg:col-span-8">
          <IndiaMap
            stations={corridorStationsList}
            routeGeometry={plan?.route.geometry || null}
            routeStops={stopStations}
            heightClass="h-[400px]"
          />

          {plan && (
            <>
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
                <div className="bg-surface-panel p-3.5">
                  <div className="font-mono text-[10px] uppercase text-ink-faint">Road Distance</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{plan.route.distanceKm} km</div>
                  <div className="text-[11px] text-ink-faint">{plan.route.source === 'osrm_live' ? 'OSRM Live' : 'Est. Road Factor'}</div>
                </div>
                <div className="bg-surface-panel p-3.5">
                  <div className="font-mono text-[10px] uppercase text-ink-faint">Est. Travel Time</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{Math.floor(plan.route.durationMin / 60)}h {plan.route.durationMin % 60}m</div>
                  <div className="text-[11px] text-ink-faint">Normal flow</div>
                </div>
                <div className="bg-surface-panel p-3.5">
                  <div className="font-mono text-[10px] uppercase text-ink-faint">Est. Fuel Cost</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-signal">{formatINR(plan.totalEstimatedCostInr)}</div>
                  <div className="text-[11px] text-ink-faint">~{plan.unitsNeededForTrip} units</div>
                </div>
                <div className="bg-surface-panel p-3.5">
                  <div className="font-mono text-[10px] uppercase text-ink-faint">Stops Needed</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{plan.needsStop ? plan.suggestedStops.length || 'Check corridor' : '0'}</div>
                  <div className="text-[11px] text-ink-faint">Current range ~{plan.currentRangeKm} km</div>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-md border border-line bg-surface-subtle p-3 text-xs text-ink-muted">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <span>{plan.disclaimer}</span>
              </div>

              {plan.suggestedStops.length > 0 && (
                <div className="fm-panel overflow-hidden">
                  <div className="border-b border-line px-4 py-2.5 text-sm font-semibold text-ink">
                    Suggested Refueling / Charging Stops
                  </div>
                  <div className="divide-y divide-line">
                    {plan.suggestedStops.map((st, idx) => (
                      <div key={st.station.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-navy-900 dark:text-signal">STOP {idx + 1}</span>
                            <span className="text-sm font-semibold text-ink">{st.station.name}</span>
                            <FuelTag type={plan.vehicle.fuelType} />
                          </div>
                          <div className="mt-1 text-ink-muted">
                            {st.station.city} · KM {st.distanceAlongRouteKm} along route · Detour ~{st.detourKm} km
                            {st.estimatedChargeTimeMin ? ` · Est. charge ~${st.estimatedChargeTimeMin} min` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <AvailabilityDot status={st.station.availabilityStatus} />
                          <span className="font-mono font-semibold tabular-nums">{formatINR(st.estimatedCostInr)}</span>
                          <a
                            href={`https://www.openstreetmap.org/directions?to=${st.station.latitude}%2C${st.station.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="fm-btn-outline py-1 px-2 text-xs"
                          >
                            <Navigation className="h-3 w-3" /> Go
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
