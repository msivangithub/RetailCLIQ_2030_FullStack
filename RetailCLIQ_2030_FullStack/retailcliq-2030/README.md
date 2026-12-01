# RetailCLIQ 2030 — Intelligence Hub (full stack)

React + Node.js/Express + Microsoft SQL Server. Multi-tenant, with role-based dashboards for every stakeholder from the licensee down to the billing counter. It is built from **RetailCLIQ_2030_Dashboard_Blueprint.docx** and **Dash_board_myaccounts.docx**.

| | |
|---|---|
| **Modules** | 18 (m00 Tenant Portfolio + m01–m17) |
| **Screens** | 102 in total: the blueprint's §7 drill-downs, every classic MyAccounts screen with all its tabs, workspace screens, governance/admin (§8–§17), and *My Shift* |
| **Governed KPIs** | 131. Each has a formula, unit, refresh class, direction and thresholds; values come from the server |
| **Datasets** | 138 grids/charts, all scoped and permission-checked on the server |
| **Roles** | licensee (L0), owner (L1), branch, accounts, purchase, inventory, CRM, HR, category & pricing (L2), cashier (L3) |
| **Views** | Every module has **Cards · Grid · Analytics** |

---

## 1. Folder layout

```
retailcliq-2030/
├── database/
│   ├── platform/01_platform_schema.sql   plat.* tenants, users, roles, permissions, modules, sessions, auth events
│   ├── platform/02_platform_seed.sql     41 permissions, 18 modules, 10 role templates, role→module/permission maps
│   ├── tenant/10_tenant_core_schema.sql  core.* business tables (demo / integration landing tables)
│   ├── tenant/11_tenant_dash_schema.sql  dash.* §8 tables: KPI definition/threshold/snapshot, widgets, layouts, alerts,
│   │                                     insights + feedback, action mapping, approvals, agent runs, refresh log, audit log
│   ├── tenant/12_tenant_views_procs.sql  dash.vw_* ADAPTER VIEWS + dash.usp_* procedures (the only read path of the API)
│   ├── tenant/13_tenant_config_seed.sql  action mapping (approval limits), alert rules, festival calendar
│   ├── tenant/14_tenant_demo_seed.sql    dash.usp_SeedDemoData — 2 years of consistent demo data relative to today
│   ├── mapping/20_map_existing_retailcliq.sql  templates to point the adapter views at a live MyAccounts DB (HBS dates)
│   ├── run_all.sh / run_all.ps1          sqlcmd alternative to `npm run db:setup`
├── server/                               Node.js 18+ / Express API
│   ├── src/app.js, server.js
│   ├── src/config/env.js                 environment + security defaults
│   ├── src/db/pool.js                    platform pool + one cached pool per tenant DB, parameterised queries only
│   ├── src/middleware/core.js            requireAuth → resolveTenant → resolveScope, permit(), error handler
│   ├── src/services/
│   │   ├── authService.js                tenant login model, bcrypt, lockout, JWT, refresh-token rotation
│   │   ├── period.js                     periods with like-for-like comparison (prior period, LY = 364 days, live-day pro-rating)
│   │   ├── snapshot.js                   loads everything the KPIs need in 2 round trips, cached per tenant/role/scope/period
│   │   ├── forecast.js                   explainable seasonal + festival forecast, z-score anomaly detection
│   │   ├── kpiService.js                 evaluation, tenant thresholds, drill-down by branch, registry sync
│   │   ├── insights.js                   evidence-based AI insights, persisted, with feedback
│   │   ├── approvals.js                  preview → submit → approve/reject → execute (one transaction) → audit
│   │   ├── messaging.js                  SMS gateway (classic SMS-configuration attributes) + SMTP mail
│   │   └── audit.js                      dash.DashboardAuditLog + plat.AuthEvent
│   ├── src/catalog/
│   │   ├── kpiRegistry.js                131 KPI definitions (single source of truth)
│   │   ├── modules.js                    module pages: KPI strip, cards, grids, analytics
│   │   ├── screens.js                    102 screens as declarative blocks
│   │   └── datasets/*.js                 138 datasets (SQL over adapter views, or computed from the snapshot)
│   ├── src/routes/                       auth, dashboard, data, actions/approvals, admin/messaging
│   ├── scripts/                          setup, provision-tenant, seed-demo, sync-kpis, create-user
│   └── test/                             smoke tests against an in-memory fake DB + `serve-fake.js` UI demo
└── client/                               React 18 + Vite + Recharts
    └── src/
        ├── api/client.js                 in-memory access token, silent refresh, period/branch/tenant on every call
        ├── auth/AuthContext.jsx          session, bootstrap, global filters, toasts
        ├── layout/Shell.jsx              searchable expandable sidebar (server-filtered), top bar, Ask CLIQ AI
        ├── pages/                        Login, Home (role dashboard), ModulePage, ScreenPage
        ├── components/                   KpiCard, KpiGrid + drill-down, DataTable, Chart, Insights, Approvals, ActionDialog, Modal
        └── blocks/BlockRenderer.jsx      renders every screen block type (table, chart, tabs, forms, SMS, segment, what-if, admin…)
```

## 2. Tenant login model

```
            ┌──────────────── RCQ_Platform (plat.*) ────────────────┐
login ───▶  │ Tenant(TenantCode, DbName, plan, seats)               │
(company    │ AppUser(TenantId NULL = licensee) · UserRole · Role   │
 code, user,│ RolePermission · RoleModule · TenantModule · UserScope│
 password)  │ RefreshToken (SHA-256 only) · AuthEvent               │
            └───────────────┬───────────────────────────────────────┘
                            │ JWT: tid, role, perms, mods, scope{branches,counter}, cards
            ┌───────────────▼──────────┐   ┌──────────────────────────┐
            │ RCQ_T_MSD  (tenant DB)   │   │ RCQ_T_<CODE> (tenant DB) │  one database per company
            │ core.* · dash.*          │   │ core.* · dash.*          │
            └──────────────────────────┘   └──────────────────────────┘
```

* **Sign-in** takes a *company code*, *user ID* and *password*. Company code `PLATFORM` signs in licensee users (`TenantId IS NULL`). A tenant user cannot sign in to another tenant, or as a platform user.
* **Passwords and lockout.** Passwords are stored as **bcrypt** hashes. After `MAX_FAILED_LOGINS` failures (default 5) the account locks for `LOCK_MINUTES` (default 15). Every attempt is logged to `plat.AuthEvent`. The error message is deliberately generic so it does not reveal which user IDs exist.
* **Tokens.**
  * Access token: a **15-minute JWT** held in memory in the browser, never in localStorage.
  * Refresh token: an opaque **httpOnly SameSite=Strict cookie**. The database keeps only its SHA-256.
  * The refresh token rotates on every use. If an old token is reused, the user's whole token family is revoked.
  * Claims are rebuilt from the database on each refresh, so a permission change takes effect within 15 minutes.
* **Server-side enforcement on every request.** The chain `requireAuth → resolveTenant → resolveScope` decides:
  * **Tenant:** always taken from the token. Licensee users may read *one* tenant through the `X-Tenant-Code` header, only with `platform.tenant.view`, and the access is **audited**.
  * **Branch scope:** comes from `plat.UserScope`. Asking for a branch outside it (`?branch=`) returns **403**.
  * **Cashier:** sees only their own counter and shift, matched by `CashierLogin`.
  * **Modules:** the user's role modules intersected with the tenant's licensed modules (`plat.vw_UserModule`).
  * **Column security:** PII columns are masked without `customer.pii.view`. Salary columns are removed without `payroll.compensation.view`. Export needs `dashboard.export` and is audited.

## 3. Quick start

### Prerequisites
* SQL Server 2017+ (2019/2022 recommended). Developer edition or Docker:
  `docker run -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD='YourStrong!Passw0rd' -p 1433:1433 -d mcr.microsoft.com/mssql/server:2022-latest`
* Node.js 18.18+.

### Steps
```bash
# 1) API config
cd server
cp .env.example .env          # set DB_SERVER / DB_USER / DB_PASSWORD and a JWT_SECRET (≥ 32 chars)
npm install

# 2) Databases + demo tenant + users (idempotent; takes ~1–3 minutes for demo data)
npm run db:setup

# 3) Run
npm run dev                   # API on http://localhost:4000
cd ../client && npm install && npm run dev     # web on http://localhost:5173 (proxies /api)
```

### Demo users

All demo users have password `Demo@1234`, set by `DEMO_PASSWORD`. In development the login page lists them; double-click one to sign in.

| Company code | User ID | Role | Scope |
|---|---|---|---|
| PLATFORM | licensee@veriteqcliq.in | Licensee (L0) | tenant portfolio |
| MSD | md@msdfashions.in | Owner / MD (L1) | all branches, all modules, admin |
| MSD | site01@msdfashions.in | Branch manager | SITE 01 only |
| MSD | accounts@msdfashions.in | Accounts | finance, tax |
| MSD | purchase@msdfashions.in | Purchase | procurement, inventory |
| MSD | stores@msdfashions.in | Inventory controller | inventory, warehouse |
| MSD | crm@msdfashions.in | CRM & marketing | customer, marketing, messaging |
| MSD | hr@msdfashions.in | HR & payroll | workforce, payroll |
| MSD | category@msdfashions.in | Category & pricing | merchandising, pricing |
| MSD | counter2.site01 | Cashier (L3) | SITE 01 · counter C2 only |

### Production build (single deployable)
```bash
cd client && npm run build          # → client/dist (served by Express when present)
cd ../server && NODE_ENV=production TZ=Asia/Kolkata node src/server.js
```
* Set `COOKIE_SECURE=true` behind HTTPS, set `EXPOSE_DEMO_LOGINS=false`, and use a long random `JWT_SECRET`.
* Run the API with `TZ` set to the business time zone. The driver uses `useUTC:false`, so business dates round-trip unchanged.

## 4. Operations

| Task | Command |
|---|---|
| New company (tenant) | `npm run db:provision-tenant -- --code ACME --name "Acme Retail" --db RCQ_T_ACME [--seed-demo]` |
| Add or reset a user | `npm run user:create -- --tenant ACME --login ravi@acme.in --name "Ravi" --role owner --password "S3cure!pass"` |
| Branch-scoped user | `… --role branch --branch BMS10001` · cashier: `… --role cashier --branch BMS10001 --counter C2` |
| Push KPI-registry changes to all tenants | `npm run db:sync-kpis` |
| Regenerate demo data (relative to today) | `npm run db:seed-demo` |
| Smoke tests (no DB needed) | `npm test` |
| UI demo without SQL Server | `cd client && npm run build && cd ../server && node test/serve-fake.js` → http://localhost:4000 |

## 5. Connecting to an existing RetailCLIQ / MyAccounts database

The API reads business data **only** through `dash.vw_*` views and `dash.usp_*` procedures, so you remap the views and leave the code alone.

1. Provision the tenant normally. This creates the `dash.*` governance tables.
2. Edit `database/mapping/20_map_existing_retailcliq.sql`. It has templates for:
   * `InvTransaction` / `BR_InvTransaction`
   * `T_SalesInvoice`
   * `Itemmaster` / `Itemproperties` / `Price_Master`
   * `T_AccountDetails` / `M_GeneralLedger` / `M_GroupLedger`

   It also covers **HBS integer dates**: `HBS = (Y−1950)×416 + M×32 + D`, decoded with `dash.fn_HbsToDate`.
3. Keep column names and types identical, run the script, then open **Governance › Acceptance tests**. These checks:
   * compile every view;
   * evaluate all KPIs;
   * reconcile branch totals and the stock ledger;
   * verify every screen's datasets.
4. For high volume, keep `core.SalesDaily` as a materialised fact table. Fill it from invoices with `dash.usp_RebuildSalesDaily` on a schedule (for example every 5 minutes).

## 6. Adding things

* **A KPI:** add a `K(...)` line in `server/src/catalog/kpiRegistry.js`, reference it in `modules.js` or a role's `DefaultCardsCsv`, then run `npm run db:sync-kpis`.
* **A grid or chart:** add a `D('key', {...})` dataset, then reference it from a module or screen block. No React change is needed.
* **A screen:** add an `add('mXX:name', ...)` entry in `screens.js`. It appears in the sidebar for every role that has the module.
* **A governed action:**
  1. Add a handler in `services/approvals.js` (`preview` and `execute`).
  2. Add a row to `dash.DashboardActionMapping` with the permission, approver roles and limit.
  3. Use a `form` block, or a table `action`/`select`, to trigger it.

## 7. Security checklist (built in)
* Parameterised SQL only. Tenant DB names are validated against `^[A-Za-z0-9_]+$`.
* `helmet`, strict CORS with credentials, a login rate limit (30 per 15 minutes), and zod validation on every write.
* Maker ≠ checker on approvals. Approval limits are per role. A request is claimed before it executes (`Processing`), runs in one transaction, and supports idempotent replay.
* Audit trail: logins, licensee tenant views, exports, layout changes, threshold changes, approvals, SMS/mail, and Ask-AI questions.
* Ask CLIQ AI is **grounded**: it only matches and evaluates governed KPIs inside the user's modules and scope, and does no free-text generation.

## 8. Notes
* The SQL scripts target SQL Server 2017+. They use `STRING_SPLIT`, `STRING_AGG`, `OPENJSON` and `CREATE OR ALTER`.
* Demo data is generated relative to the day you run `db:seed-demo`. It includes realistic anomalies: a SITE 03 sales drop, a SITE 02 void spike, a returns spike and a stale footfall sensor. These give the AI insights something to find.
