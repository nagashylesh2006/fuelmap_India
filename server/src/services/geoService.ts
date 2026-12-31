import { env } from '../config/env.js';

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export interface RouteResult {
  distanceKm: number;
  durationMin: number;
  geometry: [number, number][]; // [lat, lng]
  source: 'osrm_live' | 'estimated_road';
}

export async function calculateRoadRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RouteResult> {
  if (env.enableLiveRouting) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `${env.osrmBaseUrl}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=simplified&geometries=geojson`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = (await res.json()) as {
          routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
        };
        const route = data.routes?.[0];
        if (route) {
          return {
            distanceKm: Math.round((route.distance / 1000) * 10) / 10,
            durationMin: Math.round(route.duration / 60),
            geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
            source: 'osrm_live',
          };
        }
      }
    } catch {
      // Transparent fallback below
    } finally {
      clearTimeout(timer);
    }
  }

  const straightKm = haversineKm(fromLat, fromLng, toLat, toLng);
  const roadKm = Math.round(straightKm * 1.28 * 10) / 10;
  const steps = 12;
  const geometry: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    geometry.push([
      fromLat + (toLat - fromLat) * t,
      fromLng + (toLng - fromLng) * t,
    ]);
  }
  return {
    distanceKm: roadKm,
    durationMin: Math.max(2, Math.round((roadKm / 52) * 60)),
    geometry,
    source: 'estimated_road',
  };
}

export function estimateRoadDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  return Math.round(haversineKm(lat1, lng1, lat2, lng2) * 1.28 * 10) / 10;
}

export function distancePointToPolylineKm(
  lat: number,
  lng: number,
  line: [number, number][]
): { minKm: number; closestIndex: number } {
  let minKm = Infinity;
  let closestIndex = 0;
  for (let i = 0; i < line.length; i++) {
    const d = haversineKm(lat, lng, line[i][0], line[i][1]);
    if (d < minKm) {
      minKm = d;
      closestIndex = i;
    }
  }
  return { minKm: Math.round(minKm * 10) / 10, closestIndex };
}

export const INDIA_CITY_COORDS: Record<string, { lat: number; lng: number; state: string; pin: string }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946, state: 'Karnataka', pin: '560001' },
  bangalore: { lat: 12.9716, lng: 77.5946, state: 'Karnataka', pin: '560001' },
  mysuru: { lat: 12.2958, lng: 76.6394, state: 'Karnataka', pin: '570001' },
  mysore: { lat: 12.2958, lng: 76.6394, state: 'Karnataka', pin: '570001' },
  mumbai: { lat: 19.076, lng: 72.8777, state: 'Maharashtra', pin: '400001' },
  'navi mumbai': { lat: 19.033, lng: 73.0297, state: 'Maharashtra', pin: '400703' },
  pune: { lat: 18.5204, lng: 73.8567, state: 'Maharashtra', pin: '411001' },
  nagpur: { lat: 21.1458, lng: 79.0882, state: 'Maharashtra', pin: '440001' },
  delhi: { lat: 28.6139, lng: 77.209, state: 'Delhi', pin: '110001' },
  'new delhi': { lat: 28.6139, lng: 77.209, state: 'Delhi', pin: '110001' },
  gurugram: { lat: 28.4595, lng: 77.0266, state: 'Haryana', pin: '122001' },
  gurgaon: { lat: 28.4595, lng: 77.0266, state: 'Haryana', pin: '122001' },
  faridabad: { lat: 28.4089, lng: 77.3178, state: 'Haryana', pin: '121001' },
  noida: { lat: 28.5355, lng: 77.391, state: 'Uttar Pradesh', pin: '201301' },
  lucknow: { lat: 26.8467, lng: 80.9462, state: 'Uttar Pradesh', pin: '226001' },
  chennai: { lat: 13.0827, lng: 80.2707, state: 'Tamil Nadu', pin: '600001' },
  coimbatore: { lat: 11.0168, lng: 76.9558, state: 'Tamil Nadu', pin: '641001' },
  madurai: { lat: 9.9252, lng: 78.1198, state: 'Tamil Nadu', pin: '625001' },
  hyderabad: { lat: 17.385, lng: 78.4867, state: 'Telangana', pin: '500001' },
  kochi: { lat: 9.9312, lng: 76.2673, state: 'Kerala', pin: '682001' },
  kolkata: { lat: 22.5726, lng: 88.3639, state: 'West Bengal', pin: '700001' },
  ahmedabad: { lat: 23.0225, lng: 72.5714, state: 'Gujarat', pin: '380001' },
  vadodara: { lat: 22.3072, lng: 73.1812, state: 'Gujarat', pin: '390001' },
  jaipur: { lat: 26.9124, lng: 75.7873, state: 'Rajasthan', pin: '302001' },
  chandigarh: { lat: 30.7333, lng: 76.7794, state: 'Chandigarh', pin: '160017' },
  guwahati: { lat: 26.1445, lng: 91.7362, state: 'Assam', pin: '781001' },
};

export function resolvePlaceCoords(query: string): { lat: number; lng: number; name: string } | null {
  const key = query.trim().toLowerCase();
  if (INDIA_CITY_COORDS[key]) {
    const c = INDIA_CITY_COORDS[key];
    return { lat: c.lat, lng: c.lng, name: query.trim() };
  }
  for (const [city, c] of Object.entries(INDIA_CITY_COORDS)) {
    if (key.includes(city) || c.pin === key) {
      return { lat: c.lat, lng: c.lng, name: city.replace(/\b\w/g, (l) => l.toUpperCase()) };
    }
  }
  return null;
}
