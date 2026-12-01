'use strict';
/**
 * Smoke tests — run the real Express app against the in-memory fake DB.
 *   npm test
 * Covers: tenant login model, refresh rotation, server-side branch scope, role → module
 * filtering, all 131 KPIs evaluating without calculation errors, every module/screen
 * definition, every dataset the UI can request, PII / export rules, maker ≠ checker approvals.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123456';
const test = require('node:test');
const assert = require('node:assert/strict');
const fake = require('./fake-db');
fake.install();
const { createApp } = require('../src/app');
const { SCREENS } = require('../src/catalog/screens');
const { MODULES } = require('../src/catalog/modules');
const datasets = require('../src/catalog/datasets');

let base, server;
test.before(async () => { server = createApp().listen(0); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api/v1`; });
test.after(() => server.close());

async function login(tenantCode, loginName, password = 'Demo@1234') {
  const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenantCode, loginName, password }) });
  const j = await r.json(); return { status: r.status, token: j.accessToken, user: j.user, cookie: r.headers.get('set-cookie') };
}
const get = async (token, path, headers = {}) => { const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}`, ...headers } }); return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }; };
const post = async (token, path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test('tenant login model: wrong tenant, wrong password, platform user', async () => {
  assert.equal((await login('MSD', 'md@msdfashions.in', 'nope')).status, 401);
  assert.equal((await login('PLATFORM', 'md@msdfashions.in')).status, 401, 'tenant user cannot sign in as platform');
  assert.equal((await login('MSD', 'licensee@veriteqcliq.in')).status, 401, 'platform user cannot sign in to a tenant');
  const ok = await login('MSD', 'md@msdfashions.in');
  assert.equal(ok.status, 200); assert.equal(ok.user.role, 'owner'); assert.match(ok.cookie, /rcq_rt=.*HttpOnly/i);
});

test('refresh rotates the session cookie', async () => {
  const s = await login('MSD', 'md@msdfashions.in');
  const r = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { Cookie: s.cookie.split(';')[0] } });
  assert.equal(r.status, 200); assert.ok((await r.json()).accessToken);
});

test('unauthenticated requests are rejected', async () => {
  assert.equal((await fetch(`${base}/dashboard/home`)).status, 401);
});

test('owner: all 131-minus-platform KPIs evaluate without calculation errors', async () => {
  const { token } = await login('MSD', 'md@msdfashions.in');
  const r = await get(token, '/dashboard/kpis');
  assert.equal(r.status, 200);
  const errs = r.body.kpis.filter(k => /Calculation error/.test(k.na || ''));
  assert.deepEqual(errs.map(e => `${e.key}: ${e.na}`), []);
  assert.ok(r.body.kpis.length >= 110, `owner sees ${r.body.kpis.length} KPIs`);
  const ns = r.body.kpis.find(k => k.key === 'NET_SALES'); assert.ok(ns.v > 0 && ns.cmp > 0 && ns.tgt > 0);
});

test('owner: bootstrap navigation, home, every module and screen definition', async () => {
  const { token } = await login('MSD', 'md@msdfashions.in');
  const b = await get(token, '/dashboard/bootstrap'); assert.equal(b.status, 200);
  assert.ok(b.body.nav.some(g => g.group === 'Governance & admin'));
  const h = await get(token, '/dashboard/home'); assert.equal(h.status, 200); assert.equal(h.body.kpis.length, 10); assert.ok(h.body.insights.length > 0);
  for (const m of MODULES.filter(x => x.key !== 'm00')) assert.equal((await get(token, `/dashboard/modules/${m.key}`)).status, 200, m.key);
  assert.equal((await get(token, '/dashboard/modules/m00')).status, 403, 'm00 is licensee-only');
  for (const s of SCREENS.filter(x => x.mod !== 'm00' && x.mod !== 'shift')) assert.equal((await get(token, `/dashboard/screens/${s.id}`)).status, 200, s.id);
});

test('owner: every tenant dataset returns 200 (computed datasets fully evaluated)', async () => {
  const { token } = await login('MSD', 'md@msdfashions.in');
  const fails = [];
  for (const d of datasets.list().filter(x => x.db !== 'platform' && !['m00', 'shift'].includes(x.mod))) {
    const r = await get(token, `/data/${d.key}`); if (r.status !== 200) fails.push(`${d.key}: ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    else if (d.kind === 'computed' && !Array.isArray(r.body.rows)) fails.push(`${d.key}: no rows array`);
  }
  assert.deepEqual(fails, []);
  const fc = await get(token, '/data/sales.forecast'); assert.ok(fc.body.rows.length > 60);
  const pl = await get(token, '/data/branch.pl'); assert.ok(pl.body.columns.length >= 5, 'dynamic branch columns');
});

test('branch manager: scope locked to SITE 01, other branch → 403, modules filtered', async () => {
  const { token, user } = await login('MSD', 'site01@msdfashions.in');
  assert.deepEqual(user.scope.branches, ['BMS10001']);
  const b = await get(token, '/dashboard/bootstrap'); assert.equal(b.body.branches.length, 1); assert.ok(b.body.branchLocked);
  assert.equal((await get(token, '/dashboard/kpis?branch=BMS10002')).status, 403);
  assert.equal((await get(token, '/dashboard/modules/m12')).status, 403, 'finance not in branch role');
  assert.equal((await get(token, '/data/fin.tb')).status, 403);
  const k = await get(token, '/dashboard/kpis'); assert.ok(k.body.kpis.every(x => ['m02', 'm03', 'm04', 'm05', 'm07', 'm09', 'm14', 'm15', 'm16'].includes(x.mod)));
  assert.equal((await get(token, '/data/sales.register/export')).status, 403, 'export needs dashboard.export');
  assert.equal((await get(token, '/data/hr.payroll')).status, 403, 'payroll needs compensation permission');
  const emp = await get(token, '/data/emp.list'); assert.ok(!emp.body.columns.some(c => c.k === 'sal'), 'salary column removed');
});

test('cashier: only own shift KPIs, no modules', async () => {
  const { token } = await login('MSD', 'counter2.site01');
  const h = await get(token, '/dashboard/home'); assert.equal(h.status, 200);
  assert.deepEqual(h.body.kpis.map(k => k.key).sort(), ['MY_ABV', 'MY_ATTACH', 'MY_CASH_VAR', 'MY_SHIFT_SALES', 'MY_TARGET', 'MY_TASKS', 'MY_UPT', 'SHIFT_CLOSE']);
  assert.equal(h.body.kpis.find(k => k.key === 'MY_SHIFT_SALES').v, 55000);
  assert.equal((await get(token, '/dashboard/modules/m01')).status, 403);
  assert.equal((await get(token, '/data/my.shift')).status, 200);
});

test('licensee: portfolio without tenant; tenant data only via audited X-Tenant-Code', async () => {
  const { token } = await login('PLATFORM', 'licensee@veriteqcliq.in');
  const h = await get(token, '/dashboard/home'); assert.equal(h.status, 200);
  const arr = h.body.kpis.find(k => k.key === 'ARR'); assert.equal(arr.v, 1800000);
  assert.ok(h.body.kpis.find(k => k.key === 'NRR').v > 1);
  assert.equal((await get(token, '/data/plat.tenants')).status, 200);
  assert.equal((await get(token, '/data/risk.events')).status, 400, 'needs a tenant');
  assert.equal((await get(token, '/data/risk.events', { 'X-Tenant-Code': 'MSD' })).status, 200);
  const owner = await login('MSD', 'md@msdfashions.in');
  const x = await get(owner.token, '/dashboard/kpis', { 'X-Tenant-Code': 'OTHER' }); assert.equal(x.status, 200, 'header ignored for tenant users (tenant comes from token)');
});

test('approvals: maker ≠ checker, execute once, idempotent replay', async () => {
  const { token } = await login('MSD', 'md@msdfashions.in');
  const list = await get(token, '/approvals'); assert.equal(list.status, 200); assert.ok(list.body.approvals.length >= 1);
  const pv = await post(token, '/actions/purchase.po.create/preview', { payload: { poId: 1 } }); assert.equal(pv.status, 200); assert.equal(pv.body.amount, 486000);
  const d = await post(token, '/approvals/AP-1041/decide', { decision: 'approve', idempotencyKey: 'k1' }); assert.equal(d.status, 200, JSON.stringify(d.body)); assert.equal(d.body.status, 'Executed');
  const again = await post(token, '/approvals/AP-1041/decide', { decision: 'approve', idempotencyKey: 'k1' }); assert.equal(again.body.replay, true);
  const other = await post(token, '/approvals/AP-1041/decide', { decision: 'approve', idempotencyKey: 'k2' }); assert.equal(other.status, 409);
});

test('Ask CLIQ AI answers from governed KPIs only', async () => {
  const { token } = await login('MSD', 'md@msdfashions.in');
  const r = await post(token, '/dashboard/ask', { q: 'How are net sales vs last year?' });
  assert.equal(r.status, 200); assert.ok(r.body.kpis.some(k => k.key === 'NET_SALES')); assert.ok(r.body.grounded);
});
