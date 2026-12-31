import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { FuelStation } from '../types/models';
import { FUEL_META } from './StatusTags';

const STATUS_RING: Record<string, string> = {
  available: '#059669',
  limited: '#D97706',
  unavailable: '#DC2626',
  unknown: '#64748B',
};

export function IndiaMap({
  stations,
  center = [21.5, 78.9629],
  zoom = 5,
  selectedStationId,
  onSelectStation,
  userLocation,
  rangeCircleKm,
  routeGeometry,
  routeStops,
  heightClass = 'h-[520px]',
}: {
  stations: FuelStation[];
  center?: [number, number];
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: FuelStation) => void;
  userLocation?: [number, number] | null;
  rangeCircleKm?: number | null;
  routeGeometry?: [number, number][] | null;
  routeStops?: FuelStation[];
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (userLocation) {
      L.circleMarker(userLocation, {
        radius: 7,
        fillColor: '#0B1F3A',
        color: '#FFFFFF',
        weight: 2,
        fillOpacity: 1,
      })
        .bindTooltip('Your active location')
        .addTo(group);

      if (rangeCircleKm && rangeCircleKm > 0) {
        L.circle(userLocation, {
          radius: rangeCircleKm * 1000,
          color: '#00A86B',
          weight: 1.5,
          dashArray: '6 4',
          fillColor: '#00A86B',
          fillOpacity: 0.06,
        }).addTo(group);
      }
    }

    if (routeGeometry && routeGeometry.length > 1) {
      const poly = L.polyline(routeGeometry, {
        color: '#0B1F3A',
        weight: 4,
        opacity: 0.85,
      }).addTo(group);
      map.fitBounds(poly.getBounds(), { padding: [36, 36] });
    }

    const stopIds = new Set((routeStops || []).map((s) => s.id));

    for (const s of stations) {
      const primary = s.categories[0] || 'petrol';
      const meta = FUEL_META[primary] || FUEL_META.petrol;
      const isSelected = s.id === selectedStationId;
      const isStop = stopIds.has(s.id);
      const size = isSelected ? 34 : isStop ? 32 : 26;
      const ring = STATUS_RING[s.availabilityStatus] || STATUS_RING.unknown;

      const icon = L.divIcon({
        className: '',
        html: `<div class="fuelmap-marker" style="width:${size}px;height:${size}px;background:${meta.hex};box-shadow:0 0 0 ${isSelected ? 3 : 2}px ${ring};">${meta.short}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([s.latitude, s.longitude], { icon });
      const priceText = s.prices[primary] ? `₹${s.prices[primary].priceInr}/${s.prices[primary].unit}` : 'Unverified price';
      marker.bindPopup(
        `<div style="min-width:190px">
          <div style="font-weight:700;color:#0B1F3A;font-size:13px">${s.name}</div>
          <div style="color:#4B5D73;font-size:11px;margin-top:2px">${s.brand} · ${s.city}, ${s.state}</div>
          <div style="margin-top:6px;font-size:11px;font-family:'IBM Plex Mono',monospace">
            <span style="color:${ring};font-weight:600">${s.availabilityStatus.toUpperCase()}</span> · ${priceText}
          </div>
          <div style="margin-top:4px;font-size:10px;color:#6F8096">Verification: ${s.verificationStatus.replace('_', ' ')}</div>
        </div>`
      );
      marker.on('click', () => onSelectStation?.(s));
      marker.addTo(group);
    }
  }, [stations, selectedStationId, userLocation, rangeCircleKm, routeGeometry, routeStops]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedStationId) return;
    const target = stations.find((s) => s.id === selectedStationId);
    if (target) {
      map.flyTo([target.latitude, target.longitude], Math.max(map.getZoom(), 11), { duration: 0.5 });
    }
  }, [selectedStationId]);

  return (
    <div className={`relative w-full overflow-hidden rounded-md border border-line ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[400] hidden items-center gap-2 rounded-sm border border-line bg-surface-panel/95 px-2 py-1 text-[10px] font-medium text-ink-muted sm:flex">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-600" /> Available</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-amber-500" /> Limited</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-red-600" /> Unavailable</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-slate-400" /> Unknown</span>
      </div>
    </div>
  );
}
