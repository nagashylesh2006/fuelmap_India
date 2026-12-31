import { getDb } from '../db/connection.js';
import { haversineKm } from './geoService.js';
import { computeIsStale } from './stationService.js';

export interface QualityIssue {
  id: string;
  stationId: string;
  stationName: string;
  issueType: 'duplicate_proximity' | 'price_outlier' | 'stale_data' | 'missing_contact' | 'invalid_coords' | 'unverified';
  severity: 'low' | 'medium' | 'high';
  description: string;
  suggestedAction: string;
}

export function runDataQualityChecks(): {
  checkedStations: number;
  issueCount: number;
  bySeverity: { high: number; medium: number; low: number };
  issues: QualityIssue[];
} {
  const db = getDb();
  const stations = db.prepare('SELECT * FROM fuel_stations').all() as Record<string, unknown>[];
  const prices = db.prepare('SELECT station_id, fuel_type, price_inr FROM fuel_prices').all() as {
    station_id: string;
    fuel_type: string;
    price_inr: number;
  }[];

  // Calculate median price per fuel type
  const byFuel = new Map<string, number[]>();
  for (const p of prices) {
    const arr = byFuel.get(p.fuel_type) || [];
    arr.push(p.price_inr);
    byFuel.set(p.fuel_type, arr);
  }
  const medians = new Map<string, number>();
  for (const [ft, arr] of byFuel.entries()) {
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medians.set(ft, sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]);
  }

  const issues: QualityIssue[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const sid = String(s.id);
    const name = String(s.name);
    const lat = Number(s.latitude);
    const lng = Number(s.longitude);
    const phone = String(s.contact_phone || '').trim();
    const verif = String(s.verification_status);
    const lastUpd = (s.last_availability_update as string | null) || null;

    if (lat < 6 || lat > 38 || lng < 68 || lng > 98) {
      issues.push({
        id: `coords-${sid}`,
        stationId: sid,
        stationName: name,
        issueType: 'invalid_coords',
        severity: 'high',
        description: `Coordinates (${lat}, ${lng}) fall outside India geographical bounds.`,
        suggestedAction: 'Correct latitude/longitude before displaying on public map.',
      });
    }

    if (computeIsStale(lastUpd, verif)) {
      issues.push({
        id: `stale-${sid}`,
        stationId: sid,
        stationName: name,
        issueType: verif === 'unverified' ? 'unverified' : 'stale_data',
        severity: verif === 'unverified' ? 'medium' : 'low',
        description:
          verif === 'unverified'
            ? 'Station record has never completed authorised verification.'
            : `Availability update is stale (last update: ${lastUpd ? lastUpd.slice(0, 10) : 'never'}).`,
        suggestedAction: 'Request operator confirmation or crowd verification.',
      });
    }

    if (!phone) {
      issues.push({
        id: `contact-${sid}`,
        stationId: sid,
        stationName: name,
        issueType: 'missing_contact',
        severity: 'low',
        description: 'Missing station contact phone number.',
        suggestedAction: 'Obtain verified phone number from operator record.',
      });
    }

    for (let j = i + 1; j < stations.length; j++) {
      const other = stations[j];
      const dist = haversineKm(lat, lng, Number(other.latitude), Number(other.longitude));
      if (dist < 0.25 && String(s.brand).toLowerCase() === String(other.brand).toLowerCase()) {
        issues.push({
          id: `dup-${sid}-${other.id}`,
          stationId: sid,
          stationName: name,
          issueType: 'duplicate_proximity',
          severity: 'high',
          description: `Possible duplicate of "${other.name}" (${Math.round(dist * 1000)}m apart, same brand ${s.brand}).`,
          suggestedAction: 'Review and merge or reject duplicate station record.',
        });
      }
    }
  }

  const stationNameMap = new Map(stations.map((s) => [String(s.id), String(s.name)]));
  for (const p of prices) {
    const med = medians.get(p.fuel_type);
    if (med && Math.abs(p.price_inr - med) / med > 0.25) {
      issues.push({
        id: `price-${p.station_id}-${p.fuel_type}`,
        stationId: p.station_id,
        stationName: stationNameMap.get(p.station_id) || p.station_id,
        issueType: 'price_outlier',
        severity: 'high',
        description: `${p.fuel_type.toUpperCase()} price ₹${p.price_inr} deviates strongly from median ₹${med.toFixed(2)}.`,
        suggestedAction: 'Hold price update for admin review; do not display as verified.',
      });
    }
  }

  const bySeverity = {
    high: issues.filter((i) => i.severity === 'high').length,
    medium: issues.filter((i) => i.severity === 'medium').length,
    low: issues.filter((i) => i.severity === 'low').length,
  };

  return { checkedStations: stations.length, issueCount: issues.length, bySeverity, issues };
}
