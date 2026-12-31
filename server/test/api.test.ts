import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { setDbForTest, closeDb, getDb } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { seedIfEmpty } from '../src/db/seed.js';
import { createApp } from '../src/app.js';

let server: http.Server;
let baseUrl: string;

async function req(path: string, opts: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...opts, headers });
  const body = (await res.json().catch(() => null)) as Record<string, unknown>;
  return { status: res.status, body };
}

async function login(email: string) {
  const r = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'FuelMap@2026' }),
  });
  assert.equal(r.status, 200);
  return String(r.body.token);
}

before(async () => {
  const mem = new DatabaseSync(':memory:');
  mem.exec('PRAGMA foreign_keys = ON;');
  migrate(mem);
  seedIfEmpty(mem);
  setDbForTest(mem);

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

describe('FUELMAP INDIA — End-to-End API & Security Suite', () => {
  it('returns healthy status', async () => {
    const r = await req('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'ok');
  });

  it('rejects invalid login credentials', async () => {
    const r = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'owner@fuelmap.in', password: 'WrongPassword' }),
    });
    assert.equal(r.status, 401);
  });

  it('enforces RBAC: vehicle owner cannot access Admin, Fleet, CRM or Operator APIs', async () => {
    const ownerToken = await login('owner@fuelmap.in');
    assert.equal((await req('/api/admin/overview', {}, ownerToken)).status, 403);
    assert.equal((await req('/api/fleet/overview', {}, ownerToken)).status, 403);
    assert.equal((await req('/api/crm/overview', {}, ownerToken)).status, 403);
    assert.equal((await req('/api/operator/stations', {}, ownerToken)).status, 403);
  });

  it('filters India-wide stations by fuel categories including EV, CNG & Hydrogen', async () => {
    const ev = await req('/api/stations?categories=ev');
    assert.equal(ev.status, 200);
    assert.ok(Number(ev.body.count) >= 8);

    const h2 = await req('/api/stations?categories=hydrogen');
    assert.equal(h2.status, 200);
    assert.ok(Number(h2.body.count) >= 2);
  });

  it('calculates vehicle reachability using road distance bands', async () => {
    const token = await login('owner@fuelmap.in');
    const r = await req('/api/stations/reachability?vehicleId=v-ev-1&lat=12.9716&lng=77.5946', {}, token);
    assert.equal(r.status, 200);
    assert.ok(Number(r.body.estimatedRangeKm) > 0);
    assert.ok(Number(r.body.safeRangeKm) < Number(r.body.estimatedRangeKm));
    assert.ok(Array.isArray(r.body.recommended));
    assert.ok(Array.isArray(r.body.unreachable));
  });

  it('isolates fleet data strictly between organisations', async () => {
    const f1 = await login('fleet@fuelmap.in');
    const f2 = await login('sahyadri@fuelmap.in');
    const o1 = await req('/api/fleet/overview', {}, f1);
    const o2 = await req('/api/fleet/overview', {}, f2);

    assert.equal(o1.status, 200);
    assert.equal(o2.status, 200);
    assert.equal((o1.body.organisation as { id: string }).id, 'org-deccan-001');
    assert.equal((o2.body.organisation as { id: string }).id, 'org-sahyadri-002');

    const v1Regs = (o1.body.vehicles as { registration_number: string }[]).map((v) => v.registration_number);
    const v2Regs = (o2.body.vehicles as { registration_number: string }[]).map((v) => v.registration_number);
    assert.ok(!v1Regs.some((r) => v2Regs.includes(r)), 'Fleet vehicle records leaked across orgs!');
  });

  it('prevents station operators from modifying unowned stations', async () => {
    const opToken = await login('operator@fuelmap.in');
    const res = await req(
      '/api/operator/stations/st-blr-02', // owned by op-tatapower-ev, NOT op-iocl-west
      { method: 'PATCH', body: JSON.stringify({ availabilityStatus: 'unavailable' }) },
      opToken
    );
    assert.equal(res.status, 403);
  });

  it('contains zero duplicate stations and zero price outliers in clean default seed', async () => {
    const adminToken = await login('admin@fuelmap.in');
    const dq = await req('/api/admin/data-quality', {}, adminToken);
    assert.equal(dq.status, 200);
    const issues = (dq.body.report as { issues: { issueType: string }[] }).issues;
    assert.equal(issues.filter((i) => i.issueType === 'duplicate_proximity').length, 0, 'Default seed should have no duplicate stations');
    assert.equal(issues.filter((i) => i.issueType === 'price_outlier').length, 0, 'Default seed should have no price outliers');
  });

  it('detects synthetic duplicate, outlier price and stale records via Data Quality Engine', async () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO fuel_stations (id, name, brand, address, city, district, state, latitude, longitude, availability_status, verification_status, confidence_score, is_demo)
       VALUES ('test-dup-1', 'IOCL Trinity Dup', 'IndianOil', 'MG Road', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', 12.9736, 77.6201, 'unknown', 'unverified', 0.3, 1)`
    ).run();
    db.prepare(
      `INSERT INTO fuel_prices (id, station_id, fuel_type, price_inr, unit, is_verified, source_type)
       VALUES ('test-price-1', 'test-dup-1', 'petrol', 189.0, 'L', 0, 'user_report')`
    ).run();

    const adminToken = await login('admin@fuelmap.in');
    const dq = await req('/api/admin/data-quality', {}, adminToken);
    assert.equal(dq.status, 200);
    const issues = (dq.body.report as { issues: { issueType: string }[] }).issues;
    assert.ok(issues.some((i) => i.issueType === 'duplicate_proximity'), 'Expected duplicate proximity flag');
    assert.ok(issues.some((i) => i.issueType === 'price_outlier'), 'Expected price outlier flag');
    assert.ok(issues.some((i) => i.issueType === 'stale_data' || i.issueType === 'unverified'), 'Expected stale/unverified flag');

    db.prepare("DELETE FROM fuel_stations WHERE id = 'test-dup-1'").run();
  });

  it('supports AI Assistant tool calling and emergency confirmation proposal', async () => {
    const token = await login('owner@fuelmap.in');
    const res = await req(
      '/api/ai/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          message: 'My EV battery is at 5%. What should I do?',
          vehicleId: 'v-ev-1',
          lat: 12.9716,
          lng: 77.5946,
          language: 'en',
        }),
      },
      token
    );
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.toolsInvoked));
    assert.equal((res.body.pendingAction as { type: string }).type, 'create_emergency_request');
  });

  it('supports CRM AI draft reply generation', async () => {
    const crmToken = await login('crm@fuelmap.in');
    const ov = await req('/api/crm/overview', {}, crmToken);
    const tid = (ov.body.tickets as { id: string }[])[0].id;
    const draft = await req(`/api/crm/tickets/${tid}/ai-draft`, { method: 'POST', body: JSON.stringify({ language: 'en' }) }, crmToken);
    assert.equal(draft.status, 200);
    assert.ok(String(draft.body.draft).includes('Review before sending'));
  });
});
