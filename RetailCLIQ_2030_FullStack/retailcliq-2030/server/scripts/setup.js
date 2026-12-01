'use strict';
/**
 * One-shot setup for a fresh SQL Server:
 *   1. create + migrate the PLATFORM database (plat.*)
 *   2. provision the demo tenant database with generated demo data
 *   3. create the licensee user and one demo user per role (bcrypt passwords = DEMO_PASSWORD)
 *   4. add portfolio tenants (licensee dashboard) with usage, cost and support data
 *   npm run db:setup            (safe to re-run; use --no-demo-data to skip regenerating demo data)
 */
const crypto = require('crypto');
const { runFile, ensureDatabase, log, db, env } = require('./lib');
const { provision } = require('./provision-tenant');
const { upsertUser } = require('./create-user');

const T = env.demo.tenantCode; const PW = env.demo.password;
const DEMO_USERS = [
  ['PLATFORM', 'licensee@veriteqcliq.in', 'M S Narayana', 'licensee', 'Licensee · VeriteQCliQ Solutions'],
  [T, 'md@msdfashions.in', 'Ravi Kumar Reddy', 'owner', 'Managing Director'],
  [T, 'site01@msdfashions.in', 'Roshan Jameer', 'branch', 'Store Manager · SITE 01 Nagole', ['BMS10001']],
  [T, 'accounts@msdfashions.in', 'Prasad Murthy', 'accounts', 'Accounts Manager · Head Office'],
  [T, 'purchase@msdfashions.in', 'Kiran Goud', 'purchase', 'Purchase Manager · Head Office'],
  [T, 'stores@msdfashions.in', 'Venkat Naidu', 'inventory', 'Inventory Controller · Central WH'],
  [T, 'crm@msdfashions.in', 'Keerthi Sharma', 'crm', 'CRM & Marketing Lead'],
  [T, 'hr@msdfashions.in', 'Divya Rao', 'hr', 'HR & Payroll Manager'],
  [T, 'category@msdfashions.in', 'Anitha Varma', 'specialist', 'Category & Pricing Manager'],
  [T, 'counter2.site01', 'Sravani Kotha', 'cashier', 'Cashier · SITE 01 · Counter C2', ['BMS10001'], 'C2']
];
// portfolio tenants shown on the licensee dashboard (registered, not provisioned — run db:provision-tenant to give them a DB)
const PORTFOLIO = [
  ['BALAJI', 'Balaji Textiles', 'Textiles', 'Warangal', 'Standard', 25, 360000, 300000, 10, 'Overdue', 10, -0.05],
  ['SRIRAM', 'Sri Ram Pharma Distributors', 'Pharma', 'Vijayawada', 'Professional', 40, 720000, 600000, 55, 'Active', 38, 0.22],
  ['FRESHMART', 'FreshMart Supermarkets', 'Food & Grocery', 'Hyderabad', 'Enterprise', 120, 2160000, 1680000, 140, 'Active', 118, 0.31],
  ['KALANJALI', 'Kalanjali Handlooms', 'Textiles', 'Hyderabad', 'Professional', 50, 840000, 780000, 28, 'Due', 34, 0.06],
  ['NOVAFOOT', 'Nova Footwear', 'Footwear', 'Bengaluru', 'Standard', 15, 240000, null, 200, 'Active', 15, 0.48]
];

(async () => {
  const skipData = process.argv.includes('--no-demo-data');
  log('Platform database:', env.db.platformDb);
  await ensureDatabase(env.db.platformDb);
  await runFile(db.platformPool(), 'platform/01_platform_schema.sql');
  await runFile(db.platformPool(), 'platform/02_platform_seed.sql');

  log('Demo tenant:', T, '→', env.demo.tenantDb);
  await provision({ code: T, name: 'MSD Fashions Pvt Ltd', dbName: env.demo.tenantDb, seedDemo: !skipData, plan: 'Enterprise', seats: 25, fee: 1440000, industry: 'Fashion retail', city: 'Hyderabad' });
  await db.query(db.platformPool(), `UPDATE plat.Tenant SET AnnualFeeLy=1200000, RenewalDate=DATEADD(DAY,74,CAST(GETDATE() AS DATE)), AmcStatus='Active' WHERE TenantCode=@c`, { c: T });

  for (const [tenant, login, name, role, title, branches = [], counter = null] of DEMO_USERS) {
    await upsertUser({ tenant, login, name, role, password: PW, branches, counter, title });
    log(`user ${tenant}/${login} (${role})`);
  }

  for (const [code, name, ind, city, plan, seats, fee, feeLy, renewIn, amc, used] of PORTFOLIO) {
    await db.query(db.platformPool(), `MERGE plat.Tenant AS t USING (SELECT @c TenantCode) s ON t.TenantCode=s.TenantCode
      WHEN MATCHED THEN UPDATE SET Name=@n, Industry=@i, City=@ci, PlanCode=@p, SeatLimit=@s, AnnualFee=@f, AnnualFeeLy=@fl, RenewalDate=DATEADD(DAY,@r,CAST(GETDATE() AS DATE)), AmcStatus=@a
      WHEN NOT MATCHED THEN INSERT(TenantCode,Name,Industry,City,PlanCode,SeatLimit,AnnualFee,AnnualFeeLy,RenewalDate,AmcStatus,DbName) VALUES(@c,@n,@i,@ci,@p,@s,@f,@fl,DATEADD(DAY,@r,CAST(GETDATE() AS DATE)),@a,CONCAT('RCQ_T_',@c));`,
    { c: code, n: name, i: ind, ci: city, p: plan, s: seats, f: fee, fl: feeLy, r: renewIn, a: amc });
    const [{ TenantId, Have }] = await db.query(db.platformPool(), `SELECT TenantId, (SELECT COUNT(*) FROM plat.AppUser u WHERE u.TenantId=t.TenantId) Have FROM plat.Tenant t WHERE TenantCode=@c`, { c: code });
    const dummyHash = '$2a$11$' + crypto.randomBytes(40).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 53); // unusable hash — these seats cannot log in
    for (let i = Have; i < used; i++) await db.query(db.platformPool(), `INSERT plat.AppUser(TenantId,LoginName,DisplayName,PasswordHash) VALUES(@t,@l,@n,@h)`, { t: TenantId, l: `user${String(i + 1).padStart(3, '0')}`, n: `${code} user ${i + 1}`, h: dummyHash });
    log(`portfolio tenant ${code} (${used}/${seats} seats)`);
  }

  // usage, cost, adoption and support data for every tenant (12 months)
  await db.query(db.platformPool(), `
    DELETE plat.TenantUsageMonthly; DELETE plat.TenantCostMonthly; DELETE plat.SupportTicket;
    ;WITH m AS (SELECT TOP 13 ROW_NUMBER() OVER(ORDER BY (SELECT 1))-1 n FROM sys.objects)
    INSERT plat.TenantUsageMonthly(TenantId,MonthStart,ActiveUsers,Logins,GmvAmount)
    SELECT t.TenantId, DATEADD(MONTH,-m.n,DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)),
      (SELECT COUNT(*) FROM plat.AppUser u WHERE u.TenantId=t.TenantId),
      (SELECT COUNT(*) FROM plat.AppUser u WHERE u.TenantId=t.TenantId)*(18+ABS(CHECKSUM(t.TenantId,m.n))%14),
      ROUND(t.AnnualFee*55*POWER(1+ISNULL((t.AnnualFee-ISNULL(t.AnnualFeeLy,t.AnnualFee*0.7))/NULLIF(t.AnnualFee,0),0.1),(12-m.n)/12.0)*(0.92+(ABS(CHECKSUM(m.n,t.TenantId))%16)/100.0),0)
    FROM plat.Tenant t CROSS JOIN m;
    INSERT plat.TenantCostMonthly(TenantId,MonthStart,InfraCost,AiCost)
    SELECT t.TenantId, DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1), 2500+u.n*310, 900+u.n*140
    FROM plat.Tenant t CROSS APPLY (SELECT COUNT(*) n FROM plat.AppUser x WHERE x.TenantId=t.TenantId) u;
    INSERT plat.TenantModule(TenantId,ModuleKey,IsEnabled)
    SELECT t.TenantId, m.ModuleKey, CASE WHEN t.PlanCode='Standard' AND m.SortOrder>9 THEN 0 ELSE 1 END FROM plat.Tenant t CROSS JOIN plat.Module m
    WHERE m.ModuleKey<>'m00' AND NOT EXISTS(SELECT 1 FROM plat.TenantModule x WHERE x.TenantId=t.TenantId AND x.ModuleKey=m.ModuleKey);
    UPDATE tm SET LastUsedAt = CASE WHEN ABS(CHECKSUM(tm.TenantId,tm.ModuleKey))%10 < CASE t.AmcStatus WHEN 'Overdue' THEN 3 ELSE 8 END THEN DATEADD(DAY,-(ABS(CHECKSUM(tm.ModuleKey))%20),SYSUTCDATETIME()) ELSE DATEADD(DAY,-90,SYSUTCDATETIME()) END
    FROM plat.TenantModule tm JOIN plat.Tenant t ON t.TenantId=tm.TenantId;
    INSERT plat.SupportTicket(TenantId,Title,Priority,Status,SlaHours,OpenedAt,FirstResponseAt,ResolvedAt)
    SELECT t.TenantId, CONCAT(CHOOSE(1+k.n%5,'Report mismatch','E-invoice IRN error','Login issue','Printer setup','Stock variance query'),' #',k.n), CHOOSE(1+k.n%3,'P1','P2','P3'),
      CASE WHEN k.n%3=0 THEN 'Resolved' WHEN k.n%3=1 THEN 'Open' ELSE 'In progress' END, CHOOSE(1+k.n%3,8,24,72),
      DATEADD(HOUR,-(6+ABS(CHECKSUM(t.TenantId,k.n))%90),SYSUTCDATETIME()), DATEADD(HOUR,-(2+ABS(CHECKSUM(t.TenantId,k.n))%5),SYSUTCDATETIME()),
      CASE WHEN k.n%3=0 THEN DATEADD(HOUR,-1,SYSUTCDATETIME()) END
    FROM plat.Tenant t CROSS JOIN (SELECT TOP 7 ROW_NUMBER() OVER(ORDER BY (SELECT 1)) n FROM sys.objects) k
    WHERE k.n <= CASE t.AmcStatus WHEN 'Overdue' THEN 7 WHEN 'Due' THEN 4 ELSE 3 END;
    INSERT plat.AuthEvent(TenantId,UserId,LoginName,EventType,Detail,CreatedAt)
    SELECT u.TenantId, u.UserId, u.LoginName, 'LOGIN_OK', 'seed', DATEADD(HOUR,-(ABS(CHECKSUM(u.UserId,k.n))%700),SYSUTCDATETIME())
    FROM plat.AppUser u CROSS JOIN (SELECT TOP 20 ROW_NUMBER() OVER(ORDER BY (SELECT 1)) n FROM sys.objects) k
    WHERE u.TenantId IS NOT NULL AND NOT EXISTS(SELECT 1 FROM plat.AuthEvent e WHERE e.Detail='seed' AND e.UserId=u.UserId);`);
  log('portfolio usage, cost, adoption and support data generated');

  log('');
  log(`Setup complete. Start the API (npm run dev) and the web app (cd ../client && npm run dev).`);
  log(`Sign in with tenant code ${T} (or PLATFORM for the licensee) and password ${PW}.`);
  await db.closeAll(); process.exit(0);
})().catch(e => { console.error('\nSETUP FAILED:', e.message); process.exit(1); }); // eslint-disable-line no-console
