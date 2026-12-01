'use strict';
/**
 * Provision (or upgrade) a tenant database and register it in the platform DB.
 *   npm run db:provision-tenant -- --code ACME --name "Acme Retail" --db RCQ_T_ACME [--seed-demo] [--plan Enterprise --seats 50]
 * Idempotent: schema scripts use IF OBJECT_ID / CREATE OR ALTER; re-running upgrades views & procs.
 */
const { runFile, ensureDatabase, tenantPoolFor, log, db, env } = require('./lib');
const kpiService = require('../src/services/kpiService');
const { MODULES } = require('../src/catalog/modules');

const TENANT_SCRIPTS = ['tenant/10_tenant_core_schema.sql', 'tenant/11_tenant_dash_schema.sql', 'tenant/12_tenant_views_procs.sql', 'tenant/13_tenant_config_seed.sql', 'tenant/14_tenant_demo_seed.sql'];

async function syncWidgets(pool) {
  const rows = [];
  for (const m of MODULES) {
    m.kpis.forEach(k => rows.push({ w: `${m.key}.kpi.${k}`, m: m.key, t: 'kpi', c: 'KpiCard', k, d: null, r: 60, route: `/m/${m.key}` }));
    [...m.cards, ...m.analytics].forEach((b, i) => b.dataset && rows.push({ w: `${m.key}.${b.type}.${i}.${b.dataset}`.slice(0, 80), m: m.key, t: b.type, c: b.type === 'chart' ? `Chart:${b.kind}` : 'DataTable', k: null, d: b.dataset, r: 300, route: `/m/${m.key}` }));
    m.grids.forEach(g => rows.push({ w: `${m.key}.grid.${g}`, m: m.key, t: 'grid', c: 'DataTable', k: null, d: g, r: 300, route: `/m/${m.key}?view=grid` }));
  }
  await db.query(pool, `MERGE dash.DashboardWidgetMaster AS t
    USING (SELECT * FROM OPENJSON(@j) WITH (w NVARCHAR(80), m NVARCHAR(10), t NVARCHAR(20), c NVARCHAR(60), k NVARCHAR(60), d NVARCHAR(60), r INT, route NVARCHAR(200))) s ON t.WidgetKey=s.w
    WHEN MATCHED THEN UPDATE SET ModuleKey=s.m, WidgetType=s.t, ComponentKey=s.c, KPIKey=s.k, DatasetKey=s.d, RefreshSeconds=s.r, DrilldownRoute=s.route
    WHEN NOT MATCHED THEN INSERT(WidgetKey,ModuleKey,WidgetType,ComponentKey,KPIKey,DatasetKey,PermissionKey,RefreshSeconds,DrilldownRoute,VersionNo,IsActive)
      VALUES(s.w,s.m,s.t,s.c,s.k,s.d,'dashboard.view',s.r,s.route,1,1);`, { j: JSON.stringify(rows) });
  return rows.length;
}

async function provision({ code, name, dbName, seedDemo = false, plan = 'Enterprise', seats = 25, fee = 0, industry = 'Retail', city = null }) {
  await ensureDatabase(dbName);
  const pool = tenantPoolFor(dbName);
  for (const f of TENANT_SCRIPTS) await runFile(pool, f);
  if (seedDemo) { await (await pool).request().batch('EXEC dash.usp_SeedDemoData'); log('demo data generated (dash.usp_SeedDemoData)'); }
  log(`KPI definitions synced: ${await kpiService.syncDefinitions(pool)}`);
  log(`widgets synced: ${await syncWidgets(pool)}`);
  await db.query(db.platformPool(), `
    MERGE plat.Tenant AS t USING (SELECT @code TenantCode) s ON t.TenantCode=s.TenantCode
    WHEN MATCHED THEN UPDATE SET Name=@name, DbName=@db, IsActive=1
    WHEN NOT MATCHED THEN INSERT(TenantCode,Name,Industry,City,PlanCode,SeatLimit,AnnualFee,RenewalDate,DbName) VALUES(@code,@name,@ind,@city,@plan,@seats,@fee,DATEADD(YEAR,1,CAST(GETDATE() AS DATE)),@db);
    INSERT plat.TenantModule(TenantId,ModuleKey,IsEnabled)
    SELECT t.TenantId, m.ModuleKey, 1 FROM plat.Tenant t CROSS JOIN plat.Module m
    WHERE t.TenantCode=@code AND m.ModuleKey<>'m00' AND NOT EXISTS(SELECT 1 FROM plat.TenantModule x WHERE x.TenantId=t.TenantId AND x.ModuleKey=m.ModuleKey);`,
  { code: code.toUpperCase(), name, db: dbName, ind: industry, city, plan, seats, fee });
  log(`tenant ${code.toUpperCase()} registered → ${dbName}`);
  await (await pool).close();
}

if (require.main === module) {
  const a = process.argv.slice(2); const arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const code = arg('code') || env.demo.tenantCode; const dbName = arg('db') || (code === env.demo.tenantCode ? env.demo.tenantDb : `RCQ_T_${code.toUpperCase()}`);
  provision({ code, name: arg('name') || code, dbName, seedDemo: a.includes('--seed-demo'), plan: arg('plan') || 'Enterprise', seats: +(arg('seats') || 25) })
    .then(() => { log('done'); process.exit(0); }).catch(e => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
}
module.exports = { provision, syncWidgets };
