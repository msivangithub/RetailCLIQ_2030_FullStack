'use strict';
/* Upsert KPI definitions, default thresholds and widget catalogue into every active tenant DB:  npm run db:sync-kpis */
const { tenantPoolFor, log, db } = require('./lib');
const kpiService = require('../src/services/kpiService');
const { syncWidgets } = require('./provision-tenant');
(async () => {
  const tenants = await db.query(db.platformPool(), `SELECT TenantCode, DbName FROM plat.Tenant WHERE IsActive=1 AND DB_ID(DbName) IS NOT NULL`);
  for (const t of tenants) { const p = tenantPoolFor(t.DbName); log(`${t.TenantCode}: ${await kpiService.syncDefinitions(p)} KPIs, ${await syncWidgets(p)} widgets`); await (await p).close(); }
  await db.closeAll(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
