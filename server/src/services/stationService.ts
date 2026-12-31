import { getDb } from '../db/connection.js';
import { estimateRoadDistanceKm, haversineKm } from './geoService.js';

export interface HydratedStation {
  id: string;
  operatorId: string | null;
  dataSourceId: string | null;
  dataSourceName: string | null;
  name: string;
  brand: string;
  address: string;
  city: string;
  district: string;
  state: string;
  pinCode: string | null;
  highwayRef: string | null;
  latitude: number;
  longitude: number;
  operatingHours: string;
  isOpen24x7: boolean;
  contactPhone: string | null;
  facilities: string[];
  ratingAvg: number;
  ratingCount: number;
  availabilityStatus: 'available' | 'limited' | 'unavailable' | 'unknown';
  verificationStatus: 'verified_live' | 'recently_confirmed' | 'operator_reported' | 'user_reported' | 'stale' | 'unverified';
  confidenceScore: number;
  lastVerifiedAt: string | null;
  lastAvailabilityUpdate: string | null;
  isStale: boolean;
  isDemo: boolean;
  categories: string[];
  prices: Record<string, { priceInr: number; unit: string; isVerified: boolean; effectiveAt: string }>;
  evChargers: {
    id: string;
    label: string;
    currentType: 'AC' | 'DC';
    maxPowerKw: number;
    pricePerKwh: number | null;
    operationalStatus: string;
    connectors: { connectorType: string; totalPorts: number; availablePorts: number }[];
  }[];
  distanceKm?: number;
  roadDistanceKm?: number;
  isFavorite?: boolean;
}

export interface StationFilter {
  q?: string;
  categories?: string[];
  availability?: string[];
  brand?: string;
  state?: string;
  open24x7?: boolean;
  minRating?: number;
  connectorType?: string;
  minPowerKw?: number;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  userId?: string;
}

export function computeIsStale(lastUpdate: string | null, verif: string): boolean {
  if (verif === 'stale' || verif === 'unverified') return true;
  if (!lastUpdate) return true;
  const ageHours = (Date.now() - new Date(lastUpdate).getTime()) / 3600_000;
  return ageHours > 72;
}

export function listStations(filters: StationFilter = {}): HydratedStation[] {
  const db = getDb();
  const rawStations = db
    .prepare(
      `SELECT fs.*, ds.name as data_source_name
       FROM fuel_stations fs
       LEFT JOIN station_data_sources ds ON ds.id = fs.data_source_id
       ORDER BY fs.name ASC`
    )
    .all() as Record<string, unknown>[];

  const catRows = db.prepare('SELECT station_id, fuel_type FROM station_categories').all() as {
    station_id: string;
    fuel_type: string;
  }[];
  const catMap = new Map<string, string[]>();
  for (const r of catRows) {
    const arr = catMap.get(r.station_id) || [];
    arr.push(r.fuel_type);
    catMap.set(r.station_id, arr);
  }

  const priceRows = db
    .prepare(
      'SELECT station_id, fuel_type, price_inr, unit, is_verified, effective_at FROM fuel_prices ORDER BY effective_at DESC'
    )
    .all() as {
      station_id: string;
      fuel_type: string;
      price_inr: number;
      unit: string;
      is_verified: number;
      effective_at: string;
    }[];
  const priceMap = new Map<string, HydratedStation['prices']>();
  for (const r of priceRows) {
    const obj = priceMap.get(r.station_id) || {};
    if (!obj[r.fuel_type]) {
      obj[r.fuel_type] = {
        priceInr: r.price_inr,
        unit: r.unit,
        isVerified: Boolean(r.is_verified),
        effectiveAt: r.effective_at,
      };
    }
    priceMap.set(r.station_id, obj);
  }

  const chargerRows = db.prepare('SELECT * FROM ev_chargers').all() as {
    id: string;
    station_id: string;
    charger_label: string;
    current_type: 'AC' | 'DC';
    max_power_kw: number;
    price_per_kwh: number | null;
    operational_status: string;
  }[];
  const connRows = db.prepare('SELECT * FROM charger_connectors').all() as {
    charger_id: string;
    connector_type: string;
    total_ports: number;
    available_ports: number;
  }[];
  const connByCharger = new Map<string, { connectorType: string; totalPorts: number; availablePorts: number }[]>();
  for (const c of connRows) {
    const arr = connByCharger.get(c.charger_id) || [];
    arr.push({
      connectorType: c.connector_type,
      totalPorts: c.total_ports,
      availablePorts: c.available_ports,
    });
    connByCharger.set(c.charger_id, arr);
  }
  const chargersByStation = new Map<string, HydratedStation['evChargers']>();
  for (const ch of chargerRows) {
    const arr = chargersByStation.get(ch.station_id) || [];
    arr.push({
      id: ch.id,
      label: ch.charger_label,
      currentType: ch.current_type,
      maxPowerKw: ch.max_power_kw,
      pricePerKwh: ch.price_per_kwh,
      operationalStatus: ch.operational_status,
      connectors: connByCharger.get(ch.id) || [],
    });
    chargersByStation.set(ch.station_id, arr);
  }

  const favSet = new Set<string>();
  if (filters.userId) {
    const favs = db
      .prepare('SELECT station_id FROM favorite_stations WHERE user_id = ?')
      .all(filters.userId) as { station_id: string }[];
    for (const f of favs) favSet.add(f.station_id);
  }

  let result: HydratedStation[] = rawStations.map((row) => {
    const id = String(row.id);
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    const lastUpd = (row.last_availability_update as string | null) || null;
    const verif = row.verification_status as HydratedStation['verificationStatus'];
    let facilities: string[] = [];
    try {
      facilities = JSON.parse(String(row.facilities_json || '[]'));
    } catch {
      facilities = [];
    }
    const item: HydratedStation = {
      id,
      operatorId: (row.operator_id as string | null) || null,
      dataSourceId: (row.data_source_id as string | null) || null,
      dataSourceName: (row.data_source_name as string | null) || null,
      name: String(row.name),
      brand: String(row.brand),
      address: String(row.address),
      city: String(row.city),
      district: String(row.district),
      state: String(row.state),
      pinCode: (row.pin_code as string | null) || null,
      highwayRef: (row.highway_ref as string | null) || null,
      latitude: lat,
      longitude: lng,
      operatingHours: String(row.operating_hours),
      isOpen24x7: Boolean(row.is_open_24x7),
      contactPhone: (row.contact_phone as string | null) || null,
      facilities,
      ratingAvg: Number(row.rating_avg),
      ratingCount: Number(row.rating_count),
      availabilityStatus: row.availability_status as HydratedStation['availabilityStatus'],
      verificationStatus: verif,
      confidenceScore: Number(row.confidence_score),
      lastVerifiedAt: (row.last_verified_at as string | null) || null,
      lastAvailabilityUpdate: lastUpd,
      isStale: computeIsStale(lastUpd, verif),
      isDemo: Boolean(row.is_demo),
      categories: catMap.get(id) || [],
      prices: priceMap.get(id) || {},
      evChargers: chargersByStation.get(id) || [],
      isFavorite: favSet.has(id),
    };
    if (typeof filters.lat === 'number' && typeof filters.lng === 'number') {
      item.distanceKm = haversineKm(filters.lat, filters.lng, lat, lng);
      item.roadDistanceKm = estimateRoadDistanceKm(filters.lat, filters.lng, lat, lng);
    }
    return item;
  });

  if (filters.q) {
    const q = filters.q.trim().toLowerCase();
    result = result.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.brand.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.district.toLowerCase().includes(q) ||
        s.state.toLowerCase().includes(q) ||
        (s.pinCode && s.pinCode.includes(q)) ||
        (s.highwayRef && s.highwayRef.toLowerCase().includes(q))
    );
  }
  if (filters.categories && filters.categories.length > 0) {
    result = result.filter((s) => filters.categories!.some((c) => s.categories.includes(c)));
  }
  if (filters.availability && filters.availability.length > 0) {
    result = result.filter((s) => filters.availability!.includes(s.availabilityStatus));
  }
  if (filters.brand) {
    const b = filters.brand.toLowerCase();
    result = result.filter((s) => s.brand.toLowerCase().includes(b));
  }
  if (filters.state) {
    const st = filters.state.toLowerCase();
    result = result.filter((s) => s.state.toLowerCase() === st);
  }
  if (filters.open24x7) {
    result = result.filter((s) => s.isOpen24x7);
  }
  if (typeof filters.minRating === 'number' && filters.minRating > 0) {
    result = result.filter((s) => s.ratingAvg >= filters.minRating!);
  }
  if (filters.connectorType) {
    const ct = filters.connectorType.toLowerCase();
    result = result.filter((s) =>
      s.evChargers.some((ch) =>
        ch.connectors.some((conn) => conn.connectorType.toLowerCase() === ct)
      )
    );
  }
  if (typeof filters.minPowerKw === 'number' && filters.minPowerKw > 0) {
    result = result.filter((s) => s.evChargers.some((ch) => ch.maxPowerKw >= filters.minPowerKw!));
  }
  if (
    typeof filters.radiusKm === 'number' &&
    filters.radiusKm > 0 &&
    typeof filters.lat === 'number' &&
    typeof filters.lng === 'number'
  ) {
    result = result.filter((s) => (s.roadDistanceKm ?? Infinity) <= filters.radiusKm!);
  }

  if (typeof filters.lat === 'number' && typeof filters.lng === 'number') {
    result.sort((a, b) => (a.roadDistanceKm ?? Infinity) - (b.roadDistanceKm ?? Infinity));
  }
  return result;
}

export function getStationById(id: string, userId?: string): HydratedStation | null {
  const all = listStations({ userId });
  return all.find((s) => s.id === id) || null;
}
