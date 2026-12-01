'use strict';
/**
 * KPI service: evaluates registry KPIs against a snapshot, applies tenant
 * threshold overrides (dash.DashboardKPIThreshold), enforces module access and
 * builds the drill-down detail (branch breakdown, 14-day trend, definition).
 */
const db = require('../db/pool');
const { KPI, ORDER, evaluate, list } = require('../catalog/kpiRegistry');
const { buildSnapshot, buildPlatformSnapshot } = require('./snapshot');
const insights = require('./insights');
const { HttpError } = require('../middleware/core');

const thrCache = new Map();
async function thresholds(req) {
  if (!req.db) return {};
  const k = req.tenant.TenantId; const hit = thrCache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.v;
  const rows = await db.query(req.db, `SELECT KPIKey, OnTrackValue, CriticalValue, Direction FROM dash.DashboardKPIThreshold t
     WHERE ScopeKey='*' AND EffectiveFrom <= SYSUTCDATETIME()
       AND EffectiveFrom = (SELECT MAX(EffectiveFrom) FROM dash.DashboardKPIThreshold x WHERE x.KPIKey=t.KPIKey AND x.ScopeKey='*' AND x.EffectiveFrom <= SYSUTCDATETIME())`);
  const v = Object.fromEntries(rows.map(r => [r.KPIKey, { th: [+r.OnTrackValue, +r.CriticalValue], dir: r.Direction }]));
  thrCache.set(k, { v, at: Date.now() });
  return v;
}
const clearThresholdCache = tid => thrCache.delete(tid);

/** Which KPI keys may this user see? (module access; shift KPIs only for pos.shift.view) */
function allowedKey(req, key) {
  const d = KPI[key]; if (!d) return false;
  if (d.mod === 'shift') return req.user.permSet.has('pos.shift.view');
  return (req.user.mods || []).includes(d.mod);
}

async function snapshotFor(req) {
  const platformOnly = !req.db;
  const Q = platformOnly ? emptyQ() : await buildSnapshot(req);
  if ((req.user.mods || []).includes('m00')) Q.plat = await buildPlatformSnapshot();
  if (!Q.insights) Q.insights = platformOnly ? insights.generate(Q, req.user.role) : await insights.forUser(req, Q);
  return Q;
}
/** minimal snapshot when the licensee has no tenant selected (platform KPIs only) */
function emptyQ() {
  const z = { s: 0, r: 0, n: 0, f: 0, net: 0, gm: 0 };
  return { P: { today: new Date() }, fc: { out: [], acc: 0, model: '' }, totals: [], festival: [], branchStats: () => [], st: [], transfers: [], anomalies: [], risk: [],
    party: {}, cust: {}, promos: [], emp: [], tax: {}, fin: {}, c: z, l: z, p: z, branches: [], brs: [], fcMult: 1, exits: 0, platformOnly: true };
}

/** Licensee without a tenant selected: tenant KPIs are shown as "open a tenant" instead of being evaluated. */
function evalFor(k, Q, thr) {
  if (Q.platformOnly && KPI[k].mod !== 'm00') { const d = KPI[k]; return { key: k, mod: d.mod, name: d.n, unit: d.u, formula: d.f, refresh: d.r, ai: !!d.ai, dir: d.dir ?? 0, ver: d.ver, v: null, na: 'Open a tenant to see this KPI', status: 'na' }; }
  return evaluate(k, Q, thr);
}
async function values(req, keys) {
  const Q = await snapshotFor(req); const thr = await thresholds(req);
  const want = (keys && keys.length ? keys : ORDER).filter(k => allowedKey(req, k));
  return { asOf: new Date().toISOString(), period: periodOut(req), scope: scopeOut(req), kpis: want.map(k => evalFor(k, Q, thr[k])), Q };
}

async function detail(req, key) {
  if (!KPI[key]) throw new HttpError(404, 'Unknown KPI');
  if (!allowedKey(req, key)) throw new HttpError(403, 'KPI outside your modules', 'FORBIDDEN');
  const Q = await snapshotFor(req); const thr = await thresholds(req);
  const main = evalFor(key, Q, thr[key]);
  let branches = [];
  if (req.db && KPI[key].mod !== 'm00' && KPI[key].mod !== 'shift' && Q.branches.length > 1) {
    for (const b of Q.branches) {
      try { const Qb = await buildSnapshot(req, [b.BranchId]); const r = evaluate(key, Qb, thr[key]); branches.push({ branch: b.Name, code: b.BranchCode, v: r.v, cmp: r.cmp, status: r.status }); }
      catch { branches.push({ branch: b.Name, code: b.BranchCode, v: null, status: 'na' }); }
    }
  }
  const versions = req.db ? await db.query(req.db, `SELECT TOP 5 FormulaVersion, UpdatedAt FROM dash.DashboardKPIDefinition WHERE KPIKey=@k`, { k: key }).catch(() => []) : [];
  return { kpi: main, branches, versions, period: periodOut(req), scope: scopeOut(req) };
}

const periodOut = req => req.period ? { key: req.period.key, label: req.period.label, from: req.period.from, to: req.period.to, live: req.period.live } : null;
const scopeOut = req => req.scope ? { branches: (req.scope.branches || []).map(b => ({ id: b.BranchId, code: b.BranchCode, name: b.Name })), all: req.scope.all, locked: req.scope.locked } : null;

/** Upsert registry definitions + default thresholds into a tenant DB (npm run db:sync-kpis). */
async function syncDefinitions(pool) {
  const defs = list().map(d => ({ k: d.key, n: d.n, m: d.mod, u: d.u, f: d.f, r: d.r, dir: d.dir ?? 0, ai: d.ai ? 1 : 0, ver: d.ver, on: d.th ? d.th[0] : null, cr: d.th ? d.th[1] : null }));
  await db.query(pool, `
    MERGE dash.DashboardKPIDefinition AS t
    USING (SELECT * FROM OPENJSON(@j) WITH (k NVARCHAR(60), n NVARCHAR(120), m NVARCHAR(10), u NVARCHAR(10), f NVARCHAR(400), r NVARCHAR(60), dir INT, ai BIT, ver INT)) AS s
    ON t.KPIKey = s.k
    WHEN MATCHED THEN UPDATE SET Name=s.n, ModuleKey=s.m, Unit=s.u, Formula=s.f, RefreshClass=s.r, Direction=s.dir, IsAI=s.ai, FormulaVersion=s.ver, UpdatedAt=SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT(KPIKey,Name,ModuleKey,Unit,Formula,FormulaVersion,RefreshClass,Direction,IsAI,IsActive) VALUES(s.k,s.n,s.m,s.u,s.f,s.ver,s.r,s.dir,s.ai,1);
    INSERT dash.DashboardKPIThreshold(KPIKey,ScopeKey,OnTrackValue,CriticalValue,Direction,EffectiveFrom,UpdatedBy)
    SELECT s.k,'*',s.onv,s.cr,s.dir,'2000-01-01','system'
    FROM OPENJSON(@j) WITH (k NVARCHAR(60), onv DECIMAL(18,4) '$.on', cr DECIMAL(18,4), dir INT) s
    WHERE s.onv IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dash.DashboardKPIThreshold x WHERE x.KPIKey=s.k AND x.ScopeKey='*');`, { j: JSON.stringify(defs) });
  return defs.length;
}

module.exports = { values, detail, evalFor, snapshotFor, thresholds, clearThresholdCache, allowedKey, syncDefinitions, periodOut, scopeOut };
