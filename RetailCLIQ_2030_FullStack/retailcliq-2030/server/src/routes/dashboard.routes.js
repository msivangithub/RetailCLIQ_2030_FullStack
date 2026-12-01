'use strict';
/**
 * Dashboard API (blueprint §10):
 *   GET  /bootstrap                  user, tenant, navigation (server-filtered), periods, branches, layout
 *   GET  /kpis?keys=A,B              governed KPI values for the current scope/period
 *   GET  /kpis/:key                  KPI drill-down (definition, branch breakdown)
 *   GET  /modules/:key               module page definition (cards / grids / analytics)
 *   GET  /screens/:id                drill-down screen definition
 *   GET  /home                       role home: My Work, cards, insights, approvals, exceptions
 *   GET  /insights                   AI insights for the user
 *   POST /insights/:id/feedback      👍 / 👎 (model tuning)
 *   GET/PUT /layout                  DashboardUserLayout
 *   GET  /refresh-status             data freshness per source
 *   POST /ask                        "Ask CLIQ AI" — grounded answers from governed KPIs only
 */
const express = require('express');
const { z } = require('zod');
const db = require('../db/pool');
const { asyncH, HttpError, can, requireTenant } = require('../middleware/core');
const kpiService = require('../services/kpiService');
const { audit } = require('../services/audit');
const { MODULES, byKey } = require('../catalog/modules');
const { SCREENS, byId } = require('../catalog/screens');
const { KPI } = require('../catalog/kpiRegistry');
const { PERIODS } = require('../services/period');
const { sum } = require('../services/snapshot');

const router = express.Router();

/* ---------- access helpers ---------- */
function canScreen(req, s) {
  if (s.mod === 'ws') return req.user.role !== 'cashier' || s.id === 'ws:settings';
  if (s.mod === 'adm') return can(req, 'admin.config.view');
  if (s.mod === 'shift') return can(req, 'pos.shift.view');
  return (req.user.mods || []).includes(s.mod);
}
const screenStub = s => ({ id: s.id, mod: s.mod, title: s.title, classic: !!s.classic });

function navigation(req) {
  const mods = MODULES.filter(m => (req.user.mods || []).includes(m.key));
  const screens = SCREENS.filter(s => canScreen(req, s));
  const nav = [];
  nav.push({ group: 'Workspace', items: [{ id: 'home', title: 'My dashboard', route: '/' }, ...screens.filter(s => s.mod === 'ws').map(s => ({ id: s.id, title: s.title, route: `/s/${s.id}` }))] });
  if (can(req, 'pos.shift.view')) nav.push({ group: 'My counter', items: screens.filter(s => s.mod === 'shift').map(s => ({ id: s.id, title: s.title, route: `/s/${s.id}` })) });
  const groups = [...new Set(mods.map(m => m.group))];
  for (const g of groups) nav.push({ group: g, modules: mods.filter(m => m.group === g).map(m => ({ key: m.key, name: m.name, icon: m.icon, route: `/m/${m.key}`,
    screens: screens.filter(s => s.mod === m.key).map(screenStub) })) });
  const classic = screens.filter(s => s.classic && s.mod !== 'shift');
  if (classic.length) nav.push({ group: 'Classic MyAccounts', items: classic.map(s => ({ id: s.id, title: s.title, route: `/s/${s.id}`, mod: s.mod })) });
  const adm = screens.filter(s => s.mod === 'adm');
  if (adm.length) nav.push({ group: 'Governance & admin', items: adm.map(s => ({ id: s.id, title: s.title, route: `/s/${s.id}` })) });
  return nav;
}

async function loadLayout(req) {
  if (!req.db) return null;
  const r = await db.query(req.db, `SELECT LayoutJson, VersionNo FROM dash.DashboardUserLayout WHERE UserId=@u AND DashboardKey='home'`, { u: req.user.sub });
  return r.length ? { ...JSON.parse(r[0].LayoutJson), version: r[0].VersionNo } : null;
}

/* ---------- bootstrap ---------- */
router.get('/bootstrap', asyncH(async (req, res) => {
  const { permSet, ...user } = req.user;
  let tenants = [];
  if (!req.user.tid && can(req, 'platform.tenant.view'))
    tenants = await db.query(db.platformPool(), `SELECT TenantCode, Name, PlanCode, IsActive, CAST(CASE WHEN DB_ID(DbName) IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS Provisioned FROM plat.Tenant ORDER BY Name`);
  res.json({
    user, tenant: req.tenant ? { code: req.tenant.TenantCode, name: req.tenant.Name, currency: req.tenant.CurrencyCode, fyStartMonth: req.tenant.FyStartMonth } : null,
    platformView: !!req.platformImpersonation, tenants,
    nav: navigation(req), periods: PERIODS,
    branches: (req.scope.allowedBranches || []).map(b => ({ id: b.BranchId, code: b.BranchCode, name: b.Name, area: b.Area })), branchLocked: !!req.scope.locked,
    layout: await loadLayout(req).catch(() => null),
    defaultCards: user.cards || []
  });
  if (req.platformImpersonation) audit(req, { event: 'TENANT_VIEW', entity: req.tenant.TenantCode, result: 'Opened by licensee' });
}));

/* ---------- KPIs ---------- */
router.get('/kpis', asyncH(async (req, res) => {
  const keys = req.query.keys ? String(req.query.keys).split(',').filter(Boolean) : null;
  const { Q, ...out } = await kpiService.values(req, keys); res.json(out);
}));
router.get('/kpis/:key', asyncH(async (req, res) => { res.json(await kpiService.detail(req, req.params.key)); }));

/* ---------- module + screen definitions ---------- */
router.get('/modules/:key', asyncH(async (req, res) => {
  const m = byKey[req.params.key]; if (!m) throw new HttpError(404, 'Unknown module');
  if (!(req.user.mods || []).includes(m.key)) throw new HttpError(403, 'Module outside your role', 'FORBIDDEN');
  res.json({ ...m, kpis: m.kpis.filter(k => kpiService.allowedKey(req, k)), screens: SCREENS.filter(s => s.mod === m.key && canScreen(req, s)).map(screenStub) });
}));
router.get('/screens/:id', asyncH(async (req, res) => {
  const s = byId[req.params.id]; if (!s) throw new HttpError(404, 'Unknown screen');
  if (!canScreen(req, s)) throw new HttpError(403, 'Screen outside your permissions', 'FORBIDDEN');
  const mod = byKey[s.mod];
  res.json({ ...s, module: mod ? { key: mod.key, name: mod.name } : null, siblings: SCREENS.filter(x => x.mod === s.mod && canScreen(req, x)).map(screenStub) });
}));

/* ---------- exceptions (same rules as the prototype, from live data) ---------- */
function exceptions(Q, req) {
  const L = []; const mods = req.user.mods || []; const push = (m, sev, t, route) => { if (mods.includes(m)) L.push({ m, sev, t, route }); };
  const so = Q.st.filter(x => x.q <= 2 && x.s30 > 0).length; if (so) push('m09', so > 15 ? 'crit' : 'warn', `${so} selling SKUs at ≤2 units`, '/m/m09');
  if (+Q.proc.OverduePo) push('m10', 'warn', `${Q.proc.OverduePo} purchase orders overdue`, '/s/m10:po');
  const br = Q.cases.filter(c => c.Breached).length; if (br) push('m15', 'warn', `${br} service cases breached SLA`, '/s/m15:sla');
  if (+Q.fin.BankUnmatched) push('m12', 'warn', `${Q.fin.BankUnmatched} unreconciled bank items`, '/s/m12:bank');
  if (+Q.tax.EinvFailed) push('m13', 'crit', `${Q.tax.EinvFailed} e-invoices failed IRN generation`, '/s/m13:einv');
  for (const r of Q.risk.filter(x => x.Severity === 'crit')) push(r.ModuleKey, 'crit', `${r.EventType}`, '/s/m17:register');
  for (const s of Q.staleBranches) if (Q.live) push('m04', 'info', `${s} footfall sensor stale`, '/m/m04');
  const brk = sum(Q.wh.tasks || [], t => +t.Breaching); if (brk) push('m11', 'warn', `${brk} warehouse tasks breaching SLA`, '/s/m11:board');
  for (const a of Q.anomalies.slice(0, 3)) push('m16', 'crit', `${a.kind} · ${(Q.branches.find(b => b.BranchId === a.branchId) || {}).Name} · ${new Date(a.date).toDateString().slice(4, 10)}`, '/s/m16:insight');
  return L;
}

/* ---------- role home ---------- */
router.get('/home', asyncH(async (req, res) => {
  const layout = await loadLayout(req).catch(() => null);
  const cards = (layout && layout.cards && layout.cards.length ? layout.cards : req.user.cards || []).filter(k => kpiService.allowedKey(req, k));
  const { Q, kpis, period, scope, asOf } = await kpiService.values(req, cards);
  const approvals = req.db ? await require('../services/approvals').list(req, 'Open') : [];
  const myWork = [];
  if (approvals.length) myWork.push({ t: `${approvals.length} approval${approvals.length > 1 ? 's' : ''} waiting`, sub: approvals.filter(a => a.SlaHours - a.AgeHours <= 4).length + ' due ≤ 4h', route: '/s/ws:approvals', sev: 'warn' });
  const risks = (Q.insights || []).filter(x => x.sev === 'risk'); if (risks.length) myWork.push({ t: `${risks.length} AI risks in your scope`, sub: risks[0].t, route: risks[0].route, sev: 'crit' });
  const ex = req.db && !Q.platformOnly ? exceptions(Q, req) : [];
  if (ex.length) myWork.push({ t: `${ex.length} exceptions`, sub: ex[0].t, route: '/s/ws:notif', sev: ex.some(e => e.sev === 'crit') ? 'crit' : 'warn' });
  const trend = req.db && !Q.platformOnly ? Q.sp('s').map((v, i, a) => ({ d: i - a.length + 1, v })) : [];
  const activity = req.db ? await db.query(req.db, `SELECT TOP 8 CreatedAt, UserName, EventType, EntityRef, Result FROM dash.DashboardAuditLog ORDER BY CreatedAt DESC`).catch(() => []) : [];
  res.json({ asOf, period, scope, kpis, myWork, insights: Q.insights || [], approvals: approvals.slice(0, 8), exceptions: ex, trend, activity,
    platform: Q.plat ? { tenants: Q.plat.tenants.map(t => ({ code: t.TenantCode, name: t.Name, health: t.health, used: t.used, lic: t.lic, fee: +t.AnnualFee, g: t.g, renewDays: t.renewDays, amc: t.AmcStatus })) } : null,
    layout: layout || { mode: 'cards' } });
}));
router.get('/exceptions', requireTenant, asyncH(async (req, res) => { const Q = await kpiService.snapshotFor(req); res.json({ exceptions: exceptions(Q, req) }); }));

/* ---------- insights ---------- */
router.get('/insights', asyncH(async (req, res) => {
  const Q = await kpiService.snapshotFor(req); const m = req.query.module;
  res.json({ insights: (Q.insights || []).filter(x => !m || x.m === m) });
}));
router.post('/insights/:id/feedback', requireTenant, asyncH(async (req, res) => {
  const b = z.object({ useful: z.boolean(), comment: z.string().max(400).optional() }).parse(req.body);
  await db.query(req.db, `INSERT dash.DashboardInsightFeedback(InsightId,UserId,Useful,Comment) VALUES(@i,@u,@f,@c)`, { i: req.params.id.slice(0, 40), u: req.user.sub, f: b.useful, c: b.comment || null });
  audit(req, { event: 'INSIGHT_FEEDBACK', entity: req.params.id, result: b.useful ? 'useful' : 'not useful' });
  res.json({ ok: true });
}));

/* ---------- layout ---------- */
router.get('/layout', asyncH(async (req, res) => res.json({ layout: await loadLayout(req), defaults: req.user.cards || [] })));
router.put('/layout', requireTenant, asyncH(async (req, res) => {
  if (!can(req, 'dashboard.layout.manage')) throw new HttpError(403, 'Missing permission dashboard.layout.manage', 'FORBIDDEN');
  const b = z.object({ cards: z.array(z.string().max(60)).max(24).optional(), mode: z.enum(['cards', 'grid', 'analytics']).optional(), period: z.string().max(20).optional(), theme: z.enum(['light', 'dark']).optional(), reset: z.boolean().optional() }).parse(req.body);
  if (b.reset) { await db.query(req.db, `DELETE dash.DashboardUserLayout WHERE UserId=@u AND DashboardKey='home'`, { u: req.user.sub }); audit(req, { event: 'LAYOUT_SAVE', widget: 'home', result: 'Reset to role default' }); return res.json({ ok: true, layout: null }); }
  if (b.cards) { const bad = b.cards.filter(k => !kpiService.allowedKey(req, k)); if (bad.length) throw new HttpError(403, `KPIs outside your modules: ${bad.join(', ')}`, 'FORBIDDEN'); }
  const cur = (await loadLayout(req)) || {}; const next = { cards: b.cards ?? cur.cards, mode: b.mode ?? cur.mode, period: b.period ?? cur.period, theme: b.theme ?? cur.theme };
  await db.query(req.db, `MERGE dash.DashboardUserLayout AS t USING (SELECT @u UserId, 'home' DashboardKey) s ON t.UserId=s.UserId AND t.DashboardKey=s.DashboardKey
    WHEN MATCHED THEN UPDATE SET LayoutJson=@j, VersionNo=t.VersionNo+1, UpdatedAt=SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT(UserId,DashboardKey,LayoutJson,VersionNo) VALUES(@u,'home',@j,1);`, { u: req.user.sub, j: JSON.stringify(next) });
  audit(req, { event: 'LAYOUT_SAVE', widget: 'home', before: cur, after: next, result: 'Saved' });
  res.json({ ok: true, layout: next });
}));

/* ---------- freshness ---------- */
router.get('/refresh-status', requireTenant, asyncH(async (req, res) => {
  res.json({ sources: await db.query(req.db, `SELECT r.SourceName, r.RefreshSla, r.CompletedAt, r.Status, r.SourceWatermark FROM dash.DashboardRefreshLog r
    WHERE r.RefreshId IN (SELECT MAX(RefreshId) FROM dash.DashboardRefreshLog GROUP BY SourceName) ORDER BY r.SourceName`) });
}));

/* ---------- Ask CLIQ AI (grounded, deterministic) ---------- */
const STOP = new Set('what is the how much many are was were show me my our for of in on to and a an vs versus this last today week month year please tell give'.split(' '));
router.post('/ask', asyncH(async (req, res) => {
  const { q } = z.object({ q: z.string().min(2).max(300) }).parse(req.body);
  const words = q.toLowerCase().replace(/[^a-z0-9% ]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));
  const scored = Object.values(KPI).filter(d => kpiService.allowedKey(req, d.key)).map(d => {
    const hay = `${d.key.replace(/_/g, ' ')} ${d.n} ${d.f}`.toLowerCase(); let s = 0;
    for (const w of words) { if (d.n.toLowerCase().includes(w)) s += 3; else if (hay.includes(w)) s += 1; }
    return { d, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4);
  if (!scored.length) return res.json({ answer: 'I could not match that to a governed KPI in your modules. Try asking about sales, margin, stock, receivables, attendance or a module name.', kpis: [], grounded: true });
  const Q = await kpiService.snapshotFor(req); const thr = await kpiService.thresholds(req);
  const vals = scored.map(x => kpiService.evalFor(x.d.key, Q, thr[x.d.key]));
  const f = (r) => r.v == null ? 'not available' : r.unit.startsWith('cur') ? `₹${Math.round(r.v).toLocaleString('en-IN')}` : /pct/.test(r.unit) ? `${(r.v * 100).toFixed(1)}%` : typeof r.v === 'number' ? (+r.v.toFixed(2)).toLocaleString('en-IN') : r.v;
  const lines = vals.map(r => `${r.name}: ${f(r)}${r.cmp != null && typeof r.v === 'number' ? ` (${r.basis === 'ly' ? 'LY' : 'comparison'} ${f({ ...r, v: r.cmp })})` : ''} — ${({ ok: 'on track', warn: 'watch', crit: 'critical', na: 'no data', info: 'monitor' })[r.status]}.`);
  audit(req, { event: 'ASK_AI', entity: q.slice(0, 120), result: vals.map(v => v.key).join(',') });
  res.json({ answer: `For ${req.period.label}${req.scope && !req.scope.all ? ' (' + req.scope.branches.map(b => b.Name).join(', ') + ')' : ''}:\n` + lines.join('\n'), kpis: vals, grounded: true,
    note: 'Answers are computed only from governed KPI definitions and your data scope — no free-text generation.' });
}));

module.exports = router;
module.exports.canScreen = canScreen;
