import { DatabaseSync } from 'node:sqlite';
import { hashPassword, newId } from '../utils/crypto.js';
import { seedCleanExpansion } from './seedExpansion.js';

export function seedIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number };
  if (existing.c > 0) return;

  const insertRole = db.prepare(
    'INSERT INTO roles (id, slug, name, description) VALUES (?, ?, ?, ?)'
  );
  const roleIds: Record<string, string> = {};
  const roles = [
    ['super_admin', 'Super Administrator', 'Full platform control including RBAC and AI settings'],
    ['company_admin', 'Company Administrator', 'Platform operations, station verification and analytics'],
    ['crm_agent', 'CRM Support Agent', 'Customer profiles, ticket management and AI reply copilot'],
    ['station_operator', 'Station Operator', 'Manage own stations, availability, prices and EV chargers'],
    ['fleet_admin', 'Fleet Administrator', 'Manage isolated fleet organisation vehicles, drivers and expenses'],
    ['vehicle_owner', 'Vehicle Owner', 'Personal vehicles, fuel monitoring, map, routes and emergency'],
  ];
  for (const [slug, name, desc] of roles) {
    const id = newId();
    roleIds[slug] = id;
    insertRole.run(id, slug, name, desc);
  }

  // Permissions
  const insertPerm = db.prepare(
    'INSERT INTO permissions (id, slug, module, description) VALUES (?, ?, ?, ?)'
  );
  const insertRolePerm = db.prepare(
    'INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)'
  );
  const permList: [string, string, string, string[]][] = [
    ['vehicles.manage_own', 'vehicles', 'Add/edit/delete own vehicles', ['vehicle_owner', 'fleet_admin', 'company_admin', 'super_admin']],
    ['stations.read', 'stations', 'Search and view fuel stations', ['vehicle_owner', 'fleet_admin', 'station_operator', 'crm_agent', 'company_admin', 'super_admin']],
    ['stations.manage_own', 'operator', 'Update own station status and prices', ['station_operator', 'super_admin']],
    ['stations.verify', 'admin', 'Approve/reject station verification records', ['company_admin', 'super_admin']],
    ['fleet.manage_org', 'fleet', 'Manage organisation fleet vehicles and drivers', ['fleet_admin', 'super_admin']],
    ['crm.manage', 'crm', 'Manage customer records and support tickets', ['crm_agent', 'company_admin', 'super_admin']],
    ['admin.overview', 'admin', 'View company administration dashboard', ['company_admin', 'super_admin']],
    ['admin.rbac', 'admin', 'Manage roles and permissions', ['super_admin']],
    ['admin.ai_config', 'ai', 'Configure AI provider, prompts and usage limits', ['super_admin', 'company_admin']],
  ];
  for (const [slug, mod, desc, assignedRoles] of permList) {
    const pid = newId();
    insertPerm.run(pid, slug, mod, desc);
    for (const r of assignedRoles) {
      insertRolePerm.run(roleIds[r], pid);
    }
  }

  // Languages (8 Indian languages)
  const insertLang = db.prepare(
    'INSERT INTO language_preferences (code, native_name, english_name, is_enabled, rtl) VALUES (?, ?, ?, 1, 0)'
  );
  const langs = [
    ['en', 'English', 'English'],
    ['hi', 'हिन्दी', 'Hindi'],
    ['ta', 'தமிழ்', 'Tamil'],
    ['te', 'తెలుగు', 'Telugu'],
    ['kn', 'ಕನ್ನಡ', 'Kannada'],
    ['ml', 'മലയാളം', 'Malayalam'],
    ['bn', 'বাংলা', 'Bengali'],
    ['mr', 'मराठी', 'Marathi'],
  ];
  for (const [code, nativeName, engName] of langs) insertLang.run(code, nativeName, engName);

  // Fleet Organisations (2 isolated orgs to prove multi-tenant isolation)
  const org1Id = 'org-deccan-001';
  const org2Id = 'org-sahyadri-002';
  const insertOrg = db.prepare(
    'INSERT INTO fleet_organisations (id, name, gst_ref, city, state, monthly_budget_inr) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertOrg.run(org1Id, 'Deccan Logistics Pvt Ltd', '29AABCD1234E1Z5', 'Bengaluru', 'Karnataka', 450000);
  insertOrg.run(org2Id, 'Sahyadri Cold Chain LLP', '27AABCS5678F1Z2', 'Pune', 'Maharashtra', 320000);

  // Station Operators
  const op1Id = 'op-iocl-west';
  const op2Id = 'op-tatapower-ev';
  const op3Id = 'op-igl-ncr';
  const insertOp = db.prepare(
    'INSERT INTO station_operators (id, business_name, brand, contact_name, contact_email, contact_phone, license_ref, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertOp.run(op1Id, 'Western Highway Fuels Pvt Ltd', 'IndianOil', 'Rajesh Kulkarni', 'operator@fuelmap.in', '+91 98201 44510', 'MH-PESO-2024-8821', 1);
  insertOp.run(op2Id, 'VoltGrid EV Infra India', 'Tata Power EZ Charge', 'Meera Nair', 'evops@fuelmap.in', '+91 98450 22918', 'KA-EV-2025-1104', 1);
  insertOp.run(op3Id, 'Capital CNG Retail Network', 'IGL', 'Vikram Sethi', 'cngops@fuelmap.in', '+91 98110 77320', 'DL-PNG-2023-4490', 1);

  // Data Sources
  const srcGov = 'src-govt-open';
  const srcOpApi = 'src-operator-api';
  const srcEvApi = 'src-ev-network';
  const srcOpSub = 'src-operator-sub';
  const srcUser = 'src-user-report';
  const srcDemo = 'src-demo-seed';
  const insertSrc = db.prepare(
    'INSERT INTO station_data_sources (id, name, source_type, trust_weight, last_sync_at) VALUES (?, ?, ?, ?, ?)'
  );
  const nowIso = new Date().toISOString();
  insertSrc.run(srcGov, 'MoPNG Open Directory (Demo Snapshot)', 'govt_open_data', 0.85, nowIso);
  insertSrc.run(srcOpApi, 'Authorised Operator Feed (Simulated)', 'operator_api', 0.92, nowIso);
  insertSrc.run(srcEvApi, 'EV Network OCPI Adapter (Simulated)', 'ev_network_api', 0.9, nowIso);
  insertSrc.run(srcOpSub, 'Operator Portal Submissions', 'operator_submission', 0.78, nowIso);
  insertSrc.run(srcUser, 'Community Crowd Reports', 'user_report', 0.55, nowIso);
  insertSrc.run(srcDemo, 'FUELMAP Demo Reference Dataset', 'demo_seed', 0.6, nowIso);

  // Demo users (password documented in README and login screen demo selector)
  const insertUser = db.prepare(
    `INSERT INTO users (id, email, phone, password_hash, role_id, full_name, is_email_verified, is_phone_verified, fleet_org_id, operator_id)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
  );
  const insertProfile = db.prepare(
    `INSERT INTO user_profiles (user_id, preferred_language, default_city, default_state, default_lat, default_lng, location_consent)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );

  const demoPass = hashPassword('FuelMap@2026');
  const users: [string, string, string, string, string, string | null, string | null, string, string, string, number, number][] = [
    ['u-owner', 'owner@fuelmap.in', '+91 98401 12345', roleIds.vehicle_owner, 'Arjun Subramanian', null, null, 'en', 'Bengaluru', 'Karnataka', 12.9716, 77.5946],
    ['u-fleet', 'fleet@fuelmap.in', '+91 98801 23456', roleIds.fleet_admin, 'Kavitha Reddy', org1Id, null, 'en', 'Bengaluru', 'Karnataka', 12.9352, 77.6245],
    ['u-fleet2', 'sahyadri@fuelmap.in', '+91 98220 99881', roleIds.fleet_admin, 'Rohan Deshmukh', org2Id, null, 'mr', 'Pune', 'Maharashtra', 18.5204, 73.8567],
    ['u-operator', 'operator@fuelmap.in', '+91 98201 44510', roleIds.station_operator, 'Rajesh Kulkarni', null, op1Id, 'hi', 'Mumbai', 'Maharashtra', 19.076, 72.8777],
    ['u-crm', 'crm@fuelmap.in', '+91 98100 55432', roleIds.crm_agent, 'Ananya Iyer', null, null, 'ta', 'Chennai', 'Tamil Nadu', 13.0827, 80.2707],
    ['u-admin', 'admin@fuelmap.in', '+91 99000 11223', roleIds.super_admin, 'Siddharth Menon', null, null, 'en', 'Bengaluru', 'Karnataka', 12.9716, 77.5946],
  ];
  for (const [id, email, phone, rid, name, fId, oId, lang, city, state, lat, lng] of users) {
    insertUser.run(id, email, phone, demoPass, rid, name, fId, oId);
    insertProfile.run(id, lang, city, state, lat, lng);
  }

  // Personal Vehicles across ALL 5 fuel categories
  const insertVehicle = db.prepare(
    `INSERT INTO vehicles (id, owner_user_id, fleet_org_id, registration_number, manufacturer, model, vehicle_category, fuel_type, tank_or_battery_capacity, capacity_unit, avg_efficiency, manufacturing_year, current_level_pct, preferred_ev_connector, last_reading_source, odometer_km, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const insertReading = db.prepare(
    'INSERT INTO vehicle_fuel_readings (id, vehicle_id, level_pct, estimated_range_km, odometer_km, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );

  const personalVehicles: [string, string, string | null, string, string, string, string, string, number, string, number, number, number, string | null, string, number][] = [
    ['v-ev-1', 'u-owner', null, 'KA-01-MQ-4821', 'Tata Motors', 'Nexon.ev Empowered+ LR', 'suv', 'ev', 40.5, 'kWh', 7.4, 2024, 34, 'CCS2', 'telemetry', 18420],
    ['v-petrol-1', 'u-owner', null, 'TN-09-CR-7734', 'Hyundai', 'Creta SX(O) Petrol', 'suv', 'petrol', 50, 'L', 15.8, 2023, 68, null, 'manual', 24310],
    ['v-diesel-1', 'u-owner', null, 'KA-03-NT-2209', 'Mahindra', 'XUV700 AX7 Diesel', 'suv', 'diesel', 60, 'L', 14.2, 2024, 17, null, 'manual', 31800],
    ['v-cng-1', 'u-owner', null, 'MH-12-PV-9045', 'Maruti Suzuki', 'Ertiga VXi CNG', 'mpv', 'cng', 60, 'kg', 26.1, 2023, 52, null, 'estimated', 41250],
    ['v-h2-1', 'u-owner', null, 'DL-01-H2-0019', 'Toyota', 'Mirai FCEV (Pilot)', 'sedan', 'hydrogen', 5.6, 'kg', 96.0, 2025, 81, null, 'manual', 6120],
  ];
  for (const v of personalVehicles) {
    insertVehicle.run(...v);
    const estRange = Math.round(v[8] * (v[12] / 100) * v[10]);
    insertReading.run(newId(), v[0], v[12], estRange, v[15], v[14], new Date(Date.now() - 2 * 3600_000).toISOString());
    insertReading.run(newId(), v[0], Math.min(100, v[12] + 18), Math.round(v[8] * (Math.min(100, v[12] + 18) / 100) * v[10]), v[15] - 85, 'manual', new Date(Date.now() - 3 * 86400_000).toISOString());
    insertReading.run(newId(), v[0], Math.min(100, v[12] + 32), Math.round(v[8] * (Math.min(100, v[12] + 32) / 100) * v[10]), v[15] - 190, 'estimated', new Date(Date.now() - 7 * 86400_000).toISOString());
  }

  // Fleet vehicles & drivers (Org 1: Deccan Logistics, Org 2: Sahyadri Cold Chain)
  const insertDriver = db.prepare(
    'INSERT INTO drivers (id, fleet_org_id, full_name, phone, license_number, status) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertFleetVehicle = db.prepare(
    `INSERT INTO fleet_vehicles (id, fleet_org_id, vehicle_id, assigned_driver_id, department, insurance_expiry, puc_expiry, status, last_lat, last_lng, location_authorized)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertDriver.run('drv-1', org1Id, 'Mahesh Gowda', '+91 99012 34561', 'KA01 20180044123', 'active');
  insertDriver.run('drv-2', org1Id, 'Suresh Babu', '+91 99012 34562', 'KA03 20190022987', 'active');
  insertDriver.run('drv-3', org1Id, 'Prakash Nair', '+91 99012 34563', 'KA05 20200077611', 'active');
  insertDriver.run('drv-4', org2Id, 'Ganesh Shinde', '+91 98230 11224', 'MH12 20170088112', 'active');

  const fleetDefs: [string, string, string, string, string, string, string, number, number, number, number, number, string, string, number, number][] = [
    ['fv-1', org1Id, 'u-fleet', 'KA-51-AF-9102', 'Tata Motors', 'Ace EV Cargo', 'commercial', 21.3, 6.8, 2024, 62, 1, 'drv-1', 'Last Mile BLR', 12.9121, 77.6446],
    ['fv-2', org1Id, 'u-fleet', 'KA-51-AF-9108', 'Ashok Leyland', 'Ecomet 1615 HE', 'commercial', 185, 5.2, 2023, 28, 1, 'drv-2', 'NH-44 Linehaul', 13.3409, 77.101],
    ['fv-3', org1Id, 'u-fleet', 'KA-01-AG-4410', 'Tata Motors', 'Prima G.35K CNG', 'commercial', 140, 3.4, 2024, 15, 1, 'drv-3', 'Hosur Industrial', 12.7409, 77.8253],
    ['fv-4', org1Id, 'u-fleet', 'KA-04-AG-7721', 'Mahindra', 'Bolero Pik-Up Diesel', 'commercial', 57, 13.1, 2022, 84, 1, 'drv-1', 'Mysuru Corridor', 12.5218, 76.8951],
    ['fv-5', org2Id, 'u-fleet2', 'MH-14-HG-2201', 'BharatBenz', '1617R Reefer Diesel', 'commercial', 215, 4.6, 2023, 47, 1, 'drv-4', 'Pune-Mumbai Cold', 18.7557, 73.4091],
    ['fv-6', org2Id, 'u-fleet2', 'MH-14-HG-2214', 'Eicher', 'Pro 2059XP CNG', 'commercial', 90, 7.5, 2024, 71, 1, 'drv-4', 'Nashik Agro', 19.2183, 73.9781],
  ];
  for (const fd of fleetDefs) {
    const unit = fd[7] === 21.3 ? 'kWh' : fd[7] === 140 || fd[7] === 90 ? 'kg' : 'L';
    const ft = unit === 'kWh' ? 'ev' : unit === 'kg' ? 'cng' : 'diesel';
    insertVehicle.run(fd[0], fd[2], fd[1], fd[3], fd[4], fd[5], fd[6], ft, fd[7], unit, fd[8], fd[9], fd[10], unit === 'kWh' ? 'CCS2' : null, 'telemetry', 48200);
    insertFleetVehicle.run(newId(), fd[1], fd[0], fd[12], fd[13], '2027-06-30', '2027-03-15', 'active', fd[14], fd[15], 1);
  }

  // India-wide Fuel Stations (34 diverse realistic stations across metros & highways)
  const insertStation = db.prepare(
    `INSERT INTO fuel_stations (
      id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code, highway_ref,
      latitude, longitude, operating_hours, is_open_24x7, contact_phone, facilities_json, rating_avg, rating_count,
      availability_status, verification_status, confidence_score, last_verified_at, last_availability_update, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const insertCat = db.prepare('INSERT INTO station_categories (station_id, fuel_type) VALUES (?, ?)');
  const insertPrice = db.prepare(
    'INSERT INTO fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type, effective_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertCharger = db.prepare(
    'INSERT INTO ev_chargers (id, station_id, charger_label, current_type, max_power_kw, price_per_kwh, operational_status) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertConnector = db.prepare(
    'INSERT INTO charger_connectors (id, charger_id, connector_type, total_ports, available_ports, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

  interface SeedStation {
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
    verAt: string | null;
    updAt: string | null;
    cats: string[];
    prices: Record<string, number>;
    ev?: { label: string; ct: 'AC' | 'DC'; kw: number; p: number; st: string; conn: string; total: number; avail: number }[];
  }

  const stations: SeedStation[] = [
    // BENGALURU & NH-44 / NH-48
    {
      id: 'st-blr-01', op: op1Id, src: srcOpApi, name: 'IndianOil COCO MG Road Hub', brand: 'IndianOil',
      addr: 'MG Road, near Trinity Circle', city: 'Bengaluru', dist: 'Bengaluru Urban', state: 'Karnataka', pin: '560001', hwy: 'NH-44',
      lat: 12.9734, lng: 77.6199, hrs: '24 Hours', o24: 1, phone: '+91 80 2558 1120',
      fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards', 'Drinking Water'], rating: 4.4, rcount: 184,
      avail: 'available', verif: 'verified_live', conf: 0.94, verAt: minsAgo(14), updAt: minsAgo(14),
      cats: ['petrol', 'diesel'], prices: { petrol: 102.86, diesel: 88.94 },
    },
    {
      id: 'st-blr-02', op: op2Id, src: srcEvApi, name: 'Tata Power EZ Charge — Indiranagar 100ft', brand: 'Tata Power EZ Charge',
      addr: '100 Feet Road, HAL 2nd Stage', city: 'Bengaluru', dist: 'Bengaluru Urban', state: 'Karnataka', pin: '560038', hwy: null,
      lat: 12.9719, lng: 77.6412, hrs: '24 Hours', o24: 1, phone: '+91 80 4122 8890',
      fac: ['Cafe', 'Waiting Lounge', 'Restrooms', 'Wi-Fi', 'UPI/Cards'], rating: 4.6, rcount: 242,
      avail: 'available', verif: 'verified_live', conf: 0.96, verAt: minsAgo(6), updAt: minsAgo(6),
      cats: ['ev'], prices: { ev: 18.5 },
      ev: [
        { label: 'DC Fast #1', ct: 'DC', kw: 60, p: 18.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 },
        { label: 'AC Type2 #2', ct: 'AC', kw: 22, p: 14.0, st: 'available', conn: 'Type2', total: 2, avail: 1 },
      ],
    },
    {
      id: 'st-blr-03', op: op2Id, src: srcEvApi, name: 'Zeon Charging — Electronic City Toll', brand: 'Zeon Charging',
      addr: 'Hosur Road, Phase 1 Elevated Toll Plaza', city: 'Bengaluru', dist: 'Bengaluru Urban', state: 'Karnataka', pin: '560100', hwy: 'NH-44',
      lat: 12.8456, lng: 77.6603, hrs: '24 Hours', o24: 1, phone: '+91 80 4899 3021',
      fac: ['Food Court', 'Restrooms', 'Parking', 'UPI/Cards'], rating: 4.5, rcount: 198,
      avail: 'limited', verif: 'recently_confirmed', conf: 0.88, verAt: minsAgo(48), updAt: minsAgo(25),
      cats: ['ev'], prices: { ev: 21.0 },
      ev: [{ label: 'Hypercharger 120kW', ct: 'DC', kw: 120, p: 21.0, st: 'limited', conn: 'CCS2', total: 2, avail: 1 }],
    },
    {
      id: 'st-blr-04', op: null, src: srcOpSub, name: 'GAIL Gas CNG — Whitefield ITPL', brand: 'GAIL Gas',
      addr: 'Whitefield Main Rd, Near Hope Farm', city: 'Bengaluru', dist: 'Bengaluru Urban', state: 'Karnataka', pin: '560066', hwy: null,
      lat: 12.985, lng: 77.7366, hrs: '06:00 – 23:00', o24: 0, phone: '+91 80 2845 7711',
      fac: ['Air/Nitrogen', 'UPI/Cards', 'Drinking Water'], rating: 3.9, rcount: 91,
      avail: 'limited', verif: 'operator_reported', conf: 0.76, verAt: hoursAgo(4), updAt: hoursAgo(2),
      cats: ['petrol', 'cng'], prices: { petrol: 102.92, cng: 85.0 },
    },
    {
      id: 'st-blr-05', op: null, src: srcUser, name: 'BPCL Highway Service — Nelamangala', brand: 'BPCL',
      addr: 'Tumakuru Road, NH-48 Junction', city: 'Nelamangala', dist: 'Bengaluru Rural', state: 'Karnataka', pin: '562123', hwy: 'NH-48',
      lat: 13.0991, lng: 77.3917, hrs: '24 Hours', o24: 1, phone: '+91 80 2772 3109',
      fac: ['Truck Parking', 'Restrooms', 'Dhaba', 'Air/Nitrogen'], rating: 4.1, rcount: 112,
      avail: 'available', verif: 'recently_confirmed', conf: 0.81, verAt: hoursAgo(3), updAt: hoursAgo(3),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 102.95, diesel: 89.02, cng: 85.5 },
    },
    // Stale station record preserved to demonstrate data freshness badges
    {
      id: 'st-blr-06', op: null, src: srcDemo, name: 'HPCL Service Point — Yelahanka Bypass', brand: 'HPCL',
      addr: 'Bellary Road, Near Kogilu Cross', city: 'Bengaluru', dist: 'Bengaluru Urban', state: 'Karnataka', pin: '560064', hwy: 'NH-44',
      lat: 13.0968, lng: 77.5994, hrs: '06:00 – 22:30', o24: 0, phone: '+91 80 2856 0041',
      fac: ['Air/Nitrogen'], rating: 3.7, rcount: 45,
      avail: 'unknown', verif: 'stale', conf: 0.31, verAt: daysAgo(19), updAt: daysAgo(19),
      cats: ['petrol', 'diesel'], prices: { petrol: 102.86, diesel: 88.94 },
    },
    {
      id: 'st-mys-01', op: op2Id, src: srcEvApi, name: 'Tata Power EZ Charge — Mysuru Expressway', brand: 'Tata Power EZ Charge',
      addr: 'NH-275, Ramanagara Wayside Amenity', city: 'Ramanagara', dist: 'Ramanagara', state: 'Karnataka', pin: '562159', hwy: 'NH-275',
      lat: 12.7209, lng: 77.2799, hrs: '24 Hours', o24: 1, phone: '+91 80 2727 4412',
      fac: ['Food Court', 'Restrooms', 'Parking'], rating: 4.3, rcount: 87,
      avail: 'available', verif: 'verified_live', conf: 0.92, verAt: minsAgo(22), updAt: minsAgo(22),
      cats: ['ev', 'petrol', 'diesel'], prices: { ev: 19.0, petrol: 103.1, diesel: 89.2 },
      ev: [{ label: 'DC 60kW Express', ct: 'DC', kw: 60, p: 19.0, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },

    // MUMBAI, NAVI MUMBAI & PUNE (NH-48 / Expressway)
    {
      id: 'st-mum-01', op: op1Id, src: srcOpApi, name: 'IndianOil Bandra Kurla Express', brand: 'IndianOil',
      addr: 'BKC Main Avenue, Bandra East', city: 'Mumbai', dist: 'Mumbai Suburban', state: 'Maharashtra', pin: '400051', hwy: null,
      lat: 19.0653, lng: 72.8687, hrs: '24 Hours', o24: 1, phone: '+91 22 2659 4410',
      fac: ['Air/Nitrogen', 'Restrooms', 'Convenience Store', 'UPI/Cards'], rating: 4.5, rcount: 312,
      avail: 'available', verif: 'verified_live', conf: 0.95, verAt: minsAgo(10), updAt: minsAgo(10),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 103.44, diesel: 89.97, cng: 77.0 },
    },
    {
      id: 'st-mum-02', op: op2Id, src: srcEvApi, name: 'Jio-bp pulse — Vashi Palm Beach', brand: 'Jio-bp pulse',
      addr: 'Palm Beach Road, Sector 19D, Vashi', city: 'Navi Mumbai', dist: 'Thane', state: 'Maharashtra', pin: '400703', hwy: 'NH-48',
      lat: 19.0771, lng: 72.9986, hrs: '24 Hours', o24: 1, phone: '+91 22 2789 5511',
      fac: ['Cafe', 'Restrooms', 'Wi-Fi', 'UPI/Cards'], rating: 4.7, rcount: 215,
      avail: 'available', verif: 'verified_live', conf: 0.95, verAt: minsAgo(8), updAt: minsAgo(8),
      cats: ['ev', 'petrol', 'diesel'], prices: { ev: 17.9, petrol: 103.4, diesel: 89.92 },
      ev: [
        { label: 'Pulse DC 120kW', ct: 'DC', kw: 120, p: 17.9, st: 'available', conn: 'CCS2', total: 4, avail: 3 },
        { label: 'Pulse AC 22kW', ct: 'AC', kw: 22, p: 13.5, st: 'available', conn: 'Type2', total: 2, avail: 2 },
      ],
    },
    {
      id: 'st-mum-03', op: op1Id, src: srcOpSub, name: 'Mahanagar Gas CNG — Khalapur Food Mall', brand: 'MGL',
      addr: 'Mumbai–Pune Expressway, KM 42', city: 'Khalapur', dist: 'Raigad', state: 'Maharashtra', pin: '410202', hwy: 'Mumbai-Pune Exp',
      lat: 18.8136, lng: 73.2859, hrs: '24 Hours', o24: 1, phone: '+91 2192 274 301',
      fac: ['Food Court', 'Restrooms', 'Parking', 'EV Charging'], rating: 4.3, rcount: 428,
      avail: 'available', verif: 'recently_confirmed', conf: 0.89, verAt: minsAgo(35), updAt: minsAgo(35),
      cats: ['petrol', 'diesel', 'cng', 'ev'], prices: { petrol: 103.55, diesel: 90.05, cng: 77.0, ev: 20.0 },
      ev: [{ label: 'Expressway DC 60kW', ct: 'DC', kw: 60, p: 20.0, st: 'available', conn: 'CCS2', total: 2, avail: 1 }],
    },
    {
      id: 'st-pun-01', op: op2Id, src: srcEvApi, name: 'Tata Power EV — Hinjawadi Phase 2', brand: 'Tata Power EZ Charge',
      addr: 'Rajiv Gandhi Infotech Park, Phase 2', city: 'Pune', dist: 'Pune', state: 'Maharashtra', pin: '411057', hwy: 'NH-48',
      lat: 18.5913, lng: 73.7389, hrs: '24 Hours', o24: 1, phone: '+91 20 6721 9088',
      fac: ['Lounge', 'Restrooms', 'Security', 'UPI/Cards'], rating: 4.4, rcount: 164,
      avail: 'limited', verif: 'verified_live', conf: 0.91, verAt: minsAgo(18), updAt: minsAgo(18),
      cats: ['ev'], prices: { ev: 18.0 },
      ev: [{ label: 'DC Fast 60kW', ct: 'DC', kw: 60, p: 18.0, st: 'limited', conn: 'CCS2', total: 2, avail: 1 }],
    },
    {
      id: 'st-pun-02', op: null, src: srcGov, name: 'HPCL Auto Care — Wakad Bypass', brand: 'HPCL',
      addr: 'Mumbai–Bengaluru Highway, Wakad', city: 'Pune', dist: 'Pune', state: 'Maharashtra', pin: '411057', hwy: 'NH-48',
      lat: 18.5987, lng: 73.7684, hrs: '24 Hours', o24: 1, phone: '+91 20 2727 8911',
      fac: ['Air/Nitrogen', 'Restrooms', 'Service Bay', 'UPI/Cards'], rating: 4.2, rcount: 149,
      avail: 'available', verif: 'operator_reported', conf: 0.84, verAt: hoursAgo(2), updAt: hoursAgo(2),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 103.89, diesel: 90.42, cng: 86.0 },
    },

    // DELHI NCR, GURUGRAM, FARIDABAD (incl. Hydrogen Pilot!)
    {
      id: 'st-del-01', op: op3Id, src: srcOpApi, name: 'IGL CNG & Petrol Hub — Connaught Place', brand: 'IGL',
      addr: 'Baba Kharak Singh Marg, CP', city: 'New Delhi', dist: 'New Delhi', state: 'Delhi', pin: '110001', hwy: null,
      lat: 28.6289, lng: 77.2111, hrs: '24 Hours', o24: 1, phone: '+91 11 2334 7810',
      fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 4.2, rcount: 274,
      avail: 'available', verif: 'verified_live', conf: 0.93, verAt: minsAgo(11), updAt: minsAgo(11),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 94.72, diesel: 87.62, cng: 75.09 },
    },
    {
      id: 'st-del-02', op: null, src: srcGov, name: 'IndianOil R&D Hydrogen Dispensing Pilot', brand: 'IndianOil',
      addr: 'Sector 13, Faridabad (Demo Pilot Station)', city: 'Faridabad', dist: 'Faridabad', state: 'Haryana', pin: '121007', hwy: 'NH-19',
      lat: 28.3974, lng: 77.3198, hrs: '09:00 – 18:00 (Appointment)', o24: 0, phone: '+91 129 229 4501',
      fac: ['Safety Desk', 'Pilot Fleet Bay', 'Authorised Entry'], rating: 4.8, rcount: 19,
      avail: 'available', verif: 'recently_confirmed', conf: 0.87, verAt: hoursAgo(6), updAt: hoursAgo(6),
      cats: ['hydrogen'], prices: { hydrogen: 520.0 },
    },
    {
      id: 'st-del-03', op: op2Id, src: srcEvApi, name: 'Statiq EV Hub — CyberHub Gurugram', brand: 'Statiq',
      addr: 'DLF Cyber City, NH-48 Service Lane', city: 'Gurugram', dist: 'Gurugram', state: 'Haryana', pin: '122002', hwy: 'NH-48',
      lat: 28.4949, lng: 77.0895, hrs: '24 Hours', o24: 1, phone: '+91 124 410 9932',
      fac: ['Food Court', 'Restrooms', 'Valet', 'Wi-Fi'], rating: 4.6, rcount: 206,
      avail: 'available', verif: 'verified_live', conf: 0.94, verAt: minsAgo(9), updAt: minsAgo(9),
      cats: ['ev'], prices: { ev: 16.5 },
      ev: [
        { label: 'Statiq DC 120kW', ct: 'DC', kw: 120, p: 16.5, st: 'available', conn: 'CCS2', total: 4, avail: 2 },
        { label: 'CHAdeMO 50kW', ct: 'DC', kw: 50, p: 17.5, st: 'available', conn: 'CHAdeMO', total: 1, avail: 1 },
      ],
    },
    {
      id: 'st-del-04', op: op3Id, src: srcOpSub, name: 'IGL CNG Mega Station — Noida Expressway', brand: 'IGL',
      addr: 'Sector 132, Noida–Greater Noida Expressway', city: 'Noida', dist: 'Gautam Buddha Nagar', state: 'Uttar Pradesh', pin: '201304', hwy: 'Yamuna Exp',
      lat: 28.5112, lng: 77.3761, hrs: '24 Hours', o24: 1, phone: '+91 120 432 8810',
      fac: ['Air/Nitrogen', 'Waiting Area', 'UPI/Cards'], rating: 4.0, rcount: 138,
      avail: 'unavailable', verif: 'operator_reported', conf: 0.85, verAt: minsAgo(40), updAt: minsAgo(40),
      cats: ['cng'], prices: { cng: 79.7 },
    },

    // CHENNAI, COIMBATORE, MADURAI (Tamil Nadu)
    {
      id: 'st-chn-01', op: op1Id, src: srcOpApi, name: 'IndianOil COCO Anna Salai', brand: 'IndianOil',
      addr: 'Anna Salai, Teynampet', city: 'Chennai', dist: 'Chennai', state: 'Tamil Nadu', pin: '600018', hwy: 'NH-45',
      lat: 13.0418, lng: 80.2496, hrs: '24 Hours', o24: 1, phone: '+91 44 2434 1122',
      fac: ['Air/Nitrogen', 'Restrooms', 'Drinking Water', 'UPI/Cards'], rating: 4.4, rcount: 230,
      avail: 'available', verif: 'verified_live', conf: 0.94, verAt: minsAgo(12), updAt: minsAgo(12),
      cats: ['petrol', 'diesel'], prices: { petrol: 100.75, diesel: 92.34 },
    },
    {
      id: 'st-chn-02', op: op2Id, src: srcEvApi, name: 'Zeon Charging — OMR Sholinganallur', brand: 'Zeon Charging',
      addr: 'Old Mahabalipuram Road, Elcot Ave', city: 'Chennai', dist: 'Chennai', state: 'Tamil Nadu', pin: '600119', hwy: null,
      lat: 12.901, lng: 80.2279, hrs: '24 Hours', o24: 1, phone: '+91 44 4012 7788',
      fac: ['Cafe', 'Restrooms', 'Parking', 'UPI/Cards'], rating: 4.6, rcount: 158,
      avail: 'available', verif: 'verified_live', conf: 0.95, verAt: minsAgo(7), updAt: minsAgo(7),
      cats: ['ev'], prices: { ev: 19.5 },
      ev: [{ label: 'DC 60kW Dual', ct: 'DC', kw: 60, p: 19.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-chn-03', op: null, src: srcGov, name: 'AG&P Pratham CNG — Poonamallee Bypass', brand: 'AG&P Pratham',
      addr: 'Chennai–Bengaluru NH-48, Poonamallee', city: 'Chennai', dist: 'Tiruvallur', state: 'Tamil Nadu', pin: '600056', hwy: 'NH-48',
      lat: 13.0473, lng: 80.0945, hrs: '06:00 – 22:00', o24: 0, phone: '+91 44 2627 3399',
      fac: ['Air/Nitrogen', 'UPI/Cards'], rating: 4.0, rcount: 66,
      avail: 'available', verif: 'recently_confirmed', conf: 0.8, verAt: hoursAgo(5), updAt: hoursAgo(5),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 100.82, diesel: 92.41, cng: 89.5 },
    },
    {
      id: 'st-cbe-01', op: op2Id, src: srcEvApi, name: 'BPCL eDrive — Avinashi Road Coimbatore', brand: 'BPCL',
      addr: 'Avinashi Road, Peelamedu', city: 'Coimbatore', dist: 'Coimbatore', state: 'Tamil Nadu', pin: '641004', hwy: 'NH-544',
      lat: 11.0285, lng: 77.0029, hrs: '24 Hours', o24: 1, phone: '+91 422 257 6610',
      fac: ['Cafe', 'Restrooms', 'Air/Nitrogen', 'UPI/Cards'], rating: 4.5, rcount: 134,
      avail: 'available', verif: 'recently_confirmed', conf: 0.89, verAt: minsAgo(30), updAt: minsAgo(30),
      cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 101.24, diesel: 92.81, ev: 17.5 },
      ev: [{ label: 'BPCL DC 30kW', ct: 'DC', kw: 30, p: 17.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-mdu-01', op: null, src: srcGov, name: 'IOCL Madurai Ring Road Plaza', brand: 'IndianOil',
      addr: 'NH-44 Bypass, Mattuthavani', city: 'Madurai', dist: 'Madurai', state: 'Tamil Nadu', pin: '625007', hwy: 'NH-44',
      lat: 9.951, lng: 78.156, hrs: '24 Hours', o24: 1, phone: '+91 452 258 4410',
      fac: ['Restrooms', 'Dhaba', 'Truck Parking', 'Air/Nitrogen'], rating: 4.1, rcount: 93,
      avail: 'available', verif: 'operator_reported', conf: 0.82, verAt: hoursAgo(3), updAt: hoursAgo(3),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 101.35, diesel: 92.92, cng: 90.0 },
    },

    // HYDERABAD, KOCHI, KOLKATA, AHMEDABAD, JAIPUR, CHANDIGARH, LUCKNOW, NAGPUR
    {
      id: 'st-hyd-01', op: op1Id, src: srcOpApi, name: 'HPCL Fuel & EV — HITEC City', brand: 'HPCL',
      addr: 'Madhapur Main Rd, Near Cyber Towers', city: 'Hyderabad', dist: 'Rangareddy', state: 'Telangana', pin: '500081', hwy: null,
      lat: 17.4486, lng: 78.3908, hrs: '24 Hours', o24: 1, phone: '+91 40 2311 4509',
      fac: ['Restrooms', 'Cafe', 'UPI/Cards', 'Air/Nitrogen'], rating: 4.5, rcount: 210,
      avail: 'available', verif: 'verified_live', conf: 0.93, verAt: minsAgo(15), updAt: minsAgo(15),
      cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 107.41, diesel: 95.65, ev: 18.2 },
      ev: [{ label: 'HP eCharge 60kW', ct: 'DC', kw: 60, p: 18.2, st: 'available', conn: 'CCS2', total: 2, avail: 1 }],
    },
    {
      id: 'st-hyd-02', op: null, src: srcGov, name: 'Bhagyanagar Gas CNG — Shamshabad ORR', brand: 'BGL',
      addr: 'Outer Ring Road Exit 16, Airport Rd', city: 'Hyderabad', dist: 'Rangareddy', state: 'Telangana', pin: '501218', hwy: 'NH-44',
      lat: 17.2403, lng: 78.4294, hrs: '24 Hours', o24: 1, phone: '+91 40 2400 8822',
      fac: ['Parking', 'Restrooms', 'UPI/Cards'], rating: 4.2, rcount: 108,
      avail: 'available', verif: 'recently_confirmed', conf: 0.86, verAt: hoursAgo(1), updAt: hoursAgo(1),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 107.41, diesel: 95.65, cng: 95.0 },
    },
    {
      id: 'st-koc-01', op: op2Id, src: srcEvApi, name: 'KSEB / Tata EV Station — Edappally', brand: 'Tata Power EZ Charge',
      addr: 'NH-66 Bypass, Near Lulu Junction', city: 'Kochi', dist: 'Ernakulam', state: 'Kerala', pin: '682024', hwy: 'NH-66',
      lat: 10.0261, lng: 76.3085, hrs: '24 Hours', o24: 1, phone: '+91 484 254 9001',
      fac: ['Restrooms', 'Shopping Access', 'UPI/Cards'], rating: 4.4, rcount: 176,
      avail: 'available', verif: 'verified_live', conf: 0.92, verAt: minsAgo(20), updAt: minsAgo(20),
      cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 105.7, diesel: 94.68, ev: 16.0 },
      ev: [{ label: 'KSEB/Tata 60kW', ct: 'DC', kw: 60, p: 16.0, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-kol-01', op: op1Id, src: srcOpApi, name: 'BPCL Park Street Mobility Point', brand: 'BPCL',
      addr: 'Park Street Crossing, AJC Bose Rd', city: 'Kolkata', dist: 'Kolkata', state: 'West Bengal', pin: '700016', hwy: 'NH-16',
      lat: 22.5488, lng: 88.3536, hrs: '24 Hours', o24: 1, phone: '+91 33 2229 4410',
      fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 4.3, rcount: 194,
      avail: 'available', verif: 'recently_confirmed', conf: 0.88, verAt: minsAgo(45), updAt: minsAgo(45),
      cats: ['petrol', 'diesel', 'cng', 'ev'], prices: { petrol: 104.95, diesel: 91.76, cng: 85.2, ev: 17.0 },
      ev: [{ label: 'AC/DC Combo', ct: 'DC', kw: 30, p: 17.0, st: 'available', conn: 'BharatDC001', total: 2, avail: 1 }],
    },
    {
      id: 'st-amd-01', op: null, src: srcGov, name: 'Adani Total Gas & Fuel — SG Highway', brand: 'Adani Total Gas',
      addr: 'Sarkhej–Gandhinagar Highway, Prahlad Nagar', city: 'Ahmedabad', dist: 'Ahmedabad', state: 'Gujarat', pin: '380015', hwy: 'NH-147',
      lat: 23.012, lng: 72.5078, hrs: '24 Hours', o24: 1, phone: '+91 79 2692 7701',
      fac: ['Air/Nitrogen', 'Restrooms', 'Cafe', 'UPI/Cards'], rating: 4.5, rcount: 264,
      avail: 'available', verif: 'verified_live', conf: 0.94, verAt: minsAgo(16), updAt: minsAgo(16),
      cats: ['petrol', 'diesel', 'cng', 'ev'], prices: { petrol: 94.65, diesel: 90.32, cng: 76.25, ev: 15.8 },
      ev: [{ label: 'Total EV 60kW', ct: 'DC', kw: 60, p: 15.8, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-jai-01', op: null, src: srcGov, name: 'IOCL Green Energy Corridor — Jaipur NH-48', brand: 'IndianOil',
      addr: 'Ajmer Road, Bagru Highway Plaza', city: 'Jaipur', dist: 'Jaipur', state: 'Rajasthan', pin: '303007', hwy: 'NH-48',
      lat: 26.829, lng: 75.562, hrs: '24 Hours', o24: 1, phone: '+91 141 286 3301',
      fac: ['Dhaba', 'Restrooms', 'Truck Parking', 'Air/Nitrogen'], rating: 4.2, rcount: 142,
      avail: 'available', verif: 'operator_reported', conf: 0.83, verAt: hoursAgo(2), updAt: hoursAgo(2),
      cats: ['petrol', 'diesel', 'cng', 'hydrogen'], prices: { petrol: 104.88, diesel: 90.36, cng: 89.0, hydrogen: 540.0 },
    },
    {
      id: 'st-chd-01', op: op2Id, src: srcEvApi, name: 'Tata Power EV — Sector 17 Chandigarh', brand: 'Tata Power EZ Charge',
      addr: 'Madhya Marg, Sector 17', city: 'Chandigarh', dist: 'Chandigarh', state: 'Chandigarh', pin: '160017', hwy: null,
      lat: 30.741, lng: 76.783, hrs: '24 Hours', o24: 1, phone: '+91 172 270 1122',
      fac: ['Parking', 'Restrooms', 'UPI/Cards'], rating: 4.4, rcount: 118,
      avail: 'available', verif: 'verified_live', conf: 0.91, verAt: minsAgo(25), updAt: minsAgo(25),
      cats: ['petrol', 'diesel', 'ev'], prices: { petrol: 94.24, diesel: 82.4, ev: 15.5 },
      ev: [{ label: 'DC 60kW', ct: 'DC', kw: 60, p: 15.5, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-lko-01', op: null, src: srcOpSub, name: 'Green Gas CNG — Gomti Nagar', brand: 'Green Gas',
      addr: 'Shaheed Path, Vibhuti Khand', city: 'Lucknow', dist: 'Lucknow', state: 'Uttar Pradesh', pin: '226010', hwy: 'NH-27',
      lat: 26.862, lng: 81.005, hrs: '24 Hours', o24: 1, phone: '+91 522 401 2299',
      fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 4.0, rcount: 95,
      avail: 'limited', verif: 'operator_reported', conf: 0.79, verAt: hoursAgo(4), updAt: hoursAgo(2),
      cats: ['petrol', 'diesel', 'cng'], prices: { petrol: 94.65, diesel: 87.76, cng: 92.0 },
    },
    {
      id: 'st-nag-01', op: null, src: srcGov, name: 'BPCL Zero Mile Highway Plaza — Nagpur', brand: 'BPCL',
      addr: 'Wardha Road, NH-44 Interchange', city: 'Nagpur', dist: 'Nagpur', state: 'Maharashtra', pin: '440015', hwy: 'NH-44',
      lat: 21.1066, lng: 79.0642, hrs: '24 Hours', o24: 1, phone: '+91 712 228 4501',
      fac: ['Dhaba', 'Restrooms', 'Truck Parking', 'Air/Nitrogen', 'UPI/Cards'], rating: 4.3, rcount: 156,
      avail: 'available', verif: 'recently_confirmed', conf: 0.87, verAt: hoursAgo(1), updAt: hoursAgo(1),
      cats: ['petrol', 'diesel', 'cng', 'ev'], prices: { petrol: 103.98, diesel: 90.52, cng: 89.2, ev: 18.0 },
      ev: [{ label: 'NH-44 Fast 60kW', ct: 'DC', kw: 60, p: 18.0, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
    {
      id: 'st-guw-01', op: null, src: srcGov, name: 'IOCL Brahmaputra Corridor — Guwahati', brand: 'IndianOil',
      addr: 'GS Road, Khanapara NH-27', city: 'Guwahati', dist: 'Kamrup Metro', state: 'Assam', pin: '781022', hwy: 'NH-27',
      lat: 26.118, lng: 91.816, hrs: '24 Hours', o24: 1, phone: '+91 361 236 1122',
      fac: ['Air/Nitrogen', 'Restrooms', 'UPI/Cards'], rating: 4.2, rcount: 84,
      avail: 'available', verif: 'recently_confirmed', conf: 0.82, verAt: hoursAgo(5), updAt: hoursAgo(5),
      cats: ['petrol', 'diesel'], prices: { petrol: 98.18, diesel: 89.48 },
    },
    {
      id: 'st-vad-01', op: null, src: srcGov, name: 'Reliance Hydrogen Pilot — Jamnagar Corridor', brand: 'Jio-bp (Pilot)',
      addr: 'NH-48 Logistics Park, Vadodara (Demo)', city: 'Vadodara', dist: 'Vadodara', state: 'Gujarat', pin: '390019', hwy: 'NH-48',
      lat: 22.3072, lng: 73.1812, hrs: '08:00 – 20:00', o24: 0, phone: '+91 265 251 8890',
      fac: ['Authorised Fleet Bay', 'Safety Desk', 'Restrooms'], rating: 4.6, rcount: 14,
      avail: 'limited', verif: 'operator_reported', conf: 0.78, verAt: hoursAgo(7), updAt: hoursAgo(7),
      cats: ['hydrogen', 'ev'], prices: { hydrogen: 510.0, ev: 17.2 },
      ev: [{ label: 'Logistics DC 120kW', ct: 'DC', kw: 120, p: 17.2, st: 'available', conn: 'CCS2', total: 2, avail: 2 }],
    },
  ];

  for (const s of stations) {
    insertStation.run(
      s.id, s.op, s.src, s.name, s.brand, s.addr, s.city, s.dist, s.state, s.pin, s.hwy,
      s.lat, s.lng, s.hrs, s.o24, s.phone, JSON.stringify(s.fac), s.rating, s.rcount,
      s.avail, s.verif, s.conf, s.verAt, s.updAt
    );
    for (const c of s.cats) insertCat.run(s.id, c);
    for (const [ft, pr] of Object.entries(s.prices)) {
      const unit = ft === 'ev' ? 'kWh' : ft === 'cng' || ft === 'hydrogen' ? 'kg' : 'L';
      insertPrice.run(newId(), s.id, ft, pr, unit, s.verif === 'verified_live' || s.verif === 'recently_confirmed' ? 1 : 0, s.src, s.updAt || nowIso);
    }
    if (s.ev) {
      for (const ch of s.ev) {
        const cid = newId();
        insertCharger.run(cid, s.id, ch.label, ch.ct, ch.kw, ch.p, ch.st);
        insertConnector.run(newId(), cid, ch.conn, ch.total, ch.avail, s.updAt || nowIso);
      }
    }
  }

  // Favorites
  db.prepare('INSERT INTO favorite_stations (user_id, station_id) VALUES (?, ?)').run('u-owner', 'st-blr-02');
  db.prepare('INSERT INTO favorite_stations (user_id, station_id) VALUES (?, ?)').run('u-owner', 'st-blr-01');

  // Refueling Transactions & Expenses (last 3 months for charts)
  const insertTx = db.prepare(
    `INSERT INTO refueling_transactions (id, user_id, vehicle_id, station_id, fuel_type, quantity, unit, price_per_unit, total_amount_inr, odometer_km, source, purchased_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`
  );
  const insertExp = db.prepare(
    `INSERT INTO fuel_expenses (id, transaction_id, user_id, vehicle_id, fleet_org_id, category, amount_inr, expense_month, notes, created_at)
     VALUES (?, ?, ?, ?, ?, 'fuel', ?, ?, ?, ?)`
  );

  const txSeeds: [string, string, string | null, string, number, string, number, number, string, string][] = [
    ['u-owner', 'v-ev-1', 'st-blr-02', 'ev', 32.4, 'kWh', 18.5, 18310, '2026-12-22T09:15:00Z', '2026-12'],
    ['u-owner', 'v-ev-1', 'st-blr-03', 'ev', 28.0, 'kWh', 21.0, 18080, '2026-12-10T18:30:00Z', '2026-12'],
    ['u-owner', 'v-petrol-1', 'st-blr-01', 'petrol', 38.0, 'L', 102.86, 24210, '2026-12-18T11:20:00Z', '2026-12'],
    ['u-owner', 'v-diesel-1', 'st-blr-05', 'diesel', 44.0, 'L', 89.02, 31690, '2026-12-05T07:45:00Z', '2026-12'],
    ['u-owner', 'v-petrol-1', 'st-blr-01', 'petrol', 41.5, 'L', 102.86, 23620, '2026-11-19T16:10:00Z', '2026-11'],
    ['u-owner', 'v-ev-1', 'st-blr-02', 'ev', 35.0, 'kWh', 18.5, 17750, '2026-11-11T10:05:00Z', '2026-11'],
    ['u-owner', 'v-diesel-1', 'st-blr-01', 'diesel', 48.0, 'L', 88.94, 30980, '2026-11-02T08:15:00Z', '2026-11'],
    ['u-owner', 'v-cng-1', 'st-blr-04', 'cng', 11.2, 'kg', 85.0, 41100, '2026-12-14T19:00:00Z', '2026-12'],
    ['u-owner', 'v-petrol-1', 'st-blr-01', 'petrol', 36.0, 'L', 102.86, 23050, '2026-10-21T12:00:00Z', '2026-10'],
    ['u-owner', 'v-diesel-1', 'st-blr-05', 'diesel', 50.0, 'L', 89.02, 30200, '2026-10-08T14:30:00Z', '2026-10'],
    // Fleet org 1 expenses
    ['u-fleet', 'fv-2', 'st-blr-05', 'diesel', 142.0, 'L', 89.02, 48200, '2026-12-20T06:30:00Z', '2026-12'],
    ['u-fleet', 'fv-3', 'st-blr-04', 'cng', 68.0, 'kg', 85.0, 39100, '2026-12-18T14:15:00Z', '2026-12'],
    ['u-fleet', 'fv-1', 'st-blr-02', 'ev', 19.8, 'kWh', 18.5, 22400, '2026-12-23T20:00:00Z', '2026-12'],
    ['u-fleet', 'fv-4', 'st-blr-01', 'diesel', 49.0, 'L', 88.94, 51300, '2026-11-28T09:10:00Z', '2026-11'],
    // Fleet org 2 expenses (strictly isolated)
    ['u-fleet2', 'fv-5', 'st-pun-02', 'diesel', 160.0, 'L', 90.42, 61400, '2026-12-19T05:45:00Z', '2026-12'],
  ];
  for (const [uid, vid, sid, ft, qty, unit, price, odo, dt, month] of txSeeds) {
    const txId = newId();
    const total = Math.round(qty * price * 100) / 100;
    const fOrg = uid === 'u-fleet' ? org1Id : uid === 'u-fleet2' ? org2Id : null;
    insertTx.run(txId, uid, vid, sid, ft, qty, unit, price, total, odo, dt);
    insertExp.run(newId(), txId, uid, vid, fOrg, total, month, `${ft.toUpperCase()} refill (${qty} ${unit})`, dt);
  }

  // Saved routes
  db.prepare(
    `INSERT INTO routes_and_trips (id, user_id, vehicle_id, origin_name, origin_lat, origin_lng, dest_name, dest_lat, dest_lng, distance_km, estimated_cost_inr, is_saved)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(newId(), 'u-owner', 'v-ev-1', 'Bengaluru', 12.9716, 77.5946, 'Mysuru', 12.2958, 76.6394, 144, 360);

  // Station verification records (clean, duplicate-free)
  const insertVerif = db.prepare(
    `INSERT INTO station_verification_records (id, station_id, submitted_by_user_id, change_type, payload_json, ai_flag_reason, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertVerif.run(
    newId(), 'st-blr-04', 'u-operator', 'price_update',
    JSON.stringify({ cng_price: 85.0, availability_status: 'limited' }),
    null,
    'pending'
  );
  insertVerif.run(
    newId(), 'st-blr-06', 'u-owner', 'availability_refresh',
    JSON.stringify({ availability_status: 'unknown', note: 'Last verified over 14 days ago' }),
    'Stale availability timestamp — request operator confirmation.',
    'needs_review'
  );

  // CRM Customers & Tickets
  const c1 = 'cust-1';
  const c2 = 'cust-2';
  const c3 = 'cust-3';
  const insertCust = db.prepare(
    'INSERT INTO crm_customers (id, user_id, full_name, email, phone, segment, satisfaction_score, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertCust.run(c1, 'u-owner', 'Arjun Subramanian', 'owner@fuelmap.in', '+91 98401 12345', 'ev_early_adopter', 4.6, 'Prefers CCS2 fast chargers along BLR–MYS corridor.');
  insertCust.run(c2, 'u-fleet', 'Kavitha Reddy', 'fleet@fuelmap.in', '+91 98801 23456', 'enterprise_fleet', 4.2, 'Deccan Logistics account managing mixed EV/CNG/Diesel fleet.');
  insertCust.run(c3, null, 'Deepak Sharma', 'deepak.sharma@example.in', '+91 98112 44019', 'standard', 3.4, 'Reported stale CNG status in Noida Sector 132.');

  const insertTicket = db.prepare(
    `INSERT INTO support_tickets (id, ticket_number, customer_id, created_by_user_id, assigned_agent_id, category, priority, status, subject, description, ai_summary, ai_suggested_reply)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertTicket.run(
    newId(), 'FM-2026-1041', c1, 'u-owner', 'u-crm', 'charger_issue', 'high', 'open',
    'Connector availability mismatch at Electronic City Toll',
    'App showed 1 CCS2 port available at Zeon Electronic City, but upon arrival both ports were occupied with an ongoing session.',
    'EV driver reports real-time connector availability drift at st-blr-03 during peak hour.',
    'Thank you for flagging this availability mismatch at Zeon Electronic City Toll. We have logged a verification check with the operator and marked the status as under review. Would you like us to suggest nearby alternative CCS2 stations along Hosur Road?'
  );
  insertTicket.run(
    newId(), 'FM-2026-1042', c3, null, 'u-crm', 'data_accuracy', 'medium', 'in_progress',
    'CNG station in Noida Sector 132 showing wrong operating status',
    'IGL Noida Expressway station had maintenance shutdown for 3 hours while earlier listing still looked active.',
    'User flagged delayed downtime sync for st-del-04 (IGL Noida).',
    'Thank you for reporting the temporary maintenance at IGL Noida Expressway. Our verification team has updated the status to Unavailable based on operator reporting.'
  );
  insertTicket.run(
    newId(), 'FM-2026-1043', c2, 'u-fleet', 'u-crm', 'fleet_billing', 'low', 'resolved',
    'CSV export date range filter clarification',
    'Requested guidance on filtering monthly diesel expenses across drivers for GST filing.',
    'Fleet admin inquiry regarding monthly expense export filters.',
    'You can filter by vehicle, driver, and month directly inside Fleet > Expenses & Reports and export as CSV or printable PDF.'
  );

  // Customer feedback
  const insertFb = db.prepare(
    'INSERT INTO customer_feedback (id, station_id, user_id, rating, comment) VALUES (?, ?, ?, ?, ?)'
  );
  insertFb.run(newId(), 'st-blr-02', 'u-owner', 5, 'Clean lounge and reliable 60kW CCS2 output.');
  insertFb.run(newId(), 'st-blr-01', 'u-owner', 4, 'Quick service and accurate petrol price listed.');
  insertFb.run(newId(), 'st-mum-03', 'u-operator', 4, 'Good Expressway stop with both CNG and EV options.');

  // Notifications
  const insertNotif = db.prepare(
    'INSERT INTO notifications (id, user_id, type, title, message, channel, is_read) VALUES (?, ?, ?, ?, ?, ?, 0)'
  );
  insertNotif.run(newId(), 'u-owner', 'low_fuel', 'Low Diesel Alert — XUV700 AX7', 'Diesel level is at 17% (approx. 145 km remaining). Refueling recommended soon.', 'in_app');
  insertNotif.run(newId(), 'u-owner', 'station_update', 'Favourite Station Verified', 'Tata Power EZ Charge Indiranagar 100ft confirmed 2 CCS2 ports available.', 'in_app');
  insertNotif.run(newId(), 'u-fleet', 'fleet_alert', 'Critical CNG Level — KA-01-AG-4410', 'Prima G.35K CNG is at 15%. Assign a nearby CNG stop along Hosur Corridor.', 'in_app');

  // Default AI settings
  db.prepare(
    `INSERT INTO ai_settings (id, active_provider, active_model, system_prompt, daily_request_limit)
     VALUES ('default', 'local_tools', 'fuelmap-tool-engine-v1', ?, 5000)`
  ).run(
    'You are FUELMAP Intelligence, a concise, safety-first mobility assistant for India. Never fabricate station availability, fuel prices, distances, or live telemetry. Always cite data freshness and verification status.'
  );

  // Add expanded unique India-wide stations, reviews & refueling transactions
  seedCleanExpansion(db);

  // Initial audit log
  db.prepare(
    'INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(newId(), 'u-admin', 'system.seed', 'database', 'fuelmap_india', JSON.stringify({ is_demo: true, duplicate_free: true }));
}
