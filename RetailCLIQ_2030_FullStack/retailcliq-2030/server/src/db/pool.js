'use strict';
/**
 * Connection management for the multi-tenant model:
 *   - one pool for the PLATFORM database (tenants, users, roles, sessions)
 *   - one lazily-created pool per TENANT database (cached, keyed by server+db)
 * All queries are parameterised; never interpolate user input into SQL.
 */
const sql = require('mssql');
const env = require('../config/env');

const baseConfig = (database, server) => ({
  server: server || env.db.server,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database,
  // useUTC:false → JS Dates are read/written in the API server's local time zone, so DATE values
  // (business dates) round-trip unchanged. Run the API with TZ set to the business time zone (e.g. TZ=Asia/Kolkata).
  options: { encrypt: env.db.encrypt, trustServerCertificate: env.db.trustServerCertificate, enableArithAbort: true, useUTC: false },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
  requestTimeout: 30000,
  connectionTimeout: 15000
});

let platformPoolPromise = null;
const tenantPools = new Map();

function platformPool() {
  if (!platformPoolPromise) {
    platformPoolPromise = new sql.ConnectionPool(baseConfig(env.db.platformDb)).connect()
      .catch(err => { platformPoolPromise = null; throw err; });
  }
  return platformPoolPromise;
}

/** @param {{DbName:string, DbServer?:string}} tenant */
function tenantPool(tenant) {
  if (!tenant || !tenant.DbName) throw Object.assign(new Error('Tenant database not resolved'), { status: 400 });
  if (!/^[A-Za-z0-9_]+$/.test(tenant.DbName)) throw Object.assign(new Error('Invalid tenant database name'), { status: 500 });
  const key = `${tenant.DbServer || env.db.server}|${tenant.DbName}`;
  if (!tenantPools.has(key)) {
    const p = new sql.ConnectionPool(baseConfig(tenant.DbName, tenant.DbServer)).connect()
      .catch(err => { tenantPools.delete(key); throw err; });
    tenantPools.set(key, p);
  }
  return tenantPools.get(key);
}

/** Bind a plain object of params; type inferred, overridable with {type, value}. */
function bind(request, params = {}) {
  for (const [name, raw] of Object.entries(params)) {
    if (raw && typeof raw === 'object' && 'type' in raw && 'value' in raw) request.input(name, raw.type, raw.value);
    else if (raw instanceof Date) request.input(name, sql.Date, raw);
    else if (typeof raw === 'number') request.input(name, Number.isInteger(raw) ? sql.Int : sql.Float, raw);
    else if (typeof raw === 'boolean') request.input(name, sql.Bit, raw);
    else if (raw == null) request.input(name, sql.NVarChar, null);
    else request.input(name, sql.NVarChar(sql.MAX), String(raw));
  }
  return request;
}

async function query(poolOrPromise, text, params) {
  const pool = await poolOrPromise;
  const r = await bind(pool.request(), params).query(text);
  return r.recordset || [];
}
async function queryMulti(poolOrPromise, text, params) {
  const pool = await poolOrPromise;
  const r = await bind(pool.request(), params).query(text);
  return r.recordsets || [];
}
async function exec(poolOrPromise, proc, params) {
  const pool = await poolOrPromise;
  const r = await bind(pool.request(), params).execute(proc);
  return r.recordset || [];
}
/** Run fn(tx) inside a transaction; commits on success, rolls back on error. */
async function withTx(poolOrPromise, fn) {
  const pool = await poolOrPromise;
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const out = await fn({
      query: async (text, params) => (await bind(new sql.Request(tx), params).query(text)).recordset || []
    });
    await tx.commit();
    return out;
  } catch (e) {
    try { await tx.rollback(); } catch (_) { /* already rolled back */ }
    throw e;
  }
}

async function closeAll() {
  const all = [platformPoolPromise, ...tenantPools.values()].filter(Boolean);
  await Promise.allSettled(all.map(async p => (await p).close()));
}

module.exports = { sql, platformPool, tenantPool, query, queryMulti, exec, withTx, closeAll, baseConfig };
