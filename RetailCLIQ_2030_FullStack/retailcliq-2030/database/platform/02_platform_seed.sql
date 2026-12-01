/* =====================================================================
   Platform seed: permissions, modules, role templates, role mappings.
   Users and tenants are created by `npm run db:setup` (server/scripts)
   so that passwords are bcrypt-hashed by the application.
   Idempotent: safe to re-run.
   ===================================================================== */
SET NOCOUNT ON;
GO
MERGE plat.Permission AS t USING (VALUES
 (N'dashboard.view',N'Open dashboards',0),(N'dashboard.export',N'Export grids (audited, PII masked unless permitted)',1),(N'dashboard.layout.manage',N'Personalise own layout',0),
 (N'admin.config.view',N'View configuration & governance',0),(N'admin.config.manage',N'Edit KPI thresholds, alert rules',1),
 (N'platform.portfolio.view',N'Licensee tenant portfolio',0),(N'platform.tenant.view',N'Read a tenant dashboard as licensee (audited)',1),(N'platform.subscription.approve',N'Approve plan / seat changes',1),
 (N'dashboard.executive.view',N'Module 01',0),(N'branch.analysis.view',N'Module 02',0),(N'sales.analysis.view',N'Module 03',0),(N'store.operations.view',N'Module 04',0),
 (N'merch.analysis.view',N'Module 05',0),(N'pricing.analysis.view',N'Module 06',0),(N'customer.analysis.view',N'Module 07',0),(N'marketing.analysis.view',N'Module 08',0),
 (N'inventory.stock.view',N'Module 09',0),(N'purchase.analysis.view',N'Module 10',0),(N'warehouse.operations.view',N'Module 11',0),(N'finance.pnl.view',N'Module 12',1),
 (N'tax.compliance.view',N'Module 13',1),(N'hr.workforce.view',N'Module 14',1),(N'service.cases.view',N'Module 15',0),(N'ai.insight.view',N'Module 16',0),(N'risk.security.view',N'Module 17',1),
 (N'pos.shift.view',N'Own counter & shift',0),(N'customer.pii.view',N'Unmasked customer contact data',1),(N'payroll.compensation.view',N'Salary & pay components',1),
 (N'purchase.order.approve',N'Approve purchase orders / requisitions',1),(N'ai.recommendation.execute',N'Execute AI recommendations after approval',1),
 (N'inventory.adjust.approve',N'Approve stock adjustments',1),(N'inventory.transfer.approve',N'Approve inter-branch transfers',1),(N'pricing.override.approve',N'Approve discount overrides',1),
 (N'pricing.markdown.approve',N'Approve markdowns / promotions',1),(N'sales.refund.approve',N'Approve refunds',1),(N'finance.payment.approve',N'Approve payment runs',1),
 (N'finance.journal.approve',N'Approve journals',1),(N'marketing.campaign.approve',N'Approve campaign spend',1),(N'payroll.run.approve',N'Approve payroll run',1),
 (N'messaging.send',N'Send SMS / e-mail',0),(N'addressbook.manage',N'Add / import contacts',0)
) AS s(PermissionKey,Description,IsSensitive) ON t.PermissionKey=s.PermissionKey
WHEN MATCHED THEN UPDATE SET Description=s.Description, IsSensitive=s.IsSensitive
WHEN NOT MATCHED THEN INSERT(PermissionKey,Description,IsSensitive) VALUES(s.PermissionKey,s.Description,s.IsSensitive);
GO
MERGE plat.Module AS t USING (VALUES
 (N'm00',N'Tenant Portfolio',N'Platform',N'platform.portfolio.view',0,N'Subscription revenue, renewals, adoption, seats, support SLA, cloud/AI cost.'),
 (N'm01',N'Executive Cockpit',N'Executive',N'dashboard.executive.view',1,N'Revenue, gross profit, EBITDA, cash, target, forecast, risks and decisions.'),
 (N'm02',N'Company & Branch Intelligence',N'Executive',N'branch.analysis.view',2,N'Branch ranking, same-store growth, contribution, stock-outs, returns, shrinkage.'),
 (N'm03',N'Sales & Unified Commerce',N'Commerce',N'sales.analysis.view',3,N'POS, web, marketplace and B2B; orders, discounts, returns, fulfilment.'),
 (N'm04',N'Store Operations',N'Commerce',N'store.operations.view',4,N'Footfall, conversion, checkout, counters, voids/refunds, cash variance, checklists.'),
 (N'm05',N'Product & Merchandising',N'Commerce',N'merch.analysis.view',5,N'SKU velocity, category mix, ABC, sell-through, size availability, markdown, launches.'),
 (N'm06',N'Pricing & Promotions',N'Commerce',N'pricing.analysis.view',6,N'Price realisation, discount leakage, promotion uplift and ROI.'),
 (N'm07',N'Customer & Loyalty',N'Commerce',N'customer.analysis.view',7,N'Active/new/repeat, cohorts, CLV, RFM, churn, loyalty liability, consent.'),
 (N'm08',N'Marketing & Retail Media',N'Commerce',N'marketing.analysis.view',8,N'Campaigns, ROAS, CAC, consent, messaging, retail media.'),
 (N'm09',N'Inventory Intelligence',N'Supply Chain',N'inventory.stock.view',9,N'Stock value, ATP, cover, ageing, stock-outs, accuracy, shrinkage, transfers.'),
 (N'm10',N'Procurement & Suppliers',N'Supply Chain',N'purchase.analysis.view',10,N'Demand plan, reorder, POs, OTIF, lead time, price variance, GRN, budget.'),
 (N'm11',N'Warehouse & Logistics',N'Supply Chain',N'warehouse.operations.view',11,N'Putaway, pick-pack-dispatch, fulfilment SLA, carriers, capacity.'),
 (N'm12',N'Financial Intelligence',N'Finance',N'finance.pnl.view',12,N'P&L, cash flow, receivables, payables, bank reconciliation, margin bridge, close.'),
 (N'm13',N'Tax & Compliance',N'Finance',N'tax.compliance.view',13,N'GST returns, e-invoice, e-way bill, ITC reconciliation, filing calendar.'),
 (N'm14',N'Workforce & Payroll',N'People',N'hr.workforce.view',14,N'Headcount, attendance, overtime, labour cost, productivity, attrition, payroll.'),
 (N'm15',N'Customer Service & Returns',N'People',N'service.cases.view',15,N'Cases, SLA, returns/refunds by reason, FCR, CSAT.'),
 (N'm16',N'CLIQ AI & Decision Centre',N'Intelligence',N'ai.insight.view',16,N'Forecasts, anomalies, evidence-based recommendations, agents, approvals.'),
 (N'm17',N'Risk, Security & Sustainability',N'Intelligence',N'risk.security.view',17,N'Fraud/exception alerts, access anomalies, incidents, audit, ESG.')
) AS s(ModuleKey,Name,GroupName,PermissionKey,SortOrder,Description) ON t.ModuleKey=s.ModuleKey
WHEN MATCHED THEN UPDATE SET Name=s.Name,GroupName=s.GroupName,PermissionKey=s.PermissionKey,SortOrder=s.SortOrder,Description=s.Description
WHEN NOT MATCHED THEN INSERT VALUES(s.ModuleKey,s.Name,s.GroupName,s.PermissionKey,s.SortOrder,s.Description);
GO
MERGE plat.Role AS t USING (VALUES
 (N'licensee',N'Licensee / SaaS administrator',N'L0',N'Licensee / SaaS admin',N'PLATFORM',1,N'ARR,NRR,TENANT_HEALTH,RENEWALS_90,MODULE_ADOPTION,SEAT_UTIL,SUPPORT_SLA,AI_UNIT_COST'),
 (N'owner',N'MD / Owner / CFO',N'L1',N'MD / Owner / CFO',N'COMPANY',0,N'NET_SALES,GROSS_MARGIN_PCT,EBITDA,CASH_POSITION,SSSG,WORKING_CAPITAL,INVENTORY_VALUE,REPEAT_PURCHASE_RATE,FORECAST_30,APPROVALS_PENDING'),
 (N'branch',N'Branch / Store Manager',N'L2-B',N'Regional / Branch Manager',N'BRANCH',0,N'NET_SALES,CONVERSION_RATE,AVG_TRANSACTION_VALUE,UNITS_PER_TRANSACTION,RETURN_RATE,STOCKOUT_SKUS,SALES_PER_LABOUR_HOUR,OPEN_CASES'),
 (N'accounts',N'Accounts / Finance Manager',N'L2-A',N'Accounts / Finance Manager',N'COMPANY',0,N'AR_TOTAL,AP_DUE7,CASH_FORECAST,BANK_RECON,GROSS_MARGIN_PCT,GST_PAYABLE,CLOSE_OPEN,CREDIT_OVERDUE'),
 (N'purchase',N'Purchase Manager',N'L2-P',N'Purchase Manager',N'COMPANY',0,N'DEMAND_21,REORDER_VALUE,OPEN_PO_VALUE,SUPPLIER_OTIF,PPV,PENDING_GRN,LEAD_TIME,PURCHASE_BUDGET_UTIL'),
 (N'inventory',N'Inventory / Warehouse Controller',N'L2-I',N'Inventory / Warehouse Controller',N'COMPANY',0,N'INVENTORY_VALUE,STOCK_COVER_DAYS,DEAD_STOCK_VALUE,STOCK_ACCURACY,STOCKOUT_SKUS,SHRINKAGE_PCT,TRANSFER_OPPS,WH_TASKS'),
 (N'crm',N'CRM / Marketing Manager',N'L2-C',N'CRM / Marketing Manager',N'COMPANY',0,N'ACTIVE_CUSTOMERS,REPEAT_PURCHASE_RATE,CUSTOMER_CLV,CHURN_RISK_COUNT,LOYALTY_LIABILITY,CAMPAIGN_ROAS,NEW_CUSTOMERS,CONTACTABLE'),
 (N'hr',N'HR / Payroll Manager',N'L2-H',N'HR / Payroll Manager',N'COMPANY',0,N'HEADCOUNT,ATTENDANCE_COMPLIANCE,ABSENTEEISM,OVERTIME_COST,LABOUR_COST_PCT,SALES_PER_LABOUR_HOUR,ATTRITION,PAYROLL_READINESS'),
 (N'specialist',N'Category & Pricing Manager',N'L2-S',N'Category & Pricing Manager',N'COMPANY',0,N'SELL_THROUGH,GMROI,MARKDOWN_PCT,PRICE_REALIZATION,DISCOUNT_LEAKAGE,PROMO_ROI,NEW_LAUNCH_ST,SIZE_AVAIL'),
 (N'cashier',N'Cashier / Store operator',N'L3',N'Cashier / Store operator',N'COUNTER',0,N'MY_SHIFT_SALES,MY_TARGET,MY_ABV,MY_UPT,MY_ATTACH,MY_CASH_VAR,MY_TASKS,SHIFT_CLOSE')
) AS s(RoleKey,Name,LevelCode,Family,ScopeType,IsPlatform,DefaultCardsCsv) ON t.RoleKey=s.RoleKey
WHEN MATCHED THEN UPDATE SET Name=s.Name,LevelCode=s.LevelCode,Family=s.Family,ScopeType=s.ScopeType,IsPlatform=s.IsPlatform,DefaultCardsCsv=s.DefaultCardsCsv
WHEN NOT MATCHED THEN INSERT(RoleKey,Name,LevelCode,Family,ScopeType,IsPlatform,DefaultCardsCsv) VALUES(s.RoleKey,s.Name,s.LevelCode,s.Family,s.ScopeType,s.IsPlatform,s.DefaultCardsCsv);
GO
/* ---------- Role → modules ---------- */
DELETE FROM plat.RoleModule;
INSERT plat.RoleModule(RoleId,ModuleKey)
SELECT r.RoleId, m.ModuleKey FROM plat.Role r CROSS APPLY STRING_SPLIT(
 CASE r.RoleKey
  WHEN 'licensee'  THEN 'm00,m16,m17'
  WHEN 'owner'     THEN 'm01,m02,m03,m04,m05,m06,m07,m08,m09,m10,m11,m12,m13,m14,m15,m16,m17'
  WHEN 'branch'    THEN 'm02,m03,m04,m05,m07,m09,m14,m15,m16'
  WHEN 'accounts'  THEN 'm12,m13,m03,m16'
  WHEN 'purchase'  THEN 'm10,m09,m05,m11,m16'
  WHEN 'inventory' THEN 'm09,m11,m10,m05,m16'
  WHEN 'crm'       THEN 'm07,m08,m06,m15,m03,m16'
  WHEN 'hr'        THEN 'm14,m04,m16'
  WHEN 'specialist'THEN 'm05,m06,m03,m09,m08,m16'
  ELSE '' END, ',') s
JOIN plat.Module m ON m.ModuleKey = s.value;
GO
/* ---------- Role → permissions (module permissions + extras) ---------- */
DELETE FROM plat.RolePermission;
INSERT plat.RolePermission(RoleId,PermissionKey)
SELECT DISTINCT rm.RoleId, m.PermissionKey FROM plat.RoleModule rm JOIN plat.Module m ON m.ModuleKey=rm.ModuleKey;
INSERT plat.RolePermission(RoleId,PermissionKey)
SELECT r.RoleId, LTRIM(RTRIM(s.value)) FROM plat.Role r CROSS APPLY STRING_SPLIT(
 'dashboard.view,dashboard.layout.manage,' +
 CASE r.RoleKey
  WHEN 'licensee'  THEN 'dashboard.export,admin.config.view,platform.tenant.view,platform.subscription.approve'
  WHEN 'owner'     THEN 'dashboard.export,admin.config.view,admin.config.manage,payroll.compensation.view,customer.pii.view,purchase.order.approve,ai.recommendation.execute,inventory.adjust.approve,pricing.override.approve,sales.refund.approve,finance.payment.approve,finance.journal.approve,inventory.transfer.approve,pricing.markdown.approve,marketing.campaign.approve,payroll.run.approve,messaging.send,addressbook.manage'
  WHEN 'branch'    THEN 'sales.refund.approve,pricing.override.approve,inventory.transfer.approve'
  WHEN 'accounts'  THEN 'dashboard.export,finance.payment.approve,finance.journal.approve,customer.pii.view'
  WHEN 'purchase'  THEN 'dashboard.export,purchase.order.approve,ai.recommendation.execute'
  WHEN 'inventory' THEN 'inventory.adjust.approve,inventory.transfer.approve'
  WHEN 'crm'       THEN 'customer.pii.view,marketing.campaign.approve,messaging.send,addressbook.manage'
  WHEN 'hr'        THEN 'payroll.compensation.view,payroll.run.approve'
  WHEN 'specialist'THEN 'pricing.markdown.approve,pricing.override.approve,dashboard.export'
  WHEN 'cashier'   THEN 'pos.shift.view'
  ELSE '' END, ',') s
WHERE LEN(LTRIM(RTRIM(s.value)))>0
  AND NOT EXISTS(SELECT 1 FROM plat.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionKey=LTRIM(RTRIM(s.value)));
GO
