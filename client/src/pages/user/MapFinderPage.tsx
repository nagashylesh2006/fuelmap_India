import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Map as MapIcon,
  List,
  Heart,
  Navigation,
  LocateFixed,
  Star,
  Clock,
  Phone,
  X,
  Zap,
  Flag,
} from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { FuelStation, Vehicle } from '../../types/models';
import { IndiaMap } from '../../components/IndiaMap';
import { AvailabilityDot, FUEL_META, FuelTag, VerificationLabel } from '../../components/StatusTags';

const ALL_CATS = ['petrol', 'diesel', 'ev', 'cng', 'hydrogen'] as const;

export function MapFinderPage() {
  const { user, activeVehicleId } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();

  const [view, setView] = useState<'map' | 'list'>('map');
  const [q, setQ] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [availFilter, setAvailFilter] = useState('');
  const [radiusKm, setRadiusKm] = useState<string>('');
  const [open24, setOpen24] = useState(false);
  const [connector, setConnector] = useState('');
  const [userCoords, setUserCoords] = useState<[number, number] | null>(
    user?.defaultLat && user?.defaultLng ? [user.defaultLat, user.defaultLng] : [12.9716, 77.5946]
  );
  const [showRangeRing, setShowRangeRing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(params.get('station'));

  const [reviewText, setReviewText] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reportStatus, setReportStatus] = useState('limited');
  const [reportNote, setReportNote] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const { data: vData } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
  });
  const activeVehicle = vData?.vehicles.find((v) => v.id === activeVehicleId) || vData?.vehicles[0];

  const queryStr = useMemo(() => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    if (cats.length > 0) sp.set('categories', cats.join(','));
    if (availFilter) sp.set('availability', availFilter);
    if (open24) sp.set('open24x7', 'true');
    if (connector) sp.set('connectorType', connector);
    if (userCoords) {
      sp.set('lat', String(userCoords[0]));
      sp.set('lng', String(userCoords[1]));
    }
    if (radiusKm && userCoords) sp.set('radiusKm', radiusKm);
    return sp.toString();
  }, [q, cats, availFilter, open24, connector, userCoords, radiusKm]);

  const { data, isLoading } = useQuery({
    queryKey: ['stations', queryStr],
    queryFn: () => apiFetch<{ count: number; stations: FuelStation[] }>(`/api/stations?${queryStr}`),
  });

  const stations = data?.stations || [];
  const selected = stations.find((s) => s.id === selectedId) || null;

  const { data: detailData, refetch: refetchDetail } = useQuery({
    queryKey: ['station-detail', selectedId],
    queryFn: () => apiFetch<{ station: FuelStation; reviews: { id: string; rating: number; comment: string; author_name: string; created_at: string }[] }>(`/api/stations/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const toggleCat = (c: string) => {
    setCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const detectLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserCoords([pos.coords.latitude, pos.coords.longitude]),
      () => undefined
    );
  };

  const toggleFav = async (sid: string) => {
    await apiFetch(`/api/stations/${sid}/favorite`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['stations'] });
    refetchDetail();
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !reviewText.trim()) return;
    await apiFetch(`/api/stations/${selectedId}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ rating: reviewRating, comment: reviewText }),
    });
    setReviewText('');
    setFeedbackMsg('Review added.');
    refetchDetail();
    qc.invalidateQueries({ queryKey: ['stations'] });
  };

  const submitStatusReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = await apiFetch<{ message: string }>(`/api/stations/${selected.id}/report-status`, {
      method: 'POST',
      body: JSON.stringify({
        fuelType: selected.categories[0] || 'petrol',
        status: reportStatus,
        note: reportNote,
      }),
    });
    setReportNote('');
    setFeedbackMsg(res.message);
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-5">
      {/* Header & Filter Toolbar */}
      <div className="fm-panel p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search city, state, district, highway (NH-48) or PIN code..."
              className="fm-input pl-9"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={detectLocation} className="fm-btn-outline text-xs py-2">
              <LocateFixed className="h-3.5 w-3.5" /> Locate
            </button>
            <button
              type="button"
              onClick={() => setShowRangeRing((r) => !r)}
              className={`rounded-md border px-2.5 py-2 text-xs font-medium ${
                showRangeRing ? 'border-signal bg-signal text-white' : 'border-line bg-surface-panel text-ink-muted hover:text-ink'
              }`}
            >
              Range ring {activeVehicle ? `(${Math.round(activeVehicle.estimatedRangeKm * 0.85)} km)` : ''}
            </button>
            <div className="inline-flex rounded-md border border-line overflow-hidden">
              <button
                type="button"
                onClick={() => setView('map')}
                className={`px-2.5 py-2 text-xs font-medium inline-flex items-center gap-1 ${view === 'map' ? 'bg-navy-900 text-white' : 'bg-surface-panel text-ink-muted'}`}
              >
                <MapIcon className="h-3.5 w-3.5" /> Map
              </button>
              <button
                type="button"
                onClick={() => setView('list')}
                className={`px-2.5 py-2 text-xs font-medium inline-flex items-center gap-1 ${view === 'list' ? 'bg-navy-900 text-white' : 'bg-surface-panel text-ink-muted'}`}
              >
                <List className="h-3.5 w-3.5" /> List
              </button>
            </div>
          </div>
        </div>

        {/* Independent Category + Advanced Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {ALL_CATS.map((c) => {
            const active = cats.includes(c);
            const meta = FUEL_META[c];
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleCat(c)}
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active ? 'border-navy-900 bg-navy-900 text-white dark:border-signal dark:bg-signal' : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: meta.hex }} />
                {meta.label}
              </button>
            );
          })}

          <select value={availFilter} onChange={(e) => setAvailFilter(e.target.value)} className="rounded-sm border border-line bg-surface-panel px-2 py-1 text-xs text-ink">
            <option value="">All statuses</option>
            <option value="available">Available</option>
            <option value="limited">Limited</option>
            <option value="unavailable">Unavailable</option>
            <option value="unknown">Unknown</option>
          </select>

          <select value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} className="rounded-sm border border-line bg-surface-panel px-2 py-1 text-xs text-ink">
            <option value="">All India</option>
            <option value="5">Within 5 km</option>
            <option value="10">Within 10 km</option>
            <option value="25">Within 25 km</option>
            <option value="50">Within 50 km</option>
            <option value="100">Within 100 km</option>
          </select>

          <select value={connector} onChange={(e) => setConnector(e.target.value)} className="rounded-sm border border-line bg-surface-panel px-2 py-1 text-xs text-ink">
            <option value="">Any EV Connector</option>
            <option value="CCS2">CCS2</option>
            <option value="Type2">Type2</option>
            <option value="CHAdeMO">CHAdeMO</option>
            <option value="BharatDC001">BharatDC001</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer ml-1">
            <input type="checkbox" checked={open24} onChange={(e) => setOpen24(e.target.checked)} className="rounded border-line" />
            24×7 only
          </label>

          <span className="ml-auto font-mono text-[11px] text-ink-faint">
            {isLoading ? 'Loading...' : `${stations.length} stations`}
          </span>
        </div>
      </div>

      {/* Main Map + Results Split */}
      {view === 'map' ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <IndiaMap
              stations={stations}
              selectedStationId={selectedId}
              onSelectStation={(s) => {
                setSelectedId(s.id);
                setParams({ station: s.id });
                setFeedbackMsg(null);
              }}
              userLocation={userCoords}
              rangeCircleKm={showRangeRing && activeVehicle ? activeVehicle.estimatedRangeKm * 0.85 : null}
              heightClass="h-[580px]"
            />
          </div>

          <div className="fm-panel flex h-[580px] flex-col overflow-hidden lg:col-span-4">
            {selected ? (
              <div className="flex flex-1 flex-col overflow-y-auto">
                <div className="sticky top-0 flex items-start justify-between gap-2 border-b border-line bg-surface-panel p-3.5 z-10">
                  <div>
                    <div className="flex flex-wrap gap-1 mb-1">
                      {selected.categories.map((c) => <FuelTag key={c} type={c} />)}
                    </div>
                    <h2 className="text-base font-semibold leading-snug text-ink">{selected.name}</h2>
                    <div className="text-xs text-ink-muted">{selected.brand} · {selected.highwayRef || selected.district}</div>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedId(null);
                      setParams({});
                    }}
                    className="rounded p-1 text-ink-faint hover:bg-surface-subtle hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-4 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <AvailabilityDot status={selected.availabilityStatus} />
                    <VerificationLabel status={selected.verificationStatus} />
                  </div>

                  <div className="text-ink-muted space-y-1">
                    <div>{selected.address}, {selected.city}, {selected.state} {selected.pinCode || ''}</div>
                    <div className="font-mono text-[11px] text-ink-faint">
                      {selected.latitude.toFixed(4)}, {selected.longitude.toFixed(4)}
                      {selected.roadDistanceKm ? ` · ~${selected.roadDistanceKm} km road` : ''}
                    </div>
                    <div className="flex items-center gap-3 pt-1">
                      <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {selected.operatingHours}</span>
                      {selected.contactPhone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {selected.contactPhone}</span>}
                    </div>
                    <div className="text-[11px] text-ink-faint">
                      Updated: {formatRelativeTime(selected.lastAvailabilityUpdate)} · Source: {selected.dataSourceName || 'Directory'}
                    </div>
                  </div>

                  {/* Prices */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.entries(selected.prices).map(([ft, p]) => (
                      <div key={ft} className="rounded border border-line bg-surface-subtle/60 p-2">
                        <div className="font-mono text-[10px] uppercase text-ink-faint">{ft}</div>
                        <div className="font-mono text-sm font-semibold text-ink tabular-nums">₹{p.priceInr}/{p.unit}</div>
                        <div className="text-[10px] text-ink-faint">{p.isVerified ? 'Verified' : 'Unverified'}</div>
                      </div>
                    ))}
                  </div>

                  {/* EV Chargers */}
                  {selected.evChargers.length > 0 && (
                    <div className="space-y-1.5 border-t border-line pt-3">
                      <div className="flex items-center gap-1 font-semibold text-ink">
                        <Zap className="h-3.5 w-3.5 text-signal" /> EV Chargers &amp; Connectors
                      </div>
                      {selected.evChargers.map((ch) => (
                        <div key={ch.id} className="rounded border border-line p-2 space-y-1">
                          <div className="flex justify-between font-medium">
                            <span>{ch.label} ({ch.currentType} · {ch.maxPowerKw} kW)</span>
                            <span className="font-mono">{ch.pricePerKwh ? `₹${ch.pricePerKwh}/kWh` : ''}</span>
                          </div>
                          {ch.connectors.map((cn) => (
                            <div key={cn.connectorType} className="flex justify-between text-[11px] text-ink-muted font-mono">
                              <span>{cn.connectorType}</span>
                              <span>{cn.availablePorts}/{cn.totalPorts} ports free</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Facilities */}
                  {selected.facilities.length > 0 && (
                    <div className="flex flex-wrap gap-1 border-t border-line pt-3">
                      {selected.facilities.map((f) => (
                        <span key={f} className="rounded-sm border border-line bg-surface-subtle px-1.5 py-0.5 text-[11px] text-ink-muted">{f}</span>
                      ))}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex gap-2">
                    <a
                      href={`https://www.openstreetmap.org/directions?to=${selected.latitude}%2C${selected.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="fm-btn-primary flex-1 text-xs py-2"
                    >
                      <Navigation className="h-3.5 w-3.5" /> Directions
                    </a>
                    <button type="button" onClick={() => toggleFav(selected.id)} className="fm-btn-outline text-xs py-2">
                      <Heart className={`h-3.5 w-3.5 ${selected.isFavorite ? 'fill-red-600 text-red-600' : ''}`} />
                      {selected.isFavorite ? 'Saved' : 'Save'}
                    </button>
                  </div>

                  {feedbackMsg && (
                    <div className="rounded border border-emerald-600/30 bg-emerald-600/10 p-2 text-emerald-800 dark:text-emerald-300">
                      {feedbackMsg}
                    </div>
                  )}

                  {/* Report status */}
                  <form onSubmit={submitStatusReport} className="space-y-2 border-t border-line pt-3">
                    <div className="flex items-center gap-1 font-semibold text-ink"><Flag className="h-3.5 w-3.5" /> Flag Availability</div>
                    <div className="flex gap-1.5">
                      <select value={reportStatus} onChange={(e) => setReportStatus(e.target.value)} className="fm-input py-1 text-xs">
                        <option value="available">Available</option>
                        <option value="limited">Limited / Queue</option>
                        <option value="unavailable">Out of service</option>
                      </select>
                      <button type="submit" className="fm-btn-outline text-xs py-1 px-2.5 shrink-0">Report</button>
                    </div>
                    <input value={reportNote} onChange={(e) => setReportNote(e.target.value)} placeholder="Optional note (e.g. charger bay busy)" className="fm-input py-1 text-xs" />
                  </form>

                  {/* Reviews */}
                  <div className="space-y-2 border-t border-line pt-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">Reviews ({selected.ratingCount})</span>
                      <span className="inline-flex items-center gap-1 font-mono"><Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" /> {selected.ratingAvg}</span>
                    </div>
                    <form onSubmit={submitReview} className="flex gap-1.5">
                      <select value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))} className="rounded border border-line bg-surface-panel px-1.5 text-xs">
                        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}★</option>)}
                      </select>
                      <input value={reviewText} onChange={(e) => setReviewText(e.target.value)} placeholder="Share a concise update..." className="fm-input py-1 text-xs" />
                      <button type="submit" className="fm-btn-outline text-xs py-1 px-2.5 shrink-0">Post</button>
                    </form>
                    <div className="space-y-1.5">
                      {(detailData?.reviews || []).map((r) => (
                        <div key={r.id} className="rounded border border-line bg-surface-subtle/50 p-2">
                          <div className="flex justify-between font-medium text-ink">
                            <span>{r.author_name || 'User'}</span>
                            <span className="font-mono text-amber-600">{r.rating}★</span>
                          </div>
                          <div className="mt-0.5 text-ink-muted">{r.comment}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="border-b border-line px-3.5 py-2.5 text-xs font-semibold text-ink">
                  Station Directory ({stations.length})
                </div>
                <div className="flex-1 divide-y divide-line overflow-y-auto">
                  {stations.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(s.id);
                        setParams({ station: s.id });
                      }}
                      className="w-full p-3 text-left transition-colors hover:bg-surface-subtle"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-ink">{s.name}</div>
                          <div className="text-[11px] text-ink-muted">{s.city}, {s.state} · {s.brand}</div>
                        </div>
                        {s.roadDistanceKm !== undefined && (
                          <span className="font-mono text-xs text-ink-faint tabular-nums shrink-0">{s.roadDistanceKm} km</span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                        <div className="flex flex-wrap gap-1">
                          {s.categories.map((c) => <FuelTag key={c} type={c} />)}
                        </div>
                        <AvailabilityDot status={s.availabilityStatus} />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="fm-panel overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="fm-th">Station</th>
                <th className="fm-th">Location</th>
                <th className="fm-th">Categories</th>
                <th className="fm-th">Road Dist</th>
                <th className="fm-th">Availability</th>
                <th className="fm-th">Verification</th>
                <th className="fm-th text-right">Rating</th>
              </tr>
            </thead>
            <tbody>
              {stations.map((s) => (
                <tr key={s.id} className="hover:bg-surface-subtle/60 cursor-pointer" onClick={() => { setSelectedId(s.id); setView('map'); }}>
                  <td className="fm-td">
                    <div className="font-medium text-ink">{s.name}</div>
                    <div className="text-[11px] text-ink-faint">{s.brand}</div>
                  </td>
                  <td className="fm-td text-xs text-ink-muted">{s.city}, {s.state}</td>
                  <td className="fm-td"><div className="flex flex-wrap gap-1">{s.categories.map((c) => <FuelTag key={c} type={c} />)}</div></td>
                  <td className="fm-td font-mono text-xs tabular-nums">{s.roadDistanceKm ? `${s.roadDistanceKm} km` : '—'}</td>
                  <td className="fm-td"><AvailabilityDot status={s.availabilityStatus} /></td>
                  <td className="fm-td"><VerificationLabel status={s.verificationStatus} /></td>
                  <td className="fm-td text-right font-mono text-xs">{s.ratingAvg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
