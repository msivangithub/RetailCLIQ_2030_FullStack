'use strict';
/* Re-generate demo data relative to today:  npm run db:seed-demo [-- --db RCQ_T_MSD] */
const { tenantPoolFor, log, env } = require('./lib');
(async () => {
  const a = process.argv.slice(2); const i = a.indexOf('--db'); const dbName = i >= 0 ? a[i + 1] : env.demo.tenantDb;
  const pool = await tenantPoolFor(dbName);
  await pool.request().batch('EXEC dash.usp_SeedDemoData'); log(`demo data regenerated in ${dbName}`); await pool.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
