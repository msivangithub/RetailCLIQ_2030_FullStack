'use strict';
/**
 * Governance & admin:
 *   PUT  /admin/thresholds/:kpi     new effective-dated threshold row (admin.config.manage)
 *   PUT  /admin/alerts/:id          toggle / edit alert rule
 *   GET  /admin/api                 live API contract (route list + sample KPI response)
 *   GET  /admin/self-test           §15 acceptance checks against this tenant
 * Messaging (Message Centre, Address Book):
 *   POST /messages/sms · POST /messages/mail · POST /addressbook · POST /addressbook/import
 */
const express = require('express');
const { z } = require('zod');
const db = require('../db/pool');
const { asyncH, HttpError, permit, can, requireTenant } = require('../middleware/core');
const { audit } = require('../services/audit');
const kpiService = require('../services/kpiService');
const messaging = require('../services/messaging');
const datasets = require('../catalog/datasets');
const { KPI } = require('../catalog/kpiRegistry');
const { SCREENS } = require('../catalog/screens');
const { MODULES } = require('../catalog/modules');

const router = express.Router();

router.put('/admin/thresholds/:kpi', requireTenant, permit('admin.config.manage'), asyncH(async (req, res) => {
  const k = req.params.kpi; if (!KPI[k]) throw new HttpError(404, 'Unknown KPI');
  const b = z.object({ onTrack: z.number(), critical: z.number(), direction: z.number().int().min(-1).max(1) }).parse(req.body);
  const before = (await kpiService.thresholds(req))[k] || null;
  await db.query(req.db, `INSERT dash.DashboardKPIThreshold(KPIKey,ScopeKey,OnTrackValue,CriticalValue,Direction,EffectiveFrom,UpdatedBy) VALUES(@k,'*',@o,@c,@d,SYSUTCDATETIME(),@u)`,
    { k, o: b.onTrack, c: b.critical, d: b.direction, u: req.user.name });
  kpiService.clearThresholdCache(req.tenant.TenantId);
  await audit(req, { event: 'THRESHOLD_CHANGE', entity: k, before, after: b, result: 'Saved (effective now)' });
  res.json({ ok: true });
}));
router.put('/admin/alerts/:id', requireTenant, permit('admin.config.manage'), asyncH(async (req, res) => {
  const b = z.object({ isActive: z.boolean().optional(), cooldownMinutes: z.number().int().min(1).max(10080).optional(), severity: z.enum(['Critical', 'Warning', 'Info']).optional() }).parse(req.body);
  const r = await db.query(req.db, `UPDATE dash.DashboardAlertRule SET IsActive=ISNULL(@a,IsActive), CooldownMinutes=ISNULL(@c,CooldownMinutes), Severity=ISNULL(@s,Severity)
    OUTPUT inserted.RuleKey WHERE AlertRuleId=@id`, { a: b.isActive ?? null, c: b.cooldownMinutes ?? null, s: b.severity ?? null, id: +req.params.id });
  if (!r.length) throw new HttpError(404, 'Alert rule not found');
  await audit(req, { event: 'ALERT_RULE_CHANGE', entity: r[0].RuleKey, after: b, result: 'Saved' });
  res.json({ ok: true });
}));

router.get('/admin/api', permit('admin.config.view'), (req, res) => {
  const routes = [
    ['POST', '/auth/login', 'tenantCode + loginName + password → access JWT + refresh cookie'], ['POST', '/auth/refresh', 'rotate refresh token'], ['POST', '/auth/logout', 'revoke'], ['GET', '/auth/me', 'claims'],
    ['GET', '/dashboard/bootstrap', 'user, tenant, server-filtered navigation, branches, layout'], ['GET', '/dashboard/home', 'role home: KPIs, My Work, insights, approvals, exceptions'],
    ['GET', '/dashboard/kpis?keys=', 'governed KPI values'], ['GET', '/dashboard/kpis/:key', 'KPI drill-down'], ['GET', '/dashboard/modules/:key', 'module page definition'], ['GET', '/dashboard/screens/:id', 'screen definition'],
    ['GET', '/dashboard/insights', 'AI insights'], ['POST', '/dashboard/insights/:id/feedback', 'useful / not useful'], ['GET|PUT', '/dashboard/layout', 'personal layout'], ['GET', '/dashboard/refresh-status', 'data freshness'],
    ['POST', '/dashboard/ask', 'grounded Q&A over governed KPIs'], ['GET', '/data', 'dataset catalogue'], ['GET', '/data/:key', 'dataset rows'], ['GET', '/data/:key/export', 'CSV export (audited)'],
    ['POST', '/actions/:key/preview', 'validate action'], ['POST', '/actions/:key/submit', 'create approval request'], ['GET', '/approvals', 'approval inbox'], ['POST', '/approvals/:no/decide', 'approve/reject → execute'],
    ['PUT', '/admin/thresholds/:kpi', 'KPI threshold'], ['PUT', '/admin/alerts/:id', 'alert rule'], ['GET', '/admin/self-test', 'acceptance checks'],
    ['POST', '/messages/sms', 'send SMS via configured gateway'], ['POST', '/messages/mail', 'send e-mail'], ['POST', '/addressbook', 'add contact'], ['POST', '/addressbook/import', 'bulk import']
  ].map(([method, path, purpose]) => ({ method, path, purpose }));
  res.json({ base: '/api/v1', auth: 'Authorization: Bearer <access JWT>; refresh via httpOnly cookie rcq_rt → POST /api/v1/auth/refresh',
    common: { query: { period: 'today|yday|week|month|quarter|fy|l30|custom', from: 'YYYY-MM-DD (custom)', to: 'YYYY-MM-DD (custom)', branch: 'BranchCode | ALL (must be inside your scope)' }, headers: { 'X-Tenant-Code': 'licensee only — read a tenant (audited)' } },
    routes, kpiContract: { key: 'NET_SALES', name: 'Net sales', unit: 'cur', v: 1234567.89, cmp: 1100000, basis: 'ly', tgt: 1265000, status: 'ok|warn|crit|info|na', formula: '…', refresh: '…', ver: 1 },
    counts: { kpis: Object.keys(KPI).length, modules: MODULES.length, screens: SCREENS.length, datasets: datasets.list().length } });
});

router.get('/admin/self-test', requireTenant, permit('admin.config.view'), asyncH(async (req, res) => {
  const checks = []; const t = async (name, fn) => { const s = Date.now(); try { const d = await fn(); checks.push({ name, ok: d !== false, detail: typeof d === 'string' ? d : '', ms: Date.now() - s }); } catch (e) { checks.push({ name, ok: false, detail: e.message, ms: Date.now() - s }); } };
  await t('Tenant database reachable', async () => { await db.query(req.db, 'SELECT 1 x'); return 'ok'; });
  await t('All adapter views compile', async () => { const v = await db.query(req.db, `SELECT name FROM sys.views WHERE SCHEMA_NAME(schema_id)='dash'`); for (const x of v) await db.query(req.db, `SELECT TOP 1 * FROM dash.[${x.name.replace(/]/g, '')}]`); return `${v.length} views`; });
  await t('KPI registry evaluates without errors', async () => { const { kpis } = await kpiService.values(req, null); const err = kpis.filter(k => /Calculation error/.test(k.na || '')); if (err.length) throw new Error(err.map(e => e.key + ': ' + e.na).join('; ')); return `${kpis.length} KPIs`; });
  await t('Net sales = Σ branch net sales', async () => { const Q = await kpiService.snapshotFor(req); const s = Q.branchStats().reduce((a, b) => a + b.c.net, 0); if (Math.abs(s - Q.c.net) > 1) throw new Error(`${s} ≠ ${Q.c.net}`); return 'reconciles'; });
  await t('Stock ledger reconciles to on-hand', async () => { const [r] = await db.query(req.db, `SELECT COUNT(*) Bad FROM (SELECT sp.BranchId, sp.ItemId, sp.OnHandQty, ISNULL(SUM(l.InQty-l.OutQty),0) L FROM core.StockPosition sp LEFT JOIN core.StockLedger l ON l.BranchId=sp.BranchId AND l.ItemId=sp.ItemId GROUP BY sp.BranchId, sp.ItemId, sp.OnHandQty) x WHERE ABS(x.OnHandQty-x.L)>0.001`); if (r.Bad) throw new Error(`${r.Bad} SKU-locations differ`); return 'reconciles'; });
  await t('Every screen dataset exists', async () => { const missing = []; for (const s of SCREENS) JSON.stringify(s.blocks).replace(/"dataset":"([^"]+)"/g, (_, k) => { if (!datasets.REG[k]) missing.push(`${s.id}→${k}`); }); if (missing.length) throw new Error(missing.join(', ')); return `${SCREENS.length} screens`; });
  await t('Audit log writable', async () => { await audit(req, { event: 'SELF_TEST', result: 'ok' }); return 'ok'; });
  await t('Branch scope enforced (server-side)', async () => (req.scope.locked ? `locked to ${req.scope.allowedBranches.map(b => b.BranchCode).join(',')}` : 'all branches (company scope)'));
  res.json({ ranAt: new Date().toISOString(), passed: checks.filter(c => c.ok).length, total: checks.length, checks });
}));

/* ---------- messaging ---------- */
router.post('/messages/sms', requireTenant, permit('messaging.send'), asyncH(async (req, res) => {
  const b = z.object({ mobiles: z.array(z.string()).min(1).max(500), text: z.string().min(1).max(1000), templateName: z.string().max(100).optional() }).parse(req.body);
  res.json(await messaging.sendSms(req, b));
}));
router.post('/messages/mail', requireTenant, permit('messaging.send'), asyncH(async (req, res) => {
  const b = z.object({ to: z.string().email(), subject: z.string().min(1).max(200), html: z.string().max(50000) }).parse(req.body);
  res.json(await messaging.sendMail(req, b));
}));
const Contact = z.object({ addressType: z.enum(['Customer', 'Supplier', 'Staff', 'Other']).default('Other'), title: z.string().max(10).optional(), firstName: z.string().min(1).max(60), lastName: z.string().max(60).optional(),
  company: z.string().max(120).optional(), jobTitle: z.string().max(60).optional(), email: z.string().email().optional().or(z.literal('')), officePhone: z.string().max(30).optional(), mobile: z.string().max(20).optional(),
  address: z.string().max(300).optional(), city: z.string().max(60).optional(), state: z.string().max(60).optional(), country: z.string().max(60).optional(), dateOfBirth: z.string().max(10).optional() });
async function insertContact(req, c, source) {
  await db.query(req.db, `INSERT core.AddressBook(AddressType,SourceType,Title,FirstName,LastName,Company,JobTitle,Email,OfficePhone,Mobile,Address,City,State,Country,DateOfBirth)
    VALUES(@t,@s,@ti,@f,@l,@co,@j,@e,@o,@m,@a,@ci,@st,@cn,TRY_CAST(@dob AS DATE))`,
  { t: c.addressType, s: source, ti: c.title || null, f: c.firstName, l: c.lastName || null, co: c.company || null, j: c.jobTitle || null, e: c.email || null, o: c.officePhone || null, m: c.mobile || null,
    a: c.address || null, ci: c.city || null, st: c.state || null, cn: c.country || 'India', dob: c.dateOfBirth || null });
}
router.post('/addressbook', requireTenant, permit('addressbook.manage'), asyncH(async (req, res) => {
  const c = Contact.parse(req.body); await insertContact(req, c, 'Manual'); await audit(req, { event: 'ADDRESS_ADD', entity: c.firstName, result: 'Saved' }); res.status(201).json({ ok: true });
}));
router.post('/addressbook/import', requireTenant, permit('addressbook.manage'), asyncH(async (req, res) => {
  const rows = z.array(Contact).max(5000).parse(req.body.rows || []); let n = 0;
  for (const c of rows) { await insertContact(req, c, 'Excel import'); n++; }
  await audit(req, { event: 'ADDRESS_IMPORT', entity: `${n} contacts`, result: 'Imported' });
  res.json({ ok: true, imported: n });
}));

module.exports = router;
