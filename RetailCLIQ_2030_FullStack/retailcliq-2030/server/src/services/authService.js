'use strict';
/**
 * Tenant login model
 * ------------------
 *  login = (tenantCode, loginName, password)
 *   • tenantCode "PLATFORM" → licensee/platform users (plat.AppUser.TenantId IS NULL)
 *   • any other code        → that tenant's users only (TenantId must match)
 *  Passwords are bcrypt hashes. N failed logins lock the account for M minutes.
 *  Access token  : short-lived JWT carrying tenant, roles, permissions, modules, data scope.
 *  Refresh token : opaque random value in an httpOnly cookie; only its SHA-256 is stored;
 *                  rotated on every refresh; revoked on logout.
 *  Claims are rebuilt from the database on every refresh, so permission changes apply within one access-token lifetime.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../db/pool');
const { HttpError } = require('../middleware/core');
const { authEvent } = require('./audit');

const ROLE_PRIORITY = ['licensee', 'owner', 'accounts', 'purchase', 'inventory', 'crm', 'hr', 'specialist', 'branch', 'cashier'];
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

async function findUser(tenantCode, loginName) {
  const isPlatform = !tenantCode || String(tenantCode).toUpperCase() === 'PLATFORM';
  const rows = await db.query(db.platformPool(), `
    SELECT u.UserId, u.TenantId, u.LoginName, u.DisplayName, u.Email, u.Title, u.PasswordHash, u.IsActive, u.FailedLoginCount, u.LockedUntil,
           t.TenantCode, t.Name AS TenantName, t.IsActive AS TenantActive, t.DbName
      FROM plat.AppUser u LEFT JOIN plat.Tenant t ON t.TenantId = u.TenantId
     WHERE u.LoginName = @login AND ${isPlatform ? 'u.TenantId IS NULL' : 't.TenantCode = @code'}`,
  { login: String(loginName || '').trim(), code: String(tenantCode || '').toUpperCase() });
  return rows[0] || null;
}

async function buildClaims(userId) {
  const sets = await db.queryMulti(db.platformPool(), `
    SELECT u.UserId, u.TenantId, u.LoginName, u.DisplayName, u.Email, u.Title, t.TenantCode, t.Name AS TenantName, t.PlanCode
      FROM plat.AppUser u LEFT JOIN plat.Tenant t ON t.TenantId = u.TenantId WHERE u.UserId = @id;
    SELECT r.RoleKey, r.Name, r.LevelCode, r.Family, r.ScopeType, r.DefaultCardsCsv FROM plat.UserRole ur JOIN plat.Role r ON r.RoleId = ur.RoleId WHERE ur.UserId = @id;
    SELECT PermissionKey FROM plat.vw_UserPermission WHERE UserId = @id;
    SELECT ModuleKey FROM plat.vw_UserModule WHERE UserId = @id ORDER BY ModuleKey;
    SELECT BranchCode, CounterCode FROM plat.UserScope WHERE UserId = @id;`, { id: userId });
  const [[u], roles, perms, mods, scopes] = sets;
  if (!u) throw new HttpError(401, 'User not found');
  roles.sort((a, b) => ROLE_PRIORITY.indexOf(a.RoleKey) - ROLE_PRIORITY.indexOf(b.RoleKey));
  const primary = roles[0] || { RoleKey: 'none', LevelCode: '-', Family: 'No role', ScopeType: 'COMPANY', DefaultCardsCsv: '' };
  const branchCodes = scopes.filter(s => s.BranchCode).map(s => s.BranchCode);
  const counter = (scopes.find(s => s.CounterCode) || {}).CounterCode || null;
  return {
    sub: u.UserId, tid: u.TenantId, tcode: u.TenantCode || 'PLATFORM', tname: u.TenantName || 'Platform', plan: u.PlanCode || null,
    name: u.DisplayName, login: u.LoginName, email: u.Email, title: u.Title,
    role: primary.RoleKey, roles: roles.map(r => r.RoleKey), lvl: primary.LevelCode, fam: primary.Family, scopeType: primary.ScopeType,
    perms: perms.map(p => p.PermissionKey), mods: mods.map(m => m.ModuleKey),
    scope: { branches: branchCodes.length ? branchCodes : null, counter },
    cards: (primary.DefaultCardsCsv || '').split(',').filter(Boolean)
  };
}

function signAccess(claims) {
  return jwt.sign(claims, env.jwtSecret, { expiresIn: env.jwtAccessTtl, issuer: 'retailcliq-2030' });
}

async function issueRefresh(userId, ip, replacedHash = null) {
  const token = crypto.randomBytes(48).toString('base64url');
  const hash = sha256(token);
  await db.query(db.platformPool(), `INSERT plat.RefreshToken(UserId,TokenHash,ExpiresAt,CreatedIp) VALUES(@u,@h,DATEADD(DAY,@d,SYSUTCDATETIME()),@ip);
     ${replacedHash ? 'UPDATE plat.RefreshToken SET RevokedAt = SYSUTCDATETIME(), ReplacedByHash = @h WHERE TokenHash = @old;' : ''}`,
  { u: userId, h: hash, d: env.refreshTtlDays, ip, old: replacedHash });
  return token;
}

async function login({ tenantCode, loginName, password, ip, ua }) {
  if (!loginName || !password) throw new HttpError(400, 'User ID and password are required');
  const u = await findUser(tenantCode, loginName);
  const fail = async (detail) => {
    await authEvent({ tenantId: u ? u.TenantId : null, userId: u ? u.UserId : null, login: loginName, type: 'LOGIN_FAIL', ip, ua, detail });
    throw new HttpError(401, 'Invalid tenant, user ID or password', 'LOGIN_FAILED'); // generic: no user enumeration
  };
  if (!u) return fail('unknown user/tenant');
  if (u.TenantId && !u.TenantActive) return fail('tenant inactive');
  if (!u.IsActive) return fail('user inactive');
  if (u.LockedUntil && new Date(u.LockedUntil) > new Date()) {
    await authEvent({ tenantId: u.TenantId, userId: u.UserId, login: loginName, type: 'LOCKED', ip, ua });
    throw new HttpError(423, 'Account temporarily locked after repeated failures. Try again later.', 'LOCKED');
  }
  const ok = await bcrypt.compare(password, u.PasswordHash);
  if (!ok) {
    await db.query(db.platformPool(), `UPDATE plat.AppUser SET FailedLoginCount = FailedLoginCount + 1,
         LockedUntil = CASE WHEN FailedLoginCount + 1 >= @max THEN DATEADD(MINUTE,@lock,SYSUTCDATETIME()) ELSE LockedUntil END WHERE UserId = @id`,
    { id: u.UserId, max: env.security.maxFailedLogins, lock: env.security.lockMinutes });
    return fail('bad password');
  }
  await db.query(db.platformPool(), `UPDATE plat.AppUser SET FailedLoginCount = 0, LockedUntil = NULL, LastLoginAt = SYSUTCDATETIME() WHERE UserId = @id`, { id: u.UserId });
  const claims = await buildClaims(u.UserId);
  const refresh = await issueRefresh(u.UserId, ip);
  await authEvent({ tenantId: u.TenantId, userId: u.UserId, login: loginName, type: 'LOGIN_OK', ip, ua });
  return { accessToken: signAccess(claims), refresh, user: claims };
}

async function refresh(token, ip) {
  if (!token) throw new HttpError(401, 'No session', 'NO_SESSION');
  const hash = sha256(token);
  const rows = await db.query(db.platformPool(), `SELECT rt.UserId, rt.ExpiresAt, rt.RevokedAt, u.IsActive, t.IsActive AS TenantActive
      FROM plat.RefreshToken rt JOIN plat.AppUser u ON u.UserId = rt.UserId LEFT JOIN plat.Tenant t ON t.TenantId = u.TenantId WHERE rt.TokenHash = @h`, { h: hash });
  const r = rows[0];
  if (!r) throw new HttpError(401, 'Session not found', 'NO_SESSION');
  if (r.RevokedAt) {           // token reuse → revoke the whole family for safety
    await db.query(db.platformPool(), `UPDATE plat.RefreshToken SET RevokedAt = SYSUTCDATETIME() WHERE UserId = @u AND RevokedAt IS NULL`, { u: r.UserId });
    throw new HttpError(401, 'Session revoked', 'SESSION_REVOKED');
  }
  if (new Date(r.ExpiresAt) < new Date() || !r.IsActive || r.TenantActive === false) throw new HttpError(401, 'Session expired', 'SESSION_EXPIRED');
  const claims = await buildClaims(r.UserId);
  const next = await issueRefresh(r.UserId, ip, hash);
  return { accessToken: signAccess(claims), refresh: next, user: claims };
}

async function logout(token) {
  if (!token) return;
  await db.query(db.platformPool(), `UPDATE plat.RefreshToken SET RevokedAt = SYSUTCDATETIME() WHERE TokenHash = @h AND RevokedAt IS NULL`, { h: sha256(token) });
}

async function demoLogins() {
  return db.query(db.platformPool(), `
    SELECT ISNULL(t.TenantCode,'PLATFORM') AS tenantCode, u.LoginName AS loginName, u.DisplayName AS name, u.Title AS title, r.RoleKey AS roleKey, r.LevelCode AS lvl, r.Family AS family
      FROM plat.AppUser u LEFT JOIN plat.Tenant t ON t.TenantId = u.TenantId
      CROSS APPLY (SELECT TOP 1 r.* FROM plat.UserRole ur JOIN plat.Role r ON r.RoleId = ur.RoleId WHERE ur.UserId = u.UserId ORDER BY r.RoleId) r
     WHERE u.IsActive = 1 AND (u.TenantId IS NULL OR t.TenantCode = @code) ORDER BY r.RoleId`, { code: env.demo.tenantCode });
}

module.exports = { login, refresh, logout, buildClaims, signAccess, demoLogins, sha256 };
