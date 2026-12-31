import {
  calculateRoadRoute,
  distancePointToPolylineKm,
  estimateRoadDistanceKm,
} from './geoService.js';
import { listStations, type HydratedStation } from './stationService.js';

export interface VehicleRangeInput {
  fuelType: string;
  capacity: number;
  capacityUnit: string;
  avgEfficiency: number;
  currentLevelPct: number;
  preferredConnector?: string | null;
}

export function calculateEstimatedRangeKm(v: VehicleRangeInput): number {
  const remainingUnits = v.capacity * (Math.max(0, Math.min(100, v.currentLevelPct)) / 100);
  return Math.round(remainingUnits * v.avgEfficiency * 10) / 10;
}

export function getLevelStatus(pct: number): {
  band: 'high' | 'normal' | 'refuel_recommended' | 'low' | 'critical';
  label: string;
} {
  if (pct >= 75) return { band: 'high', label: 'High level' };
  if (pct >= 40) return { band: 'normal', label: 'Normal level' };
  if (pct >= 20) return { band: 'refuel_recommended', label: 'Refueling recommended' };
  if (pct >= 10) return { band: 'low', label: 'Low fuel / battery' };
  return { band: 'critical', label: 'Critical level' };
}

export interface ReachabilityResult {
  estimatedRangeKm: number;
  safeRangeKm: number;
  rangeNote: string;
  recommended: HydratedStation[];
  reachable: HydratedStation[];
  unreachable: HydratedStation[];
}

export function findReachableStations(
  vehicle: VehicleRangeInput,
  lat: number,
  lng: number,
  userId?: string
): ReachabilityResult {
  const estimatedRangeKm = calculateEstimatedRangeKm(vehicle);
  const safeRangeKm = Math.round(estimatedRangeKm * 0.85 * 10) / 10; // 15% safety reserve

  let compatible = listStations({
    categories: [vehicle.fuelType],
    lat,
    lng,
    userId,
  });

  if (vehicle.fuelType === 'ev' && vehicle.preferredConnector) {
    compatible = compatible.sort((a, b) => {
      const aMatch = a.evChargers.some((c) =>
        c.connectors.some((k) => k.connectorType === vehicle.preferredConnector)
      );
      const bMatch = b.evChargers.some((c) =>
        c.connectors.some((k) => k.connectorType === vehicle.preferredConnector)
      );
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      return (a.roadDistanceKm ?? 9999) - (b.roadDistanceKm ?? 9999);
    });
  }

  const recommended: HydratedStation[] = [];
  const reachable: HydratedStation[] = [];
  const unreachable: HydratedStation[] = [];

  for (const s of compatible) {
    const roadDist = s.roadDistanceKm ?? estimateRoadDistanceKm(lat, lng, s.latitude, s.longitude);
    const isOperational = s.availabilityStatus === 'available' || s.availabilityStatus === 'limited';
    if (roadDist <= safeRangeKm) {
      if (isOperational && !s.isStale) {
        recommended.push(s);
      } else {
        reachable.push(s);
      }
    } else if (roadDist <= estimatedRangeKm) {
      reachable.push(s);
    } else {
      unreachable.push(s);
    }
  }

  // Score recommended by availability, freshness, price, road distance
  recommended.sort((a, b) => {
    const score = (x: HydratedStation) => {
      const availScore = x.availabilityStatus === 'available' ? 30 : 12;
      const verifScore = x.confidenceScore * 20;
      const distPenalty = (x.roadDistanceKm ?? 0) * 0.8;
      return availScore + verifScore - distPenalty;
    };
    return score(b) - score(a);
  });

  return {
    estimatedRangeKm,
    safeRangeKm,
    rangeNote: 'Estimated using tank/battery capacity, average efficiency, and road distance (with 15% safety reserve). Actual range varies with traffic, AC, terrain, and load.',
    recommended: recommended.slice(0, 8),
    reachable: reachable.slice(0, 10),
    unreachable: unreachable.slice(0, 8),
  };
}

export async function planRefuelingRoute(params: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  vehicle: VehicleRangeInput;
  userId?: string;
}) {
  const { originLat, originLng, destLat, destLng, vehicle, userId } = params;
  const route = await calculateRoadRoute(originLat, originLng, destLat, destLng);
  const currentRangeKm = calculateEstimatedRangeKm(vehicle);
  const fullRangeKm = Math.round(vehicle.capacity * vehicle.avgEfficiency * 10) / 10;

  const compatible = listStations({ categories: [vehicle.fuelType], userId });
  const corridorStations = compatible
    .map((s) => {
      const { minKm, closestIndex } = distancePointToPolylineKm(s.latitude, s.longitude, route.geometry);
      const progressRatio = route.geometry.length > 1 ? closestIndex / (route.geometry.length - 1) : 0;
      const distanceAlongRouteKm = Math.round(route.distanceKm * progressRatio * 10) / 10;
      const detourKm = Math.round(minKm * 2 * 1.15 * 10) / 10;
      const unitPrice = s.prices[vehicle.fuelType]?.priceInr ?? null;
      return {
        station: s,
        corridorOffsetKm: minKm,
        detourKm,
        distanceAlongRouteKm,
        unitPrice,
      };
    })
    .filter((x) => x.corridorOffsetKm <= 35 && x.distanceAlongRouteKm > 1 && x.distanceAlongRouteKm < route.distanceKm)
    .sort((a, b) => a.distanceAlongRouteKm - b.distanceAlongRouteKm);

  const stops: {
    station: HydratedStation;
    distanceAlongRouteKm: number;
    detourKm: number;
    estimatedCostInr: number | null;
    estimatedChargeTimeMin?: number;
    reason: string;
  }[] = [];

  const avgFallbackPrice =
    vehicle.fuelType === 'ev'
      ? 18
      : vehicle.fuelType === 'diesel'
      ? 90
      : vehicle.fuelType === 'cng'
      ? 85
      : vehicle.fuelType === 'hydrogen'
      ? 520
      : 103;

  const unitsNeededForTrip = route.distanceKm / Math.max(0.5, vehicle.avgEfficiency);
  const totalEstimatedCostInr = Math.round(unitsNeededForTrip * avgFallbackPrice);

  let reachableUntilKm = currentRangeKm * 0.85;
  while (reachableUntilKm < route.distanceKm && corridorStations.length > 0) {
    const candidates = corridorStations.filter(
      (c) =>
        c.distanceAlongRouteKm <= reachableUntilKm &&
        c.distanceAlongRouteKm > (stops[stops.length - 1]?.distanceAlongRouteKm ?? 0) + 10
    );
    if (candidates.length === 0) break;
    // Prefer available/verified closer to the outer safe range
    candidates.sort((a, b) => {
      const aAvail = a.station.availabilityStatus === 'available' ? 1 : 0;
      const bAvail = b.station.availabilityStatus === 'available' ? 1 : 0;
      if (aAvail !== bAvail) return bAvail - aAvail;
      return b.distanceAlongRouteKm - a.distanceAlongRouteKm;
    });
    const pick = candidates[0];
    const fillUnits = vehicle.capacity * 0.7;
    const price = pick.unitPrice ?? avgFallbackPrice;
    const estCost = Math.round(fillUnits * price);
    let estChargeMin: number | undefined;
    if (vehicle.fuelType === 'ev') {
      const maxKw = Math.max(7.4, ...pick.station.evChargers.map((c) => c.maxPowerKw));
      estChargeMin = Math.round((fillUnits / (maxKw * 0.85)) * 60);
    }
    stops.push({
      station: pick.station,
      distanceAlongRouteKm: pick.distanceAlongRouteKm,
      detourKm: pick.detourKm,
      estimatedCostInr: estCost,
      estimatedChargeTimeMin: estChargeMin,
      reason: `Within safe range (${Math.round(reachableUntilKm)} km), ${pick.station.availabilityStatus} status`,
    });
    reachableUntilKm = pick.distanceAlongRouteKm + fullRangeKm * 0.8;
  }

  return {
    route,
    currentRangeKm,
    fullRangeKm,
    needsStop: currentRangeKm * 0.85 < route.distanceKm,
    totalEstimatedCostInr,
    unitsNeededForTrip: Math.round(unitsNeededForTrip * 10) / 10,
    suggestedStops: stops,
    corridorStations: corridorStations.slice(0, 12),
    disclaimer:
      'Route distances, refueling stops, charging times, and fuel cost estimates are approximate. Verify live station status before departure.',
  };
}
