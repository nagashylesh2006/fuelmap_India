-- =====================================================================
-- FUELMAP INDIA — 003: Complete Duplicate-Free Seed Data (Supabase)
-- =====================================================================
-- Covers ALL 44 unique India-wide stations (Petrol, Diesel, EV, CNG,
-- Hydrogen) across metros, tier-2 hubs & national highways, plus roles,
-- permissions, 8 languages, fleet orgs, operators, data sources, EV
-- chargers/connectors, AI settings, verification records & CRM demos.
--
-- Note on demo user passwords:
-- To create/sync user login accounts with valid Node `scrypt` password
-- hashes for `FuelMap@2026`, run from the project root once
-- SUPABASE_SERVICE_ROLE_KEY is set in .env:
--   npm --prefix server run supabase:push-demo
--
-- Fully idempotent (`ON CONFLICT DO NOTHING`): safe to run repeatedly.
-- =====================================================================

BEGIN;

-- 1. Roles
INSERT INTO public.roles (id, slug, name, description) VALUES
  ('role-super-admin',   'super_admin',      'Super Administrator',   'Full platform control including RBAC and AI settings'),
  ('role-company-admin', 'company_admin',    'Company Administrator', 'Platform operations, station verification and analytics'),
  ('role-crm-agent',     'crm_agent',        'CRM Support Agent',     'Customer profiles, ticket management and AI reply copilot'),
  ('role-operator',      'station_operator', 'Station Operator',      'Manage own stations, availability, prices and EV chargers'),
  ('role-fleet-admin',   'fleet_admin',      'Fleet Administrator',   'Manage isolated fleet organisation vehicles, drivers and expenses'),
  ('role-owner',         'vehicle_owner',    'Vehicle Owner',         'Personal vehicles, fuel monitoring, map, routes and emergency')
ON CONFLICT DO NOTHING;

-- 2. Permissions & Role Mappings
INSERT INTO public.permissions (id, slug, module, description) VALUES
  ('perm-veh-own',    'vehicles.manage_own', 'vehicles', 'Add/edit/delete own vehicles'),
  ('perm-st-read',    'stations.read',       'stations', 'Search and view fuel stations'),
  ('perm-st-own',     'stations.manage_own', 'operator', 'Update own station status and prices'),
  ('perm-st-verify',  'stations.verify',     'admin',    'Approve/reject station verification records'),
  ('perm-fleet-org',  'fleet.manage_org',    'fleet',    'Manage organisation fleet vehicles and drivers'),
  ('perm-crm-mgr',    'crm.manage',          'crm',      'Manage customer records and support tickets'),
  ('perm-adm-ov',     'admin.overview',      'admin',    'View company administration dashboard'),
  ('perm-adm-rbac',   'admin.rbac',          'admin',    'Manage roles and permissions'),
  ('perm-adm-ai',     'admin.ai_config',     'ai',       'Configure AI provider, prompts and usage limits')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id) VALUES
  ('role-owner', 'perm-veh-own'), ('role-fleet-admin', 'perm-veh-own'), ('role-company-admin', 'perm-veh-own'), ('role-super-admin', 'perm-veh-own'),
  ('role-owner', 'perm-st-read'), ('role-fleet-admin', 'perm-st-read'), ('role-operator', 'perm-st-read'), ('role-crm-agent', 'perm-st-read'), ('role-company-admin', 'perm-st-read'), ('role-super-admin', 'perm-st-read'),
  ('role-operator', 'perm-st-own'), ('role-super-admin', 'perm-st-own'),
  ('role-company-admin', 'perm-st-verify'), ('role-super-admin', 'perm-st-verify'),
  ('role-fleet-admin', 'perm-fleet-org'), ('role-super-admin', 'perm-fleet-org'),
  ('role-crm-agent', 'perm-crm-mgr'), ('role-company-admin', 'perm-crm-mgr'), ('role-super-admin', 'perm-crm-mgr'),
  ('role-company-admin', 'perm-adm-ov'), ('role-super-admin', 'perm-adm-ov'),
  ('role-super-admin', 'perm-adm-rbac'),
  ('role-company-admin', 'perm-adm-ai'), ('role-super-admin', 'perm-adm-ai')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 3. Languages (8 Indian Languages)
INSERT INTO public.language_preferences (code, native_name, english_name, is_enabled, rtl) VALUES
  ('en', 'English', 'English', true, false),
  ('hi', 'हिन्दी', 'Hindi', true, false),
  ('ta', 'தமிழ்', 'Tamil', true, false),
  ('te', 'తెలుగు', 'Telugu', true, false),
  ('kn', 'ಕನ್ನಡ', 'Kannada', true, false),
  ('ml', 'മലയാളം', 'Malayalam', true, false),
  ('bn', 'বাংলা', 'Bengali', true, false),
  ('mr', 'मराठी', 'Marathi', true, false)
ON CONFLICT DO NOTHING;

-- 4. Fleet Organisations (Multi-tenant isolated)
INSERT INTO public.fleet_organisations (id, name, gst_ref, city, state, monthly_budget_inr) VALUES
  ('org-deccan-001',   'Deccan Logistics Pvt Ltd', '29AABCD1234E1Z5', 'Bengaluru', 'Karnataka',   450000),
  ('org-sahyadri-002', 'Sahyadri Cold Chain LLP',  '27AABCS5678F1Z2', 'Pune',      'Maharashtra', 320000)
ON CONFLICT DO NOTHING;

-- 5. Station Operators
INSERT INTO public.station_operators (id, business_name, brand, contact_name, contact_email, contact_phone, license_ref, is_verified) VALUES
  ('op-iocl-west',    'Western Highway Fuels Pvt Ltd', 'IndianOil',            'Rajesh Kulkarni', 'operator@fuelmap.in', '+91 98201 44510', 'MH-PESO-2024-8821', true),
  ('op-tatapower-ev', 'VoltGrid EV Infra India',       'Tata Power EZ Charge', 'Meera Nair',      'evops@fuelmap.in',    '+91 98450 22918', 'KA-EV-2025-1104',   true),
  ('op-igl-ncr',      'Capital CNG Retail Network',    'IGL',                  'Vikram Sethi',    'cngops@fuelmap.in',   '+91 98110 77320', 'DL-PNG-2023-4490',  true)
ON CONFLICT DO NOTHING;

-- 6. Data Sources
INSERT INTO public.station_data_sources (id, name, source_type, trust_weight, last_sync_at) VALUES
  ('src-govt-open',    'MoPNG Open Directory (Demo Snapshot)',   'govt_open_data',      0.85, now()),
  ('src-operator-api', 'Authorised Operator Feed (Simulated)',   'operator_api',        0.92, now()),
  ('src-ev-network',   'EV Network OCPI Adapter (Simulated)',    'ev_network_api',      0.90, now()),
  ('src-operator-sub', 'Operator Portal Submissions',            'operator_submission', 0.78, now()),
  ('src-user-report',  'Community Crowd Reports',                'user_report',         0.55, now()),
  ('src-demo-seed',    'FUELMAP Demo Reference Dataset',         'demo_seed',           0.60, now())
ON CONFLICT DO NOTHING;

-- 7. Fleet Drivers (unique per org + license_number)
INSERT INTO public.drivers (id, fleet_org_id, full_name, phone, license_number, status) VALUES
  ('drv-1', 'org-deccan-001',   'Mahesh Gowda',  '+91 99012 34561', 'KA01 20180044123', 'active'),
  ('drv-2', 'org-deccan-001',   'Suresh Babu',   '+91 99012 34562', 'KA03 20190022987', 'active'),
  ('drv-3', 'org-deccan-001',   'Prakash Nair',  '+91 99012 34563', 'KA05 20200077611', 'active'),
  ('drv-4', 'org-sahyadri-002', 'Ganesh Shinde', '+91 98230 11224', 'MH12 20170088112', 'active')
ON CONFLICT DO NOTHING;

-- 8. ALL 44 Unique India-Wide Fuel Stations (trigger auto-populates PostGIS `location`)
INSERT INTO public.fuel_stations (
  id, operator_id, data_source_id, name, brand, address, city, district, state, pin_code, highway_ref,
  latitude, longitude, operating_hours, is_open_24x7, contact_phone, facilities_json, rating_avg, rating_count,
  availability_status, verification_status, confidence_score, last_verified_at, last_availability_update, is_demo
) VALUES
  -- Bengaluru & Mysuru Corridor
  ('st-blr-01', 'op-iocl-west',    'src-operator-api', 'IndianOil COCO MG Road Hub',                     'IndianOil',            'MG Road, near Trinity Circle',                'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560001', 'NH-44',           12.9734, 77.6199, '24 Hours',      true,  '+91 80 2558 1120', '["Air/Nitrogen","Restrooms","UPI/Cards","Drinking Water"]',            4.4, 184, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-blr-02', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge — Indiranagar 100ft',       'Tata Power EZ Charge', '100 Feet Road, HAL 2nd Stage',                'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560038', NULL,              12.9719, 77.6412, '24 Hours',      true,  '+91 80 4122 8890', '["Cafe","Waiting Lounge","Restrooms","Wi-Fi","UPI/Cards"]',            4.6, 242, 'available',   'verified_live',      0.96, now(), now(), true),
  ('st-blr-03', 'op-tatapower-ev', 'src-ev-network',   'Zeon Charging — Electronic City Toll',           'Zeon Charging',        'Hosur Road, Phase 1 Elevated Toll Plaza',     'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560100', 'NH-44',           12.8456, 77.6603, '24 Hours',      true,  '+91 80 4899 3021', '["Food Court","Restrooms","Parking","UPI/Cards"]',                     4.5, 198, 'limited',     'recently_confirmed', 0.88, now(), now(), true),
  ('st-blr-04', NULL,              'src-operator-sub', 'GAIL Gas CNG — Whitefield ITPL',                 'GAIL Gas',             'Whitefield Main Rd, Near Hope Farm',          'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560066', NULL,              12.9850, 77.7366, '06:00 – 23:00', false, '+91 80 2845 7711', '["Air/Nitrogen","UPI/Cards","Drinking Water"]',                        3.9,  91, 'limited',     'operator_reported',  0.76, now(), now(), true),
  ('st-blr-05', NULL,              'src-user-report',  'BPCL Highway Service — Nelamangala',             'BPCL',                 'Tumakuru Road, NH-48 Junction',               'Nelamangala',        'Bengaluru Rural',     'Karnataka',        '562123', 'NH-48',           13.0991, 77.3917, '24 Hours',      true,  '+91 80 2772 3109', '["Truck Parking","Restrooms","Dhaba","Air/Nitrogen"]',                 4.1, 112, 'available',   'recently_confirmed', 0.81, now(), now(), true),
  ('st-blr-06', NULL,              'src-demo-seed',    'HPCL Service Point — Yelahanka Bypass',          'HPCL',                 'Bellary Road, Near Kogilu Cross',             'Bengaluru',          'Bengaluru Urban',     'Karnataka',        '560064', 'NH-44',           13.0968, 77.5994, '06:00 – 22:30', false, '+91 80 2856 0041', '["Air/Nitrogen"]',                                                     3.7,  45, 'unknown',     'stale',              0.31, now() - interval '19 days', now() - interval '19 days', true),
  ('st-mys-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge — Mysuru Expressway',       'Tata Power EZ Charge', 'NH-275, Ramanagara Wayside Amenity',          'Ramanagara',         'Ramanagara',          'Karnataka',        '562159', 'NH-275',          12.7209, 77.2799, '24 Hours',      true,  '+91 80 2727 4412', '["Food Court","Restrooms","Parking"]',                                 4.3,  87, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-ixm-01', NULL,              'src-govt-open',    'MRPL Highway Fuel Stop — Surathkal NH-66',       'MRPL',                 'NH-66 Coastal Highway, Surathkal',            'Mangaluru',          'Dakshina Kannada',    'Karnataka',        '575014', 'NH-66',           13.0068, 74.7943, '24 Hours',      true,  '+91 824 247 8810', '["Air/Nitrogen","Restrooms","Truck Parking","UPI/Cards"]',             4.3, 121, 'available',   'recently_confirmed', 0.86, now(), now(), true),

  -- Mumbai, Navi Mumbai, Pune, Nashik & Nagpur (Maharashtra)
  ('st-mum-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Bandra Kurla Express',                 'IndianOil',            'BKC Main Avenue, Bandra East',                'Mumbai',             'Mumbai Suburban',     'Maharashtra',      '400051', NULL,              19.0653, 72.8687, '24 Hours',      true,  '+91 22 2659 4410', '["Air/Nitrogen","Restrooms","Convenience Store","UPI/Cards"]',         4.5, 312, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-mum-02', 'op-tatapower-ev', 'src-ev-network',   'Jio-bp pulse — Vashi Palm Beach',                'Jio-bp pulse',         'Palm Beach Road, Sector 19D, Vashi',          'Navi Mumbai',        'Thane',               'Maharashtra',      '400703', 'NH-48',           19.0771, 72.9986, '24 Hours',      true,  '+91 22 2789 5511', '["Cafe","Restrooms","Wi-Fi","UPI/Cards"]',                             4.7, 215, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-mum-03', 'op-iocl-west',    'src-operator-sub', 'Mahanagar Gas CNG — Khalapur Food Mall',         'MGL',                  'Mumbai–Pune Expressway, KM 42',               'Khalapur',           'Raigad',              'Maharashtra',      '410202', 'Mumbai-Pune Exp', 18.8136, 73.2859, '24 Hours',      true,  '+91 2192 274 301', '["Food Court","Restrooms","Parking","EV Charging"]',                   4.3, 428, 'available',   'recently_confirmed', 0.89, now(), now(), true),
  ('st-pun-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EV — Hinjawadi Phase 2',              'Tata Power EZ Charge', 'Rajiv Gandhi Infotech Park, Phase 2',         'Pune',               'Pune',                'Maharashtra',      '411057', 'NH-48',           18.5913, 73.7389, '24 Hours',      true,  '+91 20 6721 9088', '["Lounge","Restrooms","Security","UPI/Cards"]',                        4.4, 164, 'limited',     'verified_live',      0.91, now(), now(), true),
  ('st-pun-02', NULL,              'src-govt-open',    'HPCL Auto Care — Wakad Bypass',                  'HPCL',                 'Mumbai–Bengaluru Highway, Wakad',             'Pune',               'Pune',                'Maharashtra',      '411057', 'NH-48',           18.5987, 73.7684, '24 Hours',      true,  '+91 20 2727 8911', '["Air/Nitrogen","Restrooms","Service Bay","UPI/Cards"]',               4.2, 149, 'available',   'operator_reported',  0.84, now(), now(), true),
  ('st-nag-01', NULL,              'src-govt-open',    'BPCL Zero Mile Highway Plaza — Nagpur',          'BPCL',                 'Wardha Road, NH-44 Interchange',              'Nagpur',             'Nagpur',              'Maharashtra',      '440015', 'NH-44',           21.1066, 79.0642, '24 Hours',      true,  '+91 712 228 4501', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen","UPI/Cards"]',     4.3, 156, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-nsk-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Agro Corridor — Ambad Nashik',         'IndianOil',            'Mumbai–Agra NH-3, Ambad MIDC',                'Nashik',             'Nashik',              'Maharashtra',      '422010', 'NH-60',           19.9544, 73.7327, '24 Hours',      true,  '+91 253 238 4412', '["Truck Parking","Restrooms","Air/Nitrogen","UPI/Cards"]',             4.2, 112, 'available',   'verified_live',      0.91, now(), now(), true),

  -- Delhi NCR, Haryana, UP, Punjab, Chandigarh, Uttarakhand
  ('st-del-01', 'op-igl-ncr',      'src-operator-api', 'IGL CNG & Petrol Hub — Connaught Place',         'IGL',                  'Baba Kharak Singh Marg, CP',                  'New Delhi',          'New Delhi',           'Delhi',            '110001', NULL,              28.6289, 77.2111, '24 Hours',      true,  '+91 11 2334 7810', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.2, 274, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-del-02', NULL,              'src-govt-open',    'IndianOil R&D Hydrogen Dispensing Pilot',        'IndianOil',            'Sector 13, Faridabad (Demo Pilot Station)',  'Faridabad',          'Faridabad',           'Haryana',          '121007', 'NH-19',           28.3974, 77.3198, '09:00 – 18:00', false, '+91 129 229 4501', '["Safety Desk","Pilot Fleet Bay","Authorised Entry"]',                 4.8,  19, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-del-03', 'op-tatapower-ev', 'src-ev-network',   'Statiq EV Hub — CyberHub Gurugram',              'Statiq',               'DLF Cyber City, NH-48 Service Lane',          'Gurugram',           'Gurugram',            'Haryana',          '122002', 'NH-48',           28.4949, 77.0895, '24 Hours',      true,  '+91 124 410 9932', '["Food Court","Restrooms","Valet","Wi-Fi"]',                           4.6, 206, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-del-04', 'op-igl-ncr',      'src-operator-sub', 'IGL CNG Mega Station — Noida Expressway',        'IGL',                  'Sector 132, Noida–Greater Noida Expressway',  'Noida',              'Gautam Buddha Nagar', 'Uttar Pradesh',    '201304', 'Yamuna Exp',      28.5112, 77.3761, '24 Hours',      true,  '+91 120 432 8810', '["Air/Nitrogen","Waiting Area","UPI/Cards"]',                          4.0, 138, 'unavailable', 'operator_reported',  0.85, now(), now(), true),
  ('st-chd-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EV — Sector 17 Chandigarh',           'Tata Power EZ Charge', 'Madhya Marg, Sector 17',                      'Chandigarh',         'Chandigarh',          'Chandigarh',       '160017', NULL,              30.7410, 76.7830, '24 Hours',      true,  '+91 172 270 1122', '["Parking","Restrooms","UPI/Cards"]',                                  4.4, 118, 'available',   'verified_live',      0.91, now(), now(), true),
  ('st-lko-01', NULL,              'src-operator-sub', 'Green Gas CNG — Gomti Nagar',                    'Green Gas',            'Shaheed Path, Vibhuti Khand',                 'Lucknow',            'Lucknow',             'Uttar Pradesh',    '226010', 'NH-27',           26.8620, 81.0050, '24 Hours',      true,  '+91 522 401 2299', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.0,  95, 'limited',     'operator_reported',  0.79, now(), now(), true),
  ('st-ixc-01', 'op-tatapower-ev', 'src-ev-network',   'Jio-bp pulse — Rajpur Road Dehradun',            'Jio-bp pulse',         'Rajpur Road, Jakhan Crossing',                'Dehradun',           'Dehradun',            'Uttarakhand',      '248001', 'NH-7',            30.3609, 78.0664, '24 Hours',      true,  '+91 135 273 4190', '["Cafe","Restrooms","Parking","UPI/Cards"]',                           4.5, 109, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-ldh-01', 'op-igl-ncr',      'src-operator-sub', 'HPCL GT Road Energy Hub — Ludhiana',             'HPCL',                 'NH-44 Grand Trunk Road, Sahnewal',            'Ludhiana',           'Ludhiana',            'Punjab',           '141120', 'NH-44',           30.8424, 75.9735, '24 Hours',      true,  '+91 161 284 5510', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen"]',                 4.1, 139, 'available',   'operator_reported',  0.83, now(), now(), true),

  -- Tamil Nadu & Kerala
  ('st-chn-01', 'op-iocl-west',    'src-operator-api', 'IndianOil COCO Anna Salai',                      'IndianOil',            'Anna Salai, Teynampet',                       'Chennai',            'Chennai',             'Tamil Nadu',       '600018', 'NH-45',           13.0418, 80.2496, '24 Hours',      true,  '+91 44 2434 1122', '["Air/Nitrogen","Restrooms","Drinking Water","UPI/Cards"]',            4.4, 230, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-chn-02', 'op-tatapower-ev', 'src-ev-network',   'Zeon Charging — OMR Sholinganallur',             'Zeon Charging',        'Old Mahabalipuram Road, Elcot Ave',           'Chennai',            'Chennai',             'Tamil Nadu',       '600119', NULL,              12.9010, 80.2279, '24 Hours',      true,  '+91 44 4012 7788', '["Cafe","Restrooms","Parking","UPI/Cards"]',                           4.6, 158, 'available',   'verified_live',      0.95, now(), now(), true),
  ('st-chn-03', NULL,              'src-govt-open',    'AG&P Pratham CNG — Poonamallee Bypass',          'AG&P Pratham',         'Chennai–Bengaluru NH-48, Poonamallee',        'Chennai',            'Tiruvallur',          'Tamil Nadu',       '600056', 'NH-48',           13.0473, 80.0945, '06:00 – 22:00', false, '+91 44 2627 3399', '["Air/Nitrogen","UPI/Cards"]',                                         4.0,  66, 'available',   'recently_confirmed', 0.80, now(), now(), true),
  ('st-cbe-01', 'op-tatapower-ev', 'src-ev-network',   'BPCL eDrive — Avinashi Road Coimbatore',         'BPCL',                 'Avinashi Road, Peelamedu',                    'Coimbatore',         'Coimbatore',          'Tamil Nadu',       '641004', 'NH-544',          11.0285, 77.0029, '24 Hours',      true,  '+91 422 257 6610', '["Cafe","Restrooms","Air/Nitrogen","UPI/Cards"]',                      4.5, 134, 'available',   'recently_confirmed', 0.89, now(), now(), true),
  ('st-mdu-01', NULL,              'src-govt-open',    'IOCL Madurai Ring Road Plaza',                   'IndianOil',            'NH-44 Bypass, Mattuthavani',                  'Madurai',            'Madurai',             'Tamil Nadu',       '625007', 'NH-44',            9.9510, 78.1560, '24 Hours',      true,  '+91 452 258 4410', '["Restrooms","Dhaba","Truck Parking","Air/Nitrogen"]',                 4.1,  93, 'available',   'operator_reported',  0.82, now(), now(), true),
  ('st-trz-01', NULL,              'src-govt-open',    'BPCL Trichy Bypass Highway Plaza',               'BPCL',                 'NH-45, Panjappur Integrated Corridor',        'Tiruchirappalli',    'Tiruchirappalli',     'Tamil Nadu',       '620012', 'NH-45',           10.7589, 78.6656, '24 Hours',      true,  '+91 431 241 7740', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen","UPI/Cards"]',     4.2, 104, 'available',   'recently_confirmed', 0.84, now(), now(), true),
  ('st-koc-01', 'op-tatapower-ev', 'src-ev-network',   'KSEB / Tata EV Station — Edappally',             'Tata Power EZ Charge', 'NH-66 Bypass, Near Lulu Junction',            'Kochi',              'Ernakulam',           'Kerala',           '682024', 'NH-66',           10.0261, 76.3085, '24 Hours',      true,  '+91 484 254 9001', '["Restrooms","Shopping Access","UPI/Cards"]',                          4.4, 176, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-trv-01', 'op-tatapower-ev', 'src-ev-network',   'Tata Power EZ Charge — Technopark Kazhakkoottam','Tata Power EZ Charge', 'NH-66 Bypass, Technopark Phase 1 Gate',       'Thiruvananthapuram', 'Thiruvananthapuram',  'Kerala',           '695581', 'NH-66',            8.5581, 76.8816, '24 Hours',      true,  '+91 471 270 6620', '["Waiting Lounge","Restrooms","Wi-Fi","UPI/Cards"]',                   4.6, 132, 'available',   'verified_live',      0.94, now(), now(), true),

  -- Telangana, Andhra Pradesh, Odisha, West Bengal, Assam, Bihar
  ('st-hyd-01', 'op-iocl-west',    'src-operator-api', 'HPCL Fuel & EV — HITEC City',                    'HPCL',                 'Madhapur Main Rd, Near Cyber Towers',         'Hyderabad',          'Rangareddy',          'Telangana',        '500081', NULL,              17.4486, 78.3908, '24 Hours',      true,  '+91 40 2311 4509', '["Restrooms","Cafe","UPI/Cards","Air/Nitrogen"]',                      4.5, 210, 'available',   'verified_live',      0.93, now(), now(), true),
  ('st-hyd-02', NULL,              'src-govt-open',    'Bhagyanagar Gas CNG — Shamshabad ORR',           'BGL',                  'Outer Ring Road Exit 16, Airport Rd',         'Hyderabad',          'Rangareddy',          'Telangana',        '501218', 'NH-44',           17.2403, 78.4294, '24 Hours',      true,  '+91 40 2400 8822', '["Parking","Restrooms","UPI/Cards"]',                                  4.2, 108, 'available',   'recently_confirmed', 0.86, now(), now(), true),
  ('st-vzg-01', 'op-iocl-west',    'src-operator-api', 'IndianOil Mobility Plaza — Gajuwaka NH-16',      'IndianOil',            'NH-16 Highway Service Rd, Gajuwaka',          'Visakhapatnam',      'Visakhapatnam',       'Andhra Pradesh',   '530026', 'NH-16',           17.6868, 83.2185, '24 Hours',      true,  '+91 891 251 8820', '["Truck Parking","Restrooms","Air/Nitrogen","UPI/Cards"]',             4.3, 118, 'available',   'verified_live',      0.92, now(), now(), true),
  ('st-bhu-01', NULL,              'src-govt-open',    'BPCL Highway Care — Rasulgarh Square',           'BPCL',                 'NH-16, Rasulgarh Industrial Estate',          'Bhubaneswar',        'Khordha',             'Odisha',           '751010', 'NH-16',           20.2961, 85.8588, '24 Hours',      true,  '+91 674 258 3311', '["Air/Nitrogen","Restrooms","Cafe","UPI/Cards"]',                      4.2,  97, 'available',   'recently_confirmed', 0.85, now(), now(), true),
  ('st-kol-01', 'op-iocl-west',    'src-operator-api', 'BPCL Park Street Mobility Point',                'BPCL',                 'Park Street Crossing, AJC Bose Rd',           'Kolkata',            'Kolkata',             'West Bengal',      '700016', 'NH-16',           22.5488, 88.3536, '24 Hours',      true,  '+91 33 2229 4410', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.3, 194, 'available',   'recently_confirmed', 0.88, now(), now(), true),
  ('st-guw-01', NULL,              'src-govt-open',    'IOCL Brahmaputra Corridor — Guwahati',           'IndianOil',            'GS Road, Khanapara NH-27',                    'Guwahati',           'Kamrup Metro',        'Assam',            '781022', 'NH-27',           26.1180, 91.8160, '24 Hours',      true,  '+91 361 236 1122', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.2,  84, 'available',   'recently_confirmed', 0.82, now(), now(), true),
  ('st-pat-01', NULL,              'src-govt-open',    'GAIL CNG & IOCL — Bailey Road Danapur',          'IndianOil',            'Bailey Road, Near Saguna More',               'Patna',              'Patna',               'Bihar',            '801503', 'NH-30',           25.6152, 85.0419, '06:00 – 23:00', false, '+91 612 242 5580', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             3.9,  74, 'available',   'operator_reported',  0.78, now(), now(), true),

  -- Gujarat, Rajasthan & Madhya Pradesh
  ('st-amd-01', NULL,              'src-govt-open',    'Adani Total Gas & Fuel — SG Highway',            'Adani Total Gas',      'Sarkhej–Gandhinagar Highway, Prahlad Nagar',  'Ahmedabad',          'Ahmedabad',           'Gujarat',          '380015', 'NH-147',          23.0120, 72.5078, '24 Hours',      true,  '+91 79 2692 7701', '["Air/Nitrogen","Restrooms","Cafe","UPI/Cards"]',                      4.5, 264, 'available',   'verified_live',      0.94, now(), now(), true),
  ('st-srt-01', NULL,              'src-govt-open',    'Gujarat Gas & HPCL — Vesu Ring Road',            'HPCL',                 'VIP Road, Vesu, Outer Ring Junction',         'Surat',              'Surat',               'Gujarat',          '395007', 'NH-48',           21.1418, 72.7709, '24 Hours',      true,  '+91 261 227 4410', '["Air/Nitrogen","Restrooms","UPI/Cards","Drinking Water"]',            4.4, 146, 'available',   'recently_confirmed', 0.87, now(), now(), true),
  ('st-vad-01', NULL,              'src-govt-open',    'Reliance Hydrogen Pilot — Jamnagar Corridor',    'Jio-bp (Pilot)',       'NH-48 Logistics Park, Vadodara (Demo)',       'Vadodara',           'Vadodara',            'Gujarat',          '390019', 'NH-48',           22.3072, 73.1812, '08:00 – 20:00', false, '+91 265 251 8890', '["Authorised Fleet Bay","Safety Desk","Restrooms"]',                   4.6,  14, 'limited',     'operator_reported',  0.78, now(), now(), true),
  ('st-jai-01', NULL,              'src-govt-open',    'IOCL Green Energy Corridor — Jaipur NH-48',      'IndianOil',            'Ajmer Road, Bagru Highway Plaza',             'Jaipur',             'Jaipur',              'Rajasthan',        '303007', 'NH-48',           26.8290, 75.5620, '24 Hours',      true,  '+91 141 286 3301', '["Dhaba","Restrooms","Truck Parking","Air/Nitrogen"]',                 4.2, 142, 'available',   'operator_reported',  0.83, now(), now(), true),
  ('st-ind-01', NULL,              'src-operator-sub', 'Avantika Gas CNG & Petrol — Vijay Nagar',        'AGL',                  'AB Road, Scheme 54, Vijay Nagar',             'Indore',             'Indore',              'Madhya Pradesh',   '452010', 'NH-52',           22.7533, 75.8937, '24 Hours',      true,  '+91 731 255 9912', '["Air/Nitrogen","Restrooms","UPI/Cards"]',                             4.3, 164, 'available',   'operator_reported',  0.84, now(), now(), true),
  ('st-bpl-01', NULL,              'src-govt-open',    'HPCL Lakeview Energy Hub — MP Nagar',            'HPCL',                 'Hoshangabad Road, Zone-II, MP Nagar',         'Bhopal',             'Bhopal',              'Madhya Pradesh',   '462011', 'NH-46',           23.2313, 77.4326, '24 Hours',      true,  '+91 755 257 3102', '["Air/Nitrogen","Restrooms","Convenience Store","UPI/Cards"]',         4.1,  88, 'limited',     'operator_reported',  0.79, now(), now(), true)
ON CONFLICT DO NOTHING;

-- 9. Station Categories
INSERT INTO public.station_categories (station_id, fuel_type) VALUES
  ('st-blr-01','petrol'), ('st-blr-01','diesel'),
  ('st-blr-02','ev'),     ('st-blr-03','ev'),
  ('st-blr-04','petrol'), ('st-blr-04','cng'),
  ('st-blr-05','petrol'), ('st-blr-05','diesel'), ('st-blr-05','cng'),
  ('st-blr-06','petrol'), ('st-blr-06','diesel'),
  ('st-mys-01','ev'),     ('st-mys-01','petrol'), ('st-mys-01','diesel'),
  ('st-ixm-01','petrol'), ('st-ixm-01','diesel'), ('st-ixm-01','cng'),
  ('st-mum-01','petrol'), ('st-mum-01','diesel'), ('st-mum-01','cng'),
  ('st-mum-02','ev'),     ('st-mum-02','petrol'), ('st-mum-02','diesel'),
  ('st-mum-03','petrol'), ('st-mum-03','diesel'), ('st-mum-03','cng'), ('st-mum-03','ev'),
  ('st-pun-01','ev'),
  ('st-pun-02','petrol'), ('st-pun-02','diesel'), ('st-pun-02','cng'),
  ('st-nag-01','petrol'), ('st-nag-01','diesel'), ('st-nag-01','cng'), ('st-nag-01','ev'),
  ('st-nsk-01','petrol'), ('st-nsk-01','diesel'), ('st-nsk-01','cng'),
  ('st-del-01','petrol'), ('st-del-01','diesel'), ('st-del-01','cng'),
  ('st-del-02','hydrogen'),
  ('st-del-03','ev'),
  ('st-del-04','cng'),
  ('st-chd-01','petrol'), ('st-chd-01','diesel'), ('st-chd-01','ev'),
  ('st-lko-01','petrol'), ('st-lko-01','diesel'), ('st-lko-01','cng'),
  ('st-ixc-01','petrol'), ('st-ixc-01','diesel'), ('st-ixc-01','ev'),
  ('st-ldh-01','petrol'), ('st-ldh-01','diesel'), ('st-ldh-01','cng'),
  ('st-chn-01','petrol'), ('st-chn-01','diesel'),
  ('st-chn-02','ev'),
  ('st-chn-03','petrol'), ('st-chn-03','diesel'), ('st-chn-03','cng'),
  ('st-cbe-01','petrol'), ('st-cbe-01','diesel'), ('st-cbe-01','ev'),
  ('st-mdu-01','petrol'), ('st-mdu-01','diesel'), ('st-mdu-01','cng'),
  ('st-trz-01','petrol'), ('st-trz-01','diesel'), ('st-trz-01','ev'),
  ('st-koc-01','petrol'), ('st-koc-01','diesel'), ('st-koc-01','ev'),
  ('st-trv-01','ev'),
  ('st-hyd-01','petrol'), ('st-hyd-01','diesel'), ('st-hyd-01','ev'),
  ('st-hyd-02','petrol'), ('st-hyd-02','diesel'), ('st-hyd-02','cng'),
  ('st-vzg-01','petrol'), ('st-vzg-01','diesel'), ('st-vzg-01','ev'),
  ('st-bhu-01','petrol'), ('st-bhu-01','diesel'), ('st-bhu-01','cng'),
  ('st-kol-01','petrol'), ('st-kol-01','diesel'), ('st-kol-01','cng'), ('st-kol-01','ev'),
  ('st-guw-01','petrol'), ('st-guw-01','diesel'),
  ('st-pat-01','petrol'), ('st-pat-01','diesel'), ('st-pat-01','cng'),
  ('st-amd-01','petrol'), ('st-amd-01','diesel'), ('st-amd-01','cng'), ('st-amd-01','ev'),
  ('st-srt-01','petrol'), ('st-srt-01','diesel'), ('st-srt-01','cng'),
  ('st-vad-01','hydrogen'), ('st-vad-01','ev'),
  ('st-jai-01','petrol'), ('st-jai-01','diesel'), ('st-jai-01','cng'), ('st-jai-01','hydrogen'),
  ('st-ind-01','petrol'), ('st-ind-01','diesel'), ('st-ind-01','cng'),
  ('st-bpl-01','petrol'), ('st-bpl-01','diesel'), ('st-bpl-01','ev')
ON CONFLICT (station_id, fuel_type) DO NOTHING;

-- 10. Fuel Prices (Unique per station_id + fuel_type)
INSERT INTO public.fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type) VALUES
  ('fp-blr-01-p','st-blr-01','petrol',102.86,'L',true,'src-operator-api'),   ('fp-blr-01-d','st-blr-01','diesel',88.94,'L',true,'src-operator-api'),
  ('fp-blr-02-e','st-blr-02','ev',18.50,'kWh',true,'src-ev-network'),
  ('fp-blr-03-e','st-blr-03','ev',21.00,'kWh',true,'src-ev-network'),
  ('fp-blr-04-p','st-blr-04','petrol',102.92,'L',false,'src-operator-sub'),  ('fp-blr-04-c','st-blr-04','cng',85.00,'kg',false,'src-operator-sub'),
  ('fp-blr-05-p','st-blr-05','petrol',102.95,'L',true,'src-user-report'),    ('fp-blr-05-d','st-blr-05','diesel',89.02,'L',true,'src-user-report'), ('fp-blr-05-c','st-blr-05','cng',85.50,'kg',true,'src-user-report'),
  ('fp-blr-06-p','st-blr-06','petrol',102.86,'L',false,'src-demo-seed'),     ('fp-blr-06-d','st-blr-06','diesel',88.94,'L',false,'src-demo-seed'),
  ('fp-mys-01-e','st-mys-01','ev',19.00,'kWh',true,'src-ev-network'),        ('fp-mys-01-p','st-mys-01','petrol',103.10,'L',true,'src-ev-network'), ('fp-mys-01-d','st-mys-01','diesel',89.20,'L',true,'src-ev-network'),
  ('fp-ixm-01-p','st-ixm-01','petrol',102.31,'L',true,'src-govt-open'),      ('fp-ixm-01-d','st-ixm-01','diesel',88.42,'L',true,'src-govt-open'),   ('fp-ixm-01-c','st-ixm-01','cng',85.00,'kg',true,'src-govt-open'),
  ('fp-mum-01-p','st-mum-01','petrol',103.44,'L',true,'src-operator-api'),   ('fp-mum-01-d','st-mum-01','diesel',89.97,'L',true,'src-operator-api'), ('fp-mum-01-c','st-mum-01','cng',77.00,'kg',true,'src-operator-api'),
  ('fp-mum-02-e','st-mum-02','ev',17.90,'kWh',true,'src-ev-network'),        ('fp-mum-02-p','st-mum-02','petrol',103.40,'L',true,'src-ev-network'), ('fp-mum-02-d','st-mum-02','diesel',89.92,'L',true,'src-ev-network'),
  ('fp-mum-03-p','st-mum-03','petrol',103.55,'L',true,'src-operator-sub'),   ('fp-mum-03-d','st-mum-03','diesel',90.05,'L',true,'src-operator-sub'), ('fp-mum-03-c','st-mum-03','cng',77.00,'kg',true,'src-operator-sub'), ('fp-mum-03-e','st-mum-03','ev',20.00,'kWh',true,'src-operator-sub'),
  ('fp-pun-01-e','st-pun-01','ev',18.00,'kWh',true,'src-ev-network'),
  ('fp-pun-02-p','st-pun-02','petrol',103.89,'L',false,'src-govt-open'),     ('fp-pun-02-d','st-pun-02','diesel',90.42,'L',false,'src-govt-open'), ('fp-pun-02-c','st-pun-02','cng',86.00,'kg',false,'src-govt-open'),
  ('fp-nag-01-p','st-nag-01','petrol',103.98,'L',true,'src-govt-open'),      ('fp-nag-01-d','st-nag-01','diesel',90.52,'L',true,'src-govt-open'), ('fp-nag-01-c','st-nag-01','cng',89.20,'kg',true,'src-govt-open'), ('fp-nag-01-e','st-nag-01','ev',18.00,'kWh',true,'src-govt-open'),
  ('fp-nsk-01-p','st-nsk-01','petrol',103.62,'L',true,'src-operator-api'),   ('fp-nsk-01-d','st-nsk-01','diesel',90.14,'L',true,'src-operator-api'), ('fp-nsk-01-c','st-nsk-01','cng',86.20,'kg',true,'src-operator-api'),
  ('fp-del-01-p','st-del-01','petrol',94.72,'L',true,'src-operator-api'),    ('fp-del-01-d','st-del-01','diesel',87.62,'L',true,'src-operator-api'), ('fp-del-01-c','st-del-01','cng',75.09,'kg',true,'src-operator-api'),
  ('fp-del-02-h','st-del-02','hydrogen',520.00,'kg',true,'src-govt-open'),
  ('fp-del-03-e','st-del-03','ev',16.50,'kWh',true,'src-ev-network'),
  ('fp-del-04-c','st-del-04','cng',79.70,'kg',false,'src-operator-sub'),
  ('fp-chd-01-p','st-chd-01','petrol',94.24,'L',true,'src-ev-network'),      ('fp-chd-01-d','st-chd-01','diesel',82.40,'L',true,'src-ev-network'), ('fp-chd-01-e','st-chd-01','ev',15.50,'kWh',true,'src-ev-network'),
  ('fp-lko-01-p','st-lko-01','petrol',94.65,'L',false,'src-operator-sub'),   ('fp-lko-01-d','st-lko-01','diesel',87.76,'L',false,'src-operator-sub'), ('fp-lko-01-c','st-lko-01','cng',92.00,'kg',false,'src-operator-sub'),
  ('fp-ixc-01-p','st-ixc-01','petrol',93.45,'L',true,'src-ev-network'),      ('fp-ixc-01-d','st-ixc-01','diesel',88.32,'L',true,'src-ev-network'), ('fp-ixc-01-e','st-ixc-01','ev',17.50,'kWh',true,'src-ev-network'),
  ('fp-ldh-01-p','st-ldh-01','petrol',97.43,'L',false,'src-operator-sub'),   ('fp-ldh-01-d','st-ldh-01','diesel',87.92,'L',false,'src-operator-sub'), ('fp-ldh-01-c','st-ldh-01','cng',82.80,'kg',false,'src-operator-sub'),
  ('fp-chn-01-p','st-chn-01','petrol',100.75,'L',true,'src-operator-api'),   ('fp-chn-01-d','st-chn-01','diesel',92.34,'L',true,'src-operator-api'),
  ('fp-chn-02-e','st-chn-02','ev',19.50,'kWh',true,'src-ev-network'),
  ('fp-chn-03-p','st-chn-03','petrol',100.82,'L',true,'src-govt-open'),      ('fp-chn-03-d','st-chn-03','diesel',92.41,'L',true,'src-govt-open'), ('fp-chn-03-c','st-chn-03','cng',89.50,'kg',true,'src-govt-open'),
  ('fp-cbe-01-p','st-cbe-01','petrol',101.24,'L',true,'src-ev-network'),     ('fp-cbe-01-d','st-cbe-01','diesel',92.81,'L',true,'src-ev-network'), ('fp-cbe-01-e','st-cbe-01','ev',17.50,'kWh',true,'src-ev-network'),
  ('fp-mdu-01-p','st-mdu-01','petrol',101.35,'L',false,'src-govt-open'),     ('fp-mdu-01-d','st-mdu-01','diesel',92.92,'L',false,'src-govt-open'), ('fp-mdu-01-c','st-mdu-01','cng',90.00,'kg',false,'src-govt-open'),
  ('fp-trz-01-p','st-trz-01','petrol',101.21,'L',true,'src-govt-open'),      ('fp-trz-01-d','st-trz-01','diesel',92.79,'L',true,'src-govt-open'), ('fp-trz-01-e','st-trz-01','ev',18.50,'kWh',true,'src-govt-open'),
  ('fp-koc-01-p','st-koc-01','petrol',105.70,'L',true,'src-ev-network'),     ('fp-koc-01-d','st-koc-01','diesel',94.68,'L',true,'src-ev-network'), ('fp-koc-01-e','st-koc-01','ev',16.00,'kWh',true,'src-ev-network'),
  ('fp-trv-01-e','st-trv-01','ev',16.50,'kWh',true,'src-ev-network'),
  ('fp-hyd-01-p','st-hyd-01','petrol',107.41,'L',true,'src-operator-api'),   ('fp-hyd-01-d','st-hyd-01','diesel',95.65,'L',true,'src-operator-api'), ('fp-hyd-01-e','st-hyd-01','ev',18.20,'kWh',true,'src-operator-api'),
  ('fp-hyd-02-p','st-hyd-02','petrol',107.41,'L',true,'src-govt-open'),      ('fp-hyd-02-d','st-hyd-02','diesel',95.65,'L',true,'src-govt-open'), ('fp-hyd-02-c','st-hyd-02','cng',95.00,'kg',true,'src-govt-open'),
  ('fp-vzg-01-p','st-vzg-01','petrol',109.12,'L',true,'src-operator-api'),   ('fp-vzg-01-d','st-vzg-01','diesel',97.02,'L',true,'src-operator-api'), ('fp-vzg-01-e','st-vzg-01','ev',18.00,'kWh',true,'src-operator-api'),
  ('fp-bhu-01-p','st-bhu-01','petrol',101.06,'L',true,'src-govt-open'),      ('fp-bhu-01-d','st-bhu-01','diesel',92.64,'L',true,'src-govt-open'), ('fp-bhu-01-c','st-bhu-01','cng',89.00,'kg',true,'src-govt-open'),
  ('fp-kol-01-p','st-kol-01','petrol',104.95,'L',true,'src-operator-api'),   ('fp-kol-01-d','st-kol-01','diesel',91.76,'L',true,'src-operator-api'), ('fp-kol-01-c','st-kol-01','cng',85.20,'kg',true,'src-operator-api'), ('fp-kol-01-e','st-kol-01','ev',17.00,'kWh',true,'src-operator-api'),
  ('fp-guw-01-p','st-guw-01','petrol',98.18,'L',true,'src-govt-open'),       ('fp-guw-01-d','st-guw-01','diesel',89.48,'L',true,'src-govt-open'),
  ('fp-pat-01-p','st-pat-01','petrol',105.18,'L',false,'src-govt-open'),     ('fp-pat-01-d','st-pat-01','diesel',92.04,'L',false,'src-govt-open'), ('fp-pat-01-c','st-pat-01','cng',89.90,'kg',false,'src-govt-open'),
  ('fp-amd-01-p','st-amd-01','petrol',94.65,'L',true,'src-govt-open'),       ('fp-amd-01-d','st-amd-01','diesel',90.32,'L',true,'src-govt-open'), ('fp-amd-01-c','st-amd-01','cng',76.25,'kg',true,'src-govt-open'), ('fp-amd-01-e','st-amd-01','ev',15.80,'kWh',true,'src-govt-open'),
  ('fp-srt-01-p','st-srt-01','petrol',94.39,'L',true,'src-govt-open'),       ('fp-srt-01-d','st-srt-01','diesel',90.08,'L',true,'src-govt-open'), ('fp-srt-01-c','st-srt-01','cng',76.25,'kg',true,'src-govt-open'),
  ('fp-vad-01-h','st-vad-01','hydrogen',510.00,'kg',false,'src-govt-open'),  ('fp-vad-01-e','st-vad-01','ev',17.20,'kWh',false,'src-govt-open'),
  ('fp-jai-01-p','st-jai-01','petrol',104.88,'L',false,'src-govt-open'),     ('fp-jai-01-d','st-jai-01','diesel',90.36,'L',false,'src-govt-open'), ('fp-jai-01-c','st-jai-01','cng',89.00,'kg',false,'src-govt-open'), ('fp-jai-01-h','st-jai-01','hydrogen',540.00,'kg',false,'src-govt-open'),
  ('fp-ind-01-p','st-ind-01','petrol',106.48,'L',false,'src-operator-sub'),  ('fp-ind-01-d','st-ind-01','diesel',91.88,'L',false,'src-operator-sub'), ('fp-ind-01-c','st-ind-01','cng',84.50,'kg',false,'src-operator-sub'),
  ('fp-bpl-01-p','st-bpl-01','petrol',106.47,'L',false,'src-govt-open'),     ('fp-bpl-01-d','st-bpl-01','diesel',91.84,'L',false,'src-govt-open'), ('fp-bpl-01-e','st-bpl-01','ev',17.80,'kWh',false,'src-govt-open')
ON CONFLICT DO NOTHING;

-- 11. EV Chargers & Connectors (All 25 chargers / 25 connector groups)
-- Uses ON CONFLICT DO NOTHING so existing rows with different IDs never throw 23505.
INSERT INTO public.ev_chargers (id, station_id, charger_label, current_type, max_power_kw, price_per_kwh, operational_status) VALUES
  ('ch-blr-02-1','st-blr-02','DC Fast #1',          'DC', 60.0,  18.50, 'available'),
  ('ch-blr-02-2','st-blr-02','AC Type2 #2',         'AC', 22.0,  14.00, 'available'),
  ('ch-blr-03-1','st-blr-03','Hypercharger 120kW',  'DC', 120.0, 21.00, 'limited'),
  ('ch-mys-01-1','st-mys-01','DC 60kW Express',     'DC', 60.0,  19.00, 'available'),
  ('ch-mum-02-1','st-mum-02','Pulse DC 120kW',      'DC', 120.0, 17.90, 'available'),
  ('ch-mum-02-2','st-mum-02','Pulse AC 22kW',       'AC', 22.0,  13.50, 'available'),
  ('ch-mum-03-1','st-mum-03','Expressway DC 60kW',  'DC', 60.0,  20.00, 'available'),
  ('ch-pun-01-1','st-pun-01','DC Fast 60kW',        'DC', 60.0,  18.00, 'limited'),
  ('ch-del-03-1','st-del-03','Statiq DC 120kW',     'DC', 120.0, 16.50, 'available'),
  ('ch-del-03-2','st-del-03','CHAdeMO 50kW',        'DC', 50.0,  17.50, 'available'),
  ('ch-chn-02-1','st-chn-02','DC 60kW Dual',        'DC', 60.0,  19.50, 'available'),
  ('ch-cbe-01-1','st-cbe-01','BPCL DC 30kW',        'DC', 30.0,  17.50, 'available'),
  ('ch-hyd-01-1','st-hyd-01','HP eCharge 60kW',     'DC', 60.0,  18.20, 'available'),
  ('ch-koc-01-1','st-koc-01','KSEB/Tata 60kW',      'DC', 60.0,  16.00, 'available'),
  ('ch-kol-01-1','st-kol-01','AC/DC Combo',         'DC', 30.0,  17.00, 'available'),
  ('ch-amd-01-1','st-amd-01','Total EV 60kW',       'DC', 60.0,  15.80, 'available'),
  ('ch-chd-01-1','st-chd-01','DC 60kW',             'DC', 60.0,  15.50, 'available'),
  ('ch-nag-01-1','st-nag-01','NH-44 Fast 60kW',     'DC', 60.0,  18.00, 'available'),
  ('ch-vad-01-1','st-vad-01','Logistics DC 120kW',  'DC', 120.0, 17.20, 'available'),
  ('ch-vzg-01-1','st-vzg-01','IOCL DC 60kW',        'DC', 60.0,  18.00, 'available'),
  ('ch-trv-01-1','st-trv-01','DC Fast 60kW',        'DC', 60.0,  16.50, 'available'),
  ('ch-trv-01-2','st-trv-01','AC Type2 7.4kW',      'AC', 7.4,   13.00, 'available'),
  ('ch-bpl-01-1','st-bpl-01','HP eCharge 30kW',     'DC', 30.0,  17.80, 'limited'),
  ('ch-ixc-01-1','st-ixc-01','Pulse DC 60kW',       'DC', 60.0,  17.50, 'available'),
  ('ch-trz-01-1','st-trz-01','BPCL eDrive 60kW',    'DC', 60.0,  18.50, 'available')
ON CONFLICT DO NOTHING;

-- Attach connectors by resolving the real existing charger_id via (station_id, charger_label)
INSERT INTO public.charger_connectors (id, charger_id, connector_type, total_ports, available_ports)
SELECT v.conn_id, ec.id, v.connector_type, v.total_ports, v.available_ports
FROM (VALUES
  ('cn-blr-02-1','st-blr-02','DC Fast #1',         'CCS2',       2, 2),
  ('cn-blr-02-2','st-blr-02','AC Type2 #2',        'Type2',      2, 1),
  ('cn-blr-03-1','st-blr-03','Hypercharger 120kW', 'CCS2',       2, 1),
  ('cn-mys-01-1','st-mys-01','DC 60kW Express',    'CCS2',       2, 2),
  ('cn-mum-02-1','st-mum-02','Pulse DC 120kW',     'CCS2',       4, 3),
  ('cn-mum-02-2','st-mum-02','Pulse AC 22kW',      'Type2',      2, 2),
  ('cn-mum-03-1','st-mum-03','Expressway DC 60kW', 'CCS2',       2, 1),
  ('cn-pun-01-1','st-pun-01','DC Fast 60kW',       'CCS2',       2, 1),
  ('cn-del-03-1','st-del-03','Statiq DC 120kW',    'CCS2',       4, 2),
  ('cn-del-03-2','st-del-03','CHAdeMO 50kW',       'CHAdeMO',    1, 1),
  ('cn-chn-02-1','st-chn-02','DC 60kW Dual',       'CCS2',       2, 2),
  ('cn-cbe-01-1','st-cbe-01','BPCL DC 30kW',       'CCS2',       2, 2),
  ('cn-hyd-01-1','st-hyd-01','HP eCharge 60kW',    'CCS2',       2, 1),
  ('cn-koc-01-1','st-koc-01','KSEB/Tata 60kW',     'CCS2',       2, 2),
  ('cn-kol-01-1','st-kol-01','AC/DC Combo',        'BharatDC001',2, 1),
  ('cn-amd-01-1','st-amd-01','Total EV 60kW',      'CCS2',       2, 2),
  ('cn-chd-01-1','st-chd-01','DC 60kW',            'CCS2',       2, 2),
  ('cn-nag-01-1','st-nag-01','NH-44 Fast 60kW',    'CCS2',       2, 2),
  ('cn-vad-01-1','st-vad-01','Logistics DC 120kW', 'CCS2',       2, 2),
  ('cn-vzg-01-1','st-vzg-01','IOCL DC 60kW',       'CCS2',       2, 2),
  ('cn-trv-01-1','st-trv-01','DC Fast 60kW',       'CCS2',       2, 2),
  ('cn-trv-01-2','st-trv-01','AC Type2 7.4kW',     'Type2',      2, 2),
  ('cn-bpl-01-1','st-bpl-01','HP eCharge 30kW',    'CCS2',       2, 1),
  ('cn-ixc-01-1','st-ixc-01','Pulse DC 60kW',      'CCS2',       2, 2),
  ('cn-trz-01-1','st-trz-01','BPCL eDrive 60kW',   'CCS2',       2, 2)
) AS v(conn_id, station_id, charger_label, connector_type, total_ports, available_ports)
JOIN public.ev_chargers ec
  ON ec.station_id = v.station_id
 AND lower(trim(ec.charger_label)) = lower(trim(v.charger_label))
ON CONFLICT DO NOTHING;

-- 12. Anonymous Public Reviews (clean, unique)
INSERT INTO public.customer_feedback (id, station_id, user_id, rating, comment) VALUES
  ('fb-001','st-blr-02', NULL, 5, 'Clean lounge and reliable 60kW CCS2 output.'),
  ('fb-002','st-blr-01', NULL, 4, 'Quick service and accurate petrol price listed.'),
  ('fb-003','st-mum-03', NULL, 4, 'Good Expressway stop with both CNG and EV options.'),
  ('fb-004','st-mum-02', NULL, 5, 'Fast 120kW CCS2 output at Vashi Palm Beach, clean waiting cafe.'),
  ('fb-005','st-chn-02', NULL, 5, 'Reliable dual CCS2 ports near Sholinganallur IT corridor.'),
  ('fb-006','st-trv-01', NULL, 4, 'Easy NH-66 access outside Technopark gate, low waiting time.'),
  ('fb-007','st-hyd-01', NULL, 5, 'Good mixed petrol/diesel/EV turnaround near HITEC City.'),
  ('fb-008','st-nsk-01', NULL, 4, 'Well-lit truck bay and clean restrooms on NH-60.')
ON CONFLICT (id) DO NOTHING;

-- 13. Station Verification Queue (Clean, no duplicate station anomaly)
INSERT INTO public.station_verification_records (id, station_id, change_type, payload_json, ai_flag_reason, status) VALUES
  ('vr-001', 'st-blr-04', 'price_update',         '{"cng_price":85.0,"availability_status":"limited"}'::jsonb, NULL, 'pending'),
  ('vr-002', 'st-blr-06', 'availability_refresh', '{"availability_status":"unknown","note":"Last verified over 14 days ago"}'::jsonb, 'Stale availability timestamp — request operator confirmation.', 'needs_review')
ON CONFLICT (id) DO NOTHING;

-- 14. AI Settings & Initial Audit Log
INSERT INTO public.ai_settings (id, active_provider, active_model, system_prompt, daily_request_limit) VALUES
  ('default', 'local_tools', 'fuelmap-tool-engine-v1', 'You are FUELMAP Intelligence, a concise, safety-first mobility assistant for India. Never fabricate station availability, fuel prices, distances, or live telemetry. Always cite data freshness and verification status.', 5000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.audit_logs (id, action, entity_type, entity_id, details_json) VALUES
  ('audit-seed-001', 'system.seed', 'database', 'fuelmap_india', '{"is_demo":true,"stations":44,"duplicate_free":true}'::jsonb)
ON CONFLICT (id) DO NOTHING;

COMMIT;
