'use strict';
/* Shared helpers for setup / provisioning scripts. */
const fs = require('fs');
const path = require('path');
const sql = require('mssql');
const env = require('../src/config/env');
const db = require('../src/db/pool');

const DB_DIR = path.resolve(__dirname, '../../database');
const log = (...a) => console.log('•', ...a); // eslint-disable-line no-console

/** Split a T-SQL script on GO batch separators (line containing only GO). */
const batches = text => text.replace(/\r\n/g, '\n').split(/^\s*GO\s*(?:--.*)?$/gim).map(s => s.trim()).filter(Boolean);

async function runFile(pool, file) {
  const text = fs.readFileSync(path.join(DB_DIR, file), 'utf8');
  const parts = batches(text); const p = await pool;
  for (let i = 0; i < parts.length; i++) {
    try { await p.request().batch(parts[i]); }
    catch (e) { throw new Error(`${file} batch ${i + 1}/${parts.length}: ${e.message}\n---\n${parts[i].slice(0, 400)}`); }
  }
  log(`${file} (${parts.length} batches)`);
}

async function ensureDatabase(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('Invalid database name ' + name);
  const master = await new sql.ConnectionPool(db.baseConfig('master')).connect();
  try {
    const r = await master.request().input('n', sql.NVarChar, name).query('SELECT DB_ID(@n) AS id');
    if (r.recordset[0].id == null) { await master.request().batch(`CREATE DATABASE [${name}]`); log(`created database ${name}`); }
    else log(`database ${name} exists`);
  } finally { await master.close(); }
}

const tenantPoolFor = (dbName, requestTimeout = 600000) => new sql.ConnectionPool({ ...db.baseConfig(dbName), requestTimeout }).connect();

module.exports = { runFile, ensureDatabase, tenantPoolFor, batches, log, env, db, sql, DB_DIR };
