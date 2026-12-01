'use strict';
/**
 * Dataset registry — every grid, chart and drill-down in the UI reads a dataset
 * by key through GET /api/v1/data/:key. A dataset is either
 *   - sql:     parameterised T-SQL against dash.vw_* / core.* (tenant) or plat.* (platform)
 *   - compute: a function over the governed snapshot (same numbers as the KPI cards)
 * Column spec 'Field:Header:type' — types: txt cur cur0 num dec pct pct2 date dt st code bool.
 * Security applied centrally in run():
 *   - module permission (dataset.mod must be in the user's modules; 'ws' = any user)
 *   - branch scope: SQL gets @brs (CSV of allowed+selected branch ids) — use $BR(col)
 *   - PII columns masked without customer.pii.view; pay columns removed without payroll.compensation.view
 */
const db = require('../../db/pool');
const { HttpError, can } = require('../../middleware/core');
const { iso } = require('../../services/period');

const REG = {};
function D(key, def) { REG[key] = { key, ...def, columns: parseCols(def.cols) }; }
function parseCols(spec) {
  if (!spec) return null;
  return spec.split('|').map(s => { const [k, h, t, ...flags] = s.split(':'); return { k, h: h || k, t: t || 'txt', pii: flags.includes('pii'), pay: flags.includes('pay') }; });
}
const BR = col => `${col} IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@brs, ','))`;
const sqlOf = s => s.replace(/\$BR\(([^)]+)\)/g, (_, c) => BR(c));

const maskVal = (v, t) => {
  if (v == null || v === '') return v; const s = String(v);
  if (/@/.test(s)) return s.replace(/^(.).*(@.*)$/, '$1•••$2');
  return s.length > 4 ? '••••••' + s.slice(-4) : '••••';
};

/** A dataset may be read by anyone who can open its own module OR any module/screen that displays it. */
let REFS = null;
function referencedBy() {
  if (REFS) return REFS;
  REFS = {}; const addRef = (k, m) => { (REFS[k] = REFS[k] || new Set()).add(m); };
  const walk = (o, m) => JSON.stringify(o).replace(/"(?:dataset|drill)":"([^"]+)"/g, (_, k) => { addRef(k, m); return ''; });
  for (const m of require('../modules').MODULES) { walk([m.cards, m.analytics], m.key); m.grids.forEach(g => addRef(g, m.key)); }
  for (const s of require('../screens').SCREENS) walk(s.blocks, s.mod);
  return REFS;
}
function canReadDataset(req, d) {
  const mods = req.user.mods || [];
  const ok = m => m === 'ws' ? true : m === 'adm' ? can(req, 'admin.config.view') : m === 'shift' ? can(req, 'pos.shift.view') : mods.includes(m);
  if (!d.mod || ok(d.mod)) return true;
  return [...(referencedBy()[d.key] || [])].some(ok);
}

async function run(req, key, opts = {}) {
  const d = REG[key]; if (!d) throw new HttpError(404, `Unknown dataset ${key}`);
  if (!canReadDataset(req, d)) throw new HttpError(403, 'Dataset outside your modules', 'FORBIDDEN');
  if (d.perm && !can(req, d.perm)) throw new HttpError(403, `Missing permission ${d.perm}`, 'FORBIDDEN');
  if (d.db !== 'platform' && !req.db) throw new HttpError(400, 'Select a tenant first', 'NO_TENANT');

  const P = req.period; const q = req.query || {};
  let rows, cols = d.columns, extra = {};
  if (d.compute) {
    const out = await d.compute({ req, P, q, Q: opts.Q || (d.snapshot !== false ? await opts.getQ() : null) });
    if (Array.isArray(out)) rows = out; else { rows = out.rows; if (out.cols) cols = parseCols(out.cols); extra = out.extra || {}; }
  } else {
    const params = {
      from: P.from, to: P.to, today: P.today, lyFrom: P.ly.from, lyTo: P.ly.to, prevFrom: P.prev.from, prevTo: P.prev.to,
      brs: (req.scope.branchIds || []).join(','), all: req.scope.all ? 1 : 0, login: req.user.login, role: req.user.role, uid: req.user.sub,
      id: q.id != null ? String(q.id) : null, f1: q.f1 != null ? String(q.f1) : null, f2: q.f2 != null ? String(q.f2) : null,
      ...(d.params ? d.params(req, q) : {})
    };
    const pool = d.db === 'platform' ? db.platformPool() : req.db;
    rows = await db.query(pool, sqlOf(d.sql), params);
  }
  // column-level security
  const canPii = can(req, 'customer.pii.view'), canPay = can(req, 'payroll.compensation.view');
  if (cols) {
    const hidden = cols.filter(c => c.pay && !canPay).map(c => c.k);
    if (hidden.length) { cols = cols.filter(c => !hidden.includes(c.k)); rows = rows.map(r => { const o = { ...r }; hidden.forEach(h => delete o[h]); return o; }); }
    const pii = cols.filter(c => c.pii).map(c => c.k);
    if (pii.length && !canPii) rows = rows.map(r => { const o = { ...r }; pii.forEach(k => { o[k] = maskVal(o[k]); }); return o; });
  }
  if (!cols && rows.length) cols = Object.keys(rows[0]).map(k => ({ k, h: k, t: typeof rows[0][k] === 'number' ? 'num' : 'txt' }));
  const limit = Math.min(+q.limit || d.limit || 5000, 20000);
  return { key, title: d.title, columns: cols || [], rows: rows.slice(0, limit), total: rows.length, truncated: rows.length > limit, masked: !canPii, ...extra,
    asOf: new Date().toISOString(), period: P ? { from: iso(P.from), to: iso(P.to), label: P.label } : null };
}

const list = () => Object.values(REG).map(d => ({ key: d.key, title: d.title, mod: d.mod, kind: d.compute ? 'computed' : 'sql', db: d.db || 'tenant', columns: d.columns }));

module.exports = { D, REG, run, list, BR, canReadDataset };

// register all dataset groups
require('./computed');
require('./commerce');
require('./supply');
require('./finance');
require('./people');
require('./platform');
