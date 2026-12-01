'use strict';
/**
 * Security middleware: authentication (JWT), tenant resolution, permission
 * checks and branch-scope resolution. Every data route runs through
 * requireAuth → resolveTenant → resolveScope, so the server — not the UI —
 * decides what a user can see.
 */
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../db/pool');
const { parsePeriod } = require('../services/period');

class HttpError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
const asyncH = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ---------- authentication ---------- */
function requireAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Authentication required', 'NO_TOKEN'));
  try {
    req.user = jwt.verify(token, env.jwtSecret, { issuer: 'retailcliq-2030' });
    req.user.permSet = new Set(req.user.perms || []);
    return next();
  } catch (e) {
    return next(new HttpError(401, e.name === 'TokenExpiredError' ? 'Session expired' : 'Invalid token', 'BAD_TOKEN'));
  }
}
const can = (req, perm) => !!(req.user && req.user.permSet && req.user.permSet.has(perm));
const permit = (...perms) => (req, _res, next) =>
  perms.some(p => can(req, p)) ? next() : next(new HttpError(403, `Missing permission: ${perms.join(' | ')}`, 'FORBIDDEN'));
const canModule = (req, moduleKey) => (req.user.mods || []).includes(moduleKey);

/* ---------- tenant resolution ---------- */
const tenantCache = new Map(); // tenantId|code → {row, at}
async function loadTenant({ id, code }) {
  const key = id ? `id:${id}` : `code:${String(code).toUpperCase()}`;
  const hit = tenantCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.row;
  const rows = await db.query(db.platformPool(),
    `SELECT TenantId, TenantCode, Name, Industry, PlanCode, DbServer, DbName, IsActive, Timezone, CurrencyCode, FyStartMonth
       FROM plat.Tenant WHERE ${id ? 'TenantId = @v' : 'TenantCode = @v'}`, { v: id || String(code).toUpperCase() });
  const row = rows[0] || null;
  tenantCache.set(key, { row, at: Date.now() });
  return row;
}

/**
 * Tenant users: tenant comes from the token (tid) — never from the request.
 * Platform (licensee) users: may read ONE tenant via header X-Tenant-Code when
 * they hold platform.tenant.view; every such access is audited.
 */
const resolveTenant = asyncH(async (req, _res, next) => {
  let tenant = null;
  if (req.user.tid) {
    tenant = await loadTenant({ id: req.user.tid });
    if (!tenant || !tenant.IsActive) throw new HttpError(403, 'Tenant is inactive', 'TENANT_INACTIVE');
  } else {
    const code = req.headers['x-tenant-code'];
    if (code) {
      if (!can(req, 'platform.tenant.view')) throw new HttpError(403, 'Not allowed to open tenant data', 'FORBIDDEN');
      tenant = await loadTenant({ code });
      if (!tenant) throw new HttpError(404, 'Unknown tenant');
      req.platformImpersonation = true;
    }
  }
  req.tenant = tenant;
  req.db = tenant ? db.tenantPool(tenant) : null;
  next();
});
const requireTenant = (req, _res, next) => (req.db ? next() : next(new HttpError(400, 'Select a tenant first (X-Tenant-Code)', 'NO_TENANT')));

/* ---------- scope (branches / counter) + period ---------- */
const branchCache = new Map();
async function tenantBranches(req) {
  const key = req.tenant.TenantId;
  const hit = branchCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.rows;
  const rows = await db.query(req.db, `SELECT BranchId, BranchCode, Name, Area, Address, City, SqFt, OpenedOn, FootfallSource, FootfallLastReadingAt, IsComparable
                                         FROM dash.vw_Branch ORDER BY BranchId`);
  branchCache.set(key, { rows, at: Date.now() });
  return rows;
}

const resolveScope = asyncH(async (req, _res, next) => {
  req.period = parsePeriod(req.query, req.tenant ? req.tenant.FyStartMonth : 4);
  if (!req.db) { req.scope = { branchIds: [], all: true, branches: [] }; return next(); }
  const all = await tenantBranches(req);
  const allowedCodes = req.user.scope && req.user.scope.branches; // null = all branches
  const allowed = allowedCodes ? all.filter(b => allowedCodes.includes(b.BranchCode)) : all;
  if (!allowed.length) throw new HttpError(403, 'No branch in your data scope', 'NO_SCOPE');
  let chosen = allowed;
  const want = req.query.branch;
  if (want && want !== 'ALL') {
    chosen = allowed.filter(b => b.BranchCode === want || String(b.BranchId) === String(want));
    if (!chosen.length) throw new HttpError(403, 'Branch outside your data scope', 'SCOPE_VIOLATION');
  }
  req.scope = {
    branchIds: chosen.map(b => b.BranchId),
    branches: chosen,
    allBranches: all,
    allowedBranches: allowed,
    all: chosen.length === all.length,
    locked: !!allowedCodes,
    counter: req.user.scope ? req.user.scope.counter : null,
    login: req.user.login
  };
  next();
});

function errorHandler(err, req, res, _next) {
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', req.method, req.originalUrl, err); // eslint-disable-line no-console
  res.status(status).json({
    error: { code: err.code || (status >= 500 ? 'SERVER_ERROR' : 'ERROR'), message: status >= 500 && env.isProd ? 'Unexpected error' : err.message }
  });
}

module.exports = { HttpError, asyncH, requireAuth, permit, can, canModule, resolveTenant, requireTenant, resolveScope, errorHandler, tenantBranches, loadTenant };
