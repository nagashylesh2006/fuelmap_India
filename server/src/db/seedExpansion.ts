import { DatabaseSync } from 'node:sqlite';
import { newId } from '../utils/crypto.js';

interface ExtraStation {
  id: string;
  op: string | null;
  src: string;
  name: string;
  brand: string;
  addr: string;
  city: string;
  dist: string;
  state: string;
  pin: string;
  hwy: string | null;
  lat: number;
  lng: number;
  hrs: string;
  o24: number;
  phone: string;
  fac: string[];
  rating: number;
  rcount: number;
  avail: 'available' | 'limited' | 'unavailable' | 'unknown';
  verif: 'verified_live' | 'recently_confirmed' | 'operator_reported' | 'user_reported' | 'stale' | 'unverified';
  conf: number;
  cats: string[];
  prices: Record<string, number>;
  ev?: { label: string; ct: 'AC' | 'DC'; kw: number; p: number; st: string; conn: string; total: number; avail: number }[];
}

export const EXTRA_UNIQUE_STATIONS: ExtraStation[] = [
  {
    id: 'st-srt-01', op: null, src: 'src-govt-open', name: 'Gujarat Gas & HPCL — Vesu Ring Road', brand: 'HPCL',
    addr: 'VIP Road, Vesu, Outer Ring Junction', city: 'Surat', dist: 'Surat', state: 'Gujarat', pin: '395007', hwy: 'NH-48',
    lat: 21.1418, lng: 72.7709, hrs: '24 Hours', o24: 1, phone: '+91 261 227 4410',
    fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards', 'Drinking Water'], rating: 4.4, rcount: 146,
    avail: 'available', verif: 'recently_confirmed', conf: 0.87,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 94.39, diesel: 90.08, cng: 76.25 },
  },
  {
    id: 'st-vzg-01', op: 'op-iocl-west', src: 'src-operator-api', name: 'IndianOil Mobility Plaza — Gajuwaka NH-16', brand: 'IndianOil',
    addr: 'NH-16 Highway Service Rd, Gajuwaka', city: 'Visakhapatnam', dist: 'Visakhapatnam', state: 'Andhra Pradesh', pin: '530026', hwy: 'NH-16',
    lat: 17.6868, lng: 83.2185, hrs: '24 Hours', o24: 1, phone: '+91 891 251 8820',
    fac: ['Truck Parking', 'Restrooms', 'Air/Nitrogen', 'UPI/Cards'], rating: 4.3, rcount: 118,
    avail: 'available', verif: 'verified_live', conf: 0.92,
    cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 109.12, diesel: 97.02, ev: 18.0 },
    ev: [{ label: 'IOCL DC 60kW', ct: 'DC', kw: 60, p: 18.0, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
  },
  {
    id: 'st-bhu-01', op: null, src: 'src-govt-open', name: 'BPCL Highway Care — Rasulgarh Square', brand: 'BPCL',
    addr: 'NH-16, Rasulgarh Industrial Estate', city: 'Bhubaneswar', dist: 'Khordha', state: 'Odisha', pin: '751010', hwy: 'NH-16',
    lat: 20.2961, lng: 85.8588, hrs: '24 Hours', o24: 1, phone: '+91 674 258 3311',
    fac: ['Air/Nitrogen', 'Restrooms', 'Cafe', 'UPI/Cards'], rating: 4.2, rcount: 97,
    avail: 'available', verif: 'recently_confirmed', conf: 0.85,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 101.06, diesel: 92.64, cng: 89.0 },
  },
  {
    id: 'st-trv-01', op: 'op-tatapower-ev', src: 'src-ev-network', name: 'Tata Power EZ Charge — Technopark Kazhakkoottam', brand: 'Tata Power EZ Charge',
    addr: 'NH-66 Bypass, Technopark Phase 1 Gate', city: 'Thiruvananthapuram', dist: 'Thiruvananthapuram', state: 'Kerala', pin: '695581', hwy: 'NH-66',
    lat: 8.5581, lng: 76.8816, hrs: '24 Hours', o24: 1, phone: '+91 471 270 6620',
    fac: ['Waiting Lounge', 'Restrooms', 'Wi-Fi', 'UPI/Cards'], rating: 4.6, rcount: 132,
    avail: 'available', verif: 'verified_live', conf: 0.94,
    cats: ['ev'], prices: { ev: 16.5 },
    ev: [
      { label: 'DC Fast 60kW', ct: 'DC', kw: 60, p: 16.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 },
      { label: 'AC Type2 7.4kW', ct: 'AC', kw: 7.4, p: 13.0, st: 'available', conn: 'Type2', total: 2, avail: 2 },
    ],
  },
  {
    id: 'st-ind-01', op: null, src: 'src-operator-sub', name: 'Avantika Gas CNG & Petrol — Vijay Nagar', brand: 'AGL',
    addr: 'AB Road, Scheme 54, Vijay Nagar', city: 'Indore', dist: 'Indore', state: 'Madhya Pradesh', pin: '452010', hwy: 'NH-52',
    lat: 22.7533, lng: 75.8937, hrs: '24 Hours', o24: 1, phone: '+91 731 255 9912',
    fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 4.3, rcount: 164,
    avail: 'available', verif: 'operator_reported', conf: 0.84,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 106.48, diesel: 91.88, cng: 84.5 },
  },
  {
    id: 'st-bpl-01', op: null, src: 'src-govt-open', name: 'HPCL Lakeview Energy Hub — MP Nagar', brand: 'HPCL',
    addr: 'Hoshangabad Road, Zone-II, MP Nagar', city: 'Bhopal', dist: 'Bhopal', state: 'Madhya Pradesh', pin: '462011', hwy: 'NH-46',
    lat: 23.2313, lng: 77.4326, hrs: '24 Hours', o24: 1, phone: '+91 755 257 3102',
    fac: ['Air/Nitrogen', 'Restrooms', 'Convenience Store', 'UPI/Cards'], rating: 4.1, rcount: 88,
    avail: 'limited', verif: 'operator_reported', conf: 0.79,
    cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 106.47, diesel: 91.84, ev: 17.8 },
    ev: [{ label: 'HP eCharge 30kW', ct: 'DC', kw: 30, p: 17.8, st: 'limited', conn: 'CCS2', total: 2, avail: 1 }],
  },
  {
    id: 'st-pat-01', op: null, src: 'src-govt-open', name: 'GAIL CNG & IOCL — Bailey Road Danapur', brand: 'IndianOil',
    addr: 'Bailey Road, Near Saguna More', city: 'Patna', dist: 'Patna', state: 'Bihar', pin: '801503', hwy: 'NH-30',
    lat: 25.6152, lng: 85.0419, hrs: '06:00 – 23:00', o24: 0, phone: '+91 612 242 5580',
    fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 3.9, rcount: 74,
    avail: 'available', verif: 'operator_reported', conf: 0.78,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 105.18, diesel: 92.04, cng: 89.9 },
  },
  {
    id: 'st-ixc-01', op: 'op-tatapower-ev', src: 'src-ev-network', name: 'Jio-bp pulse — Rajpur Road Dehradun', brand: 'Jio-bp pulse',
    addr: 'Rajpur Road, Jakhan Crossing', city: 'Dehradun', dist: 'Dehradun', state: 'Uttarakhand', pin: '248001', hwy: 'NH-7',
    lat: 30.3609, lng: 78.0664, hrs: '24 Hours', o24: 1, phone: '+91 135 273 4190',
    fac: ['Cafe', 'Restrooms', 'Parking', 'UPI/Cards'], rating: 4.5, rcount: 109,
    avail: 'available', verif: 'verified_live', conf: 0.93,
    cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 93.45, diesel: 88.32, ev: 17.5 },
    ev: [{ label: 'Pulse DC 60kW', ct: 'DC', kw: 60, p: 17.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
  },
  {
    id: 'st-ixm-01', op: null, src: 'src-govt-open', name: 'MRPL Highway Fuel Stop — Surathkal NH-66', brand: 'MRPL',
    addr: 'NH-66 Coastal Highway, Surathkal', city: 'Mangaluru', dist: 'Dakshina Kannada', state: 'Karnataka', pin: '575014', hwy: 'NH-66',
    lat: 13.0068, lng: 74.7943, hrs: '24 Hours', o24: 1, phone: '+91 824 247 8810',
    fac: ['Air/Nitrogen', 'Restrooms', 'Truck Parking', 'UPI/Cards'], rating: 4.3, rcount: 121,
    avail: 'available', verif: 'recently_confirmed', conf: 0.86,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 102.31, diesel: 88.42, cng: 85.0 },
  },
  {
    id: 'st-trz-01', op: null, src: 'src-govt-open', name: 'BPCL Trichy Bypass Highway Plaza', brand: 'BPCL',
    addr: 'NH-45, Panjappur Integrated Corridor', city: 'Tiruchirappalli', dist: 'Tiruchirappalli', state: 'Tamil Nadu', pin: '620012', hwy: 'NH-45',
    lat: 10.7589, lng: 78.6656, hrs: '24 Hours', o24: 1, phone: '+91 431 241 7740',
    fac: ['Dhaba', 'Restrooms', 'Truck Parking', 'Air/Nitrogen', 'UPI/Cards'], rating: 4.2, rcount: 104,
    avail: 'available', verif: 'recently_confirmed', conf: 0.84,
    cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 101.21, diesel: 92.79, ev: 18.5 },
    ev: [{ label: 'BPCL eDrive 60kW', ct: 'DC', kw: 60, p: 18.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
  },
  {
    id: 'st-nsk-01', op: 'op-iocl-west', src: 'src-operator-api', name: 'IndianOil Agro Corridor — Ambad Nashik', brand: 'IndianOil',
    addr: 'Mumbai–Agra NH-3, Ambad MIDC', city: 'Nashik', dist: 'Nashik', state: 'Maharashtra', pin: '422010', hwy: 'NH-60',
    lat: 19.9544, lng: 73.7327, hrs: '24 Hours', o24: 1, phone: '+91 253 238 4412',
    fac: ['Truck Parking', 'Restrooms', 'Air/Nitrogen', 'UPI/Cards'], rating: 4.2, rcount: 112,
    avail: 'available', verif: 'verified_live', conf: 0.91,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 103.62, diesel: 90.14, cng: 86.2 },
  },
  {
    id: 'st-ldh-01', op: 'op-igl-ncr', src: 'src-operator-sub', name: 'HPCL GT Road Energy Hub — Ludhiana', brand: 'HPCL',
    addr: 'NH-44 Grand Trunk Road, Sahnewal', city: 'Ludhiana', dist: 'Ludhiana', state: 'Punjab', pin: '141120', hwy: 'NH-44',
    lat: 30.8424, lng: 75.9735, hrs: '24 Hours', o24: 1, phone: '+91 161 284 5510',
    fac: ['Dhaba', 'Restrooms', 'Truck Parking', 'Air/Nitrogen'], rating: 4.1, rcount: 139,
    avail: 'available', verif: 'operator_reported', conf: 0.83,
    cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 97.43, diesel: 87.92, cng: 82.8 },
  },
];

export function seedCleanExpansion(db: DatabaseSync): { stationsAdded: number; reviewsAdded: number; transactionsAdded: number } {
  const nowIso = new Date().toISOString();
  const hasStation = db.prepare('SELECT id FROM fuel_stations WHERE id = ?');
  const insertStation = db.prepare(
    `INSERT INTO fuel_stations (
      id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code, highway_ref,
      latitude, longitude, operating_hours, is_open_24x7, contact_phone, facilities_json, rating_avg, rating_count,
      availability_status, verification_status, confidence_score, last_verified_at, last_availability_update, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const insertCat = db.prepare('INSERT OR IGNORE INTO station_categories (station_id, fuel_type) VALUES (?, ?)');
  const insertPrice = db.prepare(
    'INSERT INTO fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type, effective_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertCharger = db.prepare(
    'INSERT INTO ev_chargers (id, station_id, charger_label, current_type, max_power_kw, price_per_kwh, operational_status) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertConnector = db.prepare(
    'INSERT INTO charger_connectors (id, charger_id, connector_type, total_ports, available_ports, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  let stationsAdded = 0;
  for (const s of EXTRA_UNIQUE_STATIONS) {
    if (hasStation.get(s.id)) continue;
    insertStation.run(
      s.id, s.op, s.src, s.name, s.brand, s.addr, s.city, s.dist, s.state, s.pin, s.hwy,
      s.lat, s.lng, s.hrs, s.o24, s.phone, JSON.stringify(s.fac), s.rating, s.rcount,
      s.avail, s.verif, s.conf, nowIso, nowIso
    );
    for (const c of s.cats) insertCat.run(s.id, c);
    for (const [ft, pr] of Object.entries(s.prices)) {
      const unit = ft === 'ev' ? 'kWh' : ft === 'cng' || ft === 'hydrogen' ? 'kg' : 'L';
      insertPrice.run(newId(), s.id, ft, pr, unit, s.verif === 'verified_live' || s.verif === 'recently_confirmed' ? 1 : 0, s.src, nowIso);
    }
    if (s.ev) {
      for (const ch of s.ev) {
        const cid = newId();
        insertCharger.run(cid, s.id, ch.label, ch.ct, ch.kw, ch.p, ch.st);
        insertConnector.run(newId(), cid, ch.conn, ch.total, ch.avail, nowIso);
      }
    }
    stationsAdded++;
  }

  // Unique realistic reviews (only insert if missing)
  const extraReviews: [string, string, number, string][] = [
    ['st-mum-02', 'u-owner', 5, 'Fast 120kW CCS2 output at Vashi Palm Beach, clean waiting cafe.'],
    ['st-chn-02', 'u-crm', 5, 'Reliable dual CCS2 ports near Sholinganallur IT corridor.'],
    ['st-trv-01', 'u-owner', 4, 'Easy NH-66 access outside Technopark gate, low waiting time.'],
    ['st-hyd-01', 'u-fleet', 5, 'Good mixed petrol/diesel/EV turnaround near HITEC City.'],
    ['st-nsk-01', 'u-operator', 4, 'Well-lit truck bay and clean restrooms on NH-60.'],
  ];
  let reviewsAdded = 0;
  const checkFb = db.prepare(
    'SELECT id FROM customer_feedback WHERE station_id = ? AND user_id = ? AND lower(trim(comment)) = lower(trim(?))'
  );
  const insFb = db.prepare('INSERT INTO customer_feedback (id, station_id, user_id, rating, comment) VALUES (?, ?, ?, ?, ?)');
  for (const [sid, uid, rating, comment] of extraReviews) {
    if (!hasStation.get(sid)) continue;
    if (checkFb.get(sid, uid, comment)) continue;
    insFb.run(newId(), sid, uid, rating, comment);
    reviewsAdded++;
  }

  // Additional unique refueling transactions across recent months (checked by exact key)
  const extraTx: [string, string, string, string, number, string, number, number, string, string][] = [
    ['u-owner', 'v-h2-1', 'st-del-02', 'hydrogen', 4.2, 'kg', 520.0, 6080, '2026-12-09T10:30:00Z', '2026-12'],
    ['u-owner', 'v-cng-1', 'st-blr-05', 'cng', 10.5, 'kg', 85.5, 40820, '2026-11-22T15:10:00Z', '2026-11'],
    ['u-fleet', 'fv-2', 'st-ixm-01', 'diesel', 120.0, 'L', 88.42, 47600, '2026-11-18T07:05:00Z', '2026-11'],
    ['u-fleet2', 'fv-6', 'st-nsk-01', 'cng', 52.0, 'kg', 86.2, 40120, '2026-12-12T13:45:00Z', '2026-12'],
  ];
  let transactionsAdded = 0;
  const checkTx = db.prepare(
    'SELECT id FROM refueling_transactions WHERE user_id = ? AND vehicle_id = ? AND purchased_at = ?'
  );
  const insTx = db.prepare(
    `INSERT INTO refueling_transactions (id, user_id, vehicle_id, station_id, fuel_type, quantity, unit, price_per_unit, total_amount_inr, odometer_km, source, purchased_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`
  );
  const insExp = db.prepare(
    `INSERT INTO fuel_expenses (id, transaction_id, user_id, vehicle_id, fleet_org_id, category, amount_inr, expense_month, notes, created_at)
     VALUES (?, ?, ?, ?, ?, 'fuel', ?, ?, ?, ?)`
  );
  for (const [uid, vid, sid, ft, qty, unit, price, odo, dt, month] of extraTx) {
    if (!hasStation.get(sid)) continue;
    if (checkTx.get(uid, vid, dt)) continue;
    const txId = newId();
    const total = Math.round(qty * price * 100) / 100;
    const fOrg = uid === 'u-fleet' ? 'org-deccan-001' : uid === 'u-fleet2' ? 'org-sahyadri-002' : null;
    insTx.run(txId, uid, vid, sid, ft, qty, unit, price, total, odo, dt);
    insExp.run(newId(), txId, uid, vid, fOrg, total, month, `${ft.toUpperCase()} refill (${qty} ${unit})`, dt);
    transactionsAdded++;
  }

  return { stationsAdded, reviewsAdded, transactionsAdded };
}
