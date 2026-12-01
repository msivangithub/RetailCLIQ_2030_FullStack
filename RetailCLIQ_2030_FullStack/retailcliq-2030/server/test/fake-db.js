'use strict';
/**
 * In-memory stand-in for SQL Server used by the smoke tests. It answers the
 * queries the API issues by recognising their text, with deterministic
 * synthetic data, so the whole request pipeline (auth → tenant → scope →
 * snapshot → 131 KPIs → datasets → approvals) runs without a database.
 */
const bcrypt = require('bcryptjs');
const db = require('../src/db/pool');

const HASH = bcrypt.hashSync('Demo@1234', 4);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const TENANT = { TenantId: 1, TenantCode: 'MSD', Name: 'MSD Fashions', Industry: 'Retail', PlanCode: 'Enterprise', DbServer: null, DbName: 'RCQ_T_MSD', IsActive: true, Timezone: 'Asia/Kolkata', CurrencyCode: 'INR', FyStartMonth: 4 };
const ALLMODS = Array.from({ length: 17 }, (_, i) => 'm' + String(i + 1).padStart(2, '0'));
const PERMS_ALL = ['dashboard.view', 'dashboard.export', 'dashboard.layout.manage', 'admin.config.view', 'admin.config.manage', 'customer.pii.view', 'payroll.compensation.view', 'purchase.order.approve',
  'ai.recommendation.execute', 'inventory.adjust.approve', 'inventory.transfer.approve', 'pricing.override.approve', 'pricing.markdown.approve', 'sales.refund.approve', 'finance.payment.approve',
  'finance.journal.approve', 'marketing.campaign.approve', 'payroll.run.approve', 'messaging.send', 'addressbook.manage'];
const USERS = {
  'md@msdfashions.in': { UserId: 1, TenantId: 1, role: 'owner', lvl: 'L1', cards: 'NET_SALES,GROSS_MARGIN_PCT,EBITDA,CASH_POSITION,SSSG,WORKING_CAPITAL,INVENTORY_VALUE,REPEAT_PURCHASE_RATE,FORECAST_30,APPROVALS_PENDING', mods: ALLMODS, perms: PERMS_ALL, scope: [] },
  'site01@msdfashions.in': { UserId: 2, TenantId: 1, role: 'branch', lvl: 'L2-B', cards: 'NET_SALES,CONVERSION_RATE,AVG_TRANSACTION_VALUE,UNITS_PER_TRANSACTION,RETURN_RATE,STOCKOUT_SKUS,SALES_PER_LABOUR_HOUR,OPEN_CASES', mods: ['m02', 'm03', 'm04', 'm05', 'm07', 'm09', 'm14', 'm15', 'm16'], perms: ['dashboard.view', 'dashboard.layout.manage', 'sales.refund.approve'], scope: [{ BranchCode: 'BMS10001', CounterCode: null }] },
  'counter2.site01': { UserId: 3, TenantId: 1, role: 'cashier', lvl: 'L3', cards: 'MY_SHIFT_SALES,MY_TARGET,MY_ABV,MY_UPT,MY_ATTACH,MY_CASH_VAR,MY_TASKS,SHIFT_CLOSE', mods: [], perms: ['dashboard.view', 'dashboard.layout.manage', 'pos.shift.view'], scope: [{ BranchCode: 'BMS10001', CounterCode: 'C2' }] },
  'licensee@veriteqcliq.in': { UserId: 4, TenantId: null, role: 'licensee', lvl: 'L0', cards: 'ARR,NRR,TENANT_HEALTH,RENEWALS_90,MODULE_ADOPTION,SEAT_UTIL,SUPPORT_SLA,AI_UNIT_COST', mods: ['m00', 'm16', 'm17'], perms: ['dashboard.view', 'dashboard.export', 'admin.config.view', 'platform.portfolio.view', 'platform.tenant.view', 'platform.subscription.approve'], scope: [] }
};
const byId = id => Object.entries(USERS).find(([, u]) => u.UserId === id);
const BRANCHES = [1, 2, 3].map(i => ({ BranchId: i, BranchCode: 'BMS1000' + i, Name: 'SITE 0' + i, Area: ['Nagole', 'Kothapet', 'Hayathnagar'][i - 1], Address: '', City: 'Hyderabad', SqFt: 4000 + i * 500, OpenedOn: new Date(2020, 0, 1), FootfallSource: 'Door sensor (IR)', FootfallLastReadingAt: new Date(), IsComparable: true }));
const tokens = new Map();
const approvals = [{ ApprovalNo: 'AP-1041', ActionKey: 'purchase.po.create', Title: 'Purchase order', Reference: 'PO-1', Amount: 486000, RequestedBy: 'Kiran Goud', RequestedAt: new Date(), SlaHours: 4, Risk: 'Medium', PermissionKey: 'purchase.order.approve', RoleKeysCsv: 'owner,purchase', ChecksJson: '["Within budget"]', PayloadJson: '{"poId":1}', BranchId: null, Status: 'Open', AgeHours: 1 }];

function facts(rows) {
  const t = today();
  for (let i = 729; i >= 0; i--) for (const b of BRANCHES) {
    const d = addDays(t, -i); const s = 100000 + b.BranchId * 20000 + rnd() * 30000 * (d.getDay() === 0 ? 1.4 : 1);
    rows.push({ BranchId: b.BranchId, BizDate: d, GrossSales: s, ReturnsValue: s * 0.02, CashDiscount: s * 0.01, CardDiscount: s * 0.01, MarkdownValue: s * 0.05, Bills: Math.round(s / 950), Units: Math.round(s / 400),
      Cogs: s * 0.6, Shrinkage: s * 0.008, Footfall: Math.round(s / 300), KbSales: s * 0.06, Commission: 0 });
  }
  return rows;
}
const FACTS = facts([]);
const STOCK = Array.from({ length: 40 }, (_, i) => ({ ItemId: i + 1, ItemCode: 'IT' + (1000 + i), ItemName: 'Item ' + i, Brand: 'B' + (i % 4), Division: ['WOMENS', 'KIDS', 'TEXTILES'][i % 3], Mrp: 500 + i * 40, CostRate: 300 + i * 20,
  OnHand: i % 7 === 0 ? 1 : 20 + i, Reserved: 1, Sold30: i % 9 === 0 ? 0 : 10 + i % 5, LastSaleDate: new Date(), FirstReceiptDate: addDays(today(), -100 - i), AgeDays: 100 + i, DaysSinceSale: i % 9 === 0 ? 120 : 3, StockoutLocations: i % 7 === 0 ? 1 : 0, LostSalesWeek: i % 7 === 0 ? 900 : 0 }));

function misc() {
  const emp = Array.from({ length: 12 }, (_, i) => ({ EmployeeId: i + 1, EmpCode: 'E' + i, Name: 'Emp ' + i, BranchId: (i % 3) + 1, Department: 'Sales', Designation: 'Sales Executive', EmploymentType: i % 4 ? 'Permanent' : 'Probation', MonthlySalary: 18000, ShiftCode: 'General',
    Present: 24, Late: 2, Absent: i % 5, Rostered: 26, LateAvgToday: 0, StatusToday: 'P', GrossLast: 20000, OtLast: 800, OtPrev: 600, DedLast: 1500 }));
  return [emp, [{ Exits: 2 }],
    [{ BranchId: 1, CounterCode: 'C2', CashierName: 'Sravani', CashierLogin: 'counter2.site01', Bills: 120, Sales: 110000, Units: 260, AddOn: 30, Voids: 2, Refunds: 1, Overrides: 0, CashVarAbs: 120, Checkout: 70, Queue: 40, Target: 115000 }],
    [{ Receivables: 2500000, Payables: 1800000, IdleDebtors: 3, OverLimit: 2, OverLimitValue: 120000, Due7: 600000, Due7Suppliers: 5 }],
    [{ CaseId: 1, CaseType: 'Refund', Reason: 'Size', BranchId: 1, Status: 'Open', SlaHours: 24, OpenedAt: new Date(), FirstContactResolved: true, Csat: 4, Value: 2000, Breached: 0 }],
    [{ Members: 4000, Active90: 2500, NewInPeriod: 200, NewLy: 180, Repeaters: 2400, ChurnRisk: 300, ChurnReachable: 220, Clv: 9000, Contactable: 3200, SmsC: 2800, WaC: 1900, EmailC: 900, Points: 400000 }],
    ['POS', 'WEB', 'MKT', 'B2B'].map((c, i) => ({ Channel: c, Net: 1e6 / (i + 1), NetLy: 9e5 / (i + 1), Orders: 300 - i * 50, OrdersLy: 250, Cancelled: 10, Settled: 8e5 / (i + 1), CommissionPct: 0.1, FeePct: 0.02 })),
    [{ PromoId: 1, Name: 'Festive 20%', PromoType: 'Discount', Status: 'Live', BaselineSales: 100000, ActualSales: 130000, PromoCost: 8000, MarginPct: 0.3, Redemptions: 400 }],
    [{ CampaignId: 1, Name: 'WA', Channel: 'WhatsApp', Spend: 40000, Reach: 9000, Clicks: 900, Conversions: 120, Revenue: 380000, NewCustomers: 60, IsRetailMedia: false }],
    [{ OpenPo: 1200000, OpenPoCount: 8, OverduePo: 2, OverduePoValue: 300000, PendingGrn: 5, GrnVariance: 1, Otif: 0.82, OtifPrev: 0.78, Ppv: 40000, PpvSuppliers: 3, LeadTime: 11, PurchaseBudget: 9e6, PurchaseMtd: 3e6 }],
    [{ TaskType: 'Putaway', Cnt: 20, Breaching: 3 }, { TaskType: 'Pick', Cnt: 40, Breaching: 1 }],
    [{ Capacity: 0.83, Shipments: 200, ShipExceptions: 6, DispatchToday: 40, DispatchYday: 35, FulfilmentSla: 0.94 }],
    [{ CashBank: 4800000, CcDrawn: 9800000, BankUnmatched: 9, BankUnmatchedValue: 120000, CloseOpen: 3, GstPayable: 500000, WeekendJournals: 2 }],
    [{ EinvFailed: 7, EinvGenerated: 400, EwbExpiring: 2, EwbActive: 30, ItcMismatch: 60000, ItcSuppliers: 4, FilingsDue: 3, NextFiling: 'GSTR-3B · 20-Dec', OnTimeFilings: 0.9 }],
    [{ EventType: 'Void spike', Severity: 'crit', Exposure: 18200, ModuleKey: 'm04', Status: 'Open' }, { EventType: 'After-hours login', Severity: 'warn', Exposure: 0, ModuleKey: 'm17', Status: 'Open' }],
    [{ OpenIncidents: 1 }], [{ Kwh: 40000, SqFt: 13500 }],
    approvals.filter(a => a.Status === 'Open').map(a => ({ ApprovalNo: a.ApprovalNo, Title: a.Title, Reference: a.Reference, Amount: a.Amount, SlaHours: a.SlaHours, Risk: a.Risk, AgeHours: 1 })),
    [{ SizeAvail: 0.86, Accuracy: 0.97, CountVarianceValue: 30000 }], [{ PayrollReady: 0.82, PayrollStatus: 'Draft', AiAccept: 0.6, AiFeedbackN: 10 }],
    [{ BranchId: 1, CounterCode: 'C2', CashierLogin: 'counter2.site01', BizDate: today(), OpenedAt: new Date(), Bills: 60, Sales: 55000, Units: 140, AddOnBills: 14, Voids: 1, Refunds: 0, ExpectedCash: 20000, DeclaredCash: null, Target: 60000, UpiReconciled: false, CardBatchSettled: false, BranchAbv: 900, BranchUpt: 2.3, BranchAttach: 0.2 }],
    [], [{ OnTimePct: 0.9 }]];
}

function platformAnswer(sql, p) {
  if (/u\.PasswordHash/.test(sql) && /FROM plat\.AppUser u/.test(sql)) { const u = USERS[p.login]; if (!u) return [];
    if ((u.TenantId == null) !== /TenantId IS NULL/.test(sql)) return []; return [{ ...u, LoginName: p.login, DisplayName: p.login, PasswordHash: HASH, IsActive: true, FailedLoginCount: 0, LockedUntil: null, TenantCode: u.TenantId ? 'MSD' : null, TenantActive: true }]; }
  if (/FROM plat\.RefreshToken rt/.test(sql)) { const t = tokens.get(p.h); return t ? [{ UserId: t, ExpiresAt: addDays(new Date(), 7), RevokedAt: null, IsActive: true, TenantActive: true }] : []; }
  if (/INSERT plat\.RefreshToken/.test(sql)) { tokens.set(p.h, p.u); return []; }
  if (/FROM plat\.Tenant WHERE/.test(sql)) return [TENANT];
  if (/AS tenantCode, u\.LoginName AS loginName/.test(sql)) return Object.entries(USERS).map(([l, u]) => ({ tenantCode: u.TenantId ? 'MSD' : 'PLATFORM', loginName: l, name: l, title: '', roleKey: u.role, lvl: u.lvl, family: u.role }));
  if (/Provisioned/.test(sql)) return [{ TenantCode: 'MSD', Name: 'MSD Fashions', PlanCode: 'Enterprise', IsActive: true, Provisioned: true }];
  return [];
}
function platformMulti(sql, p) {
  if (/plat\.vw_UserPermission/.test(sql)) { const [login, u] = byId(p.id);
    return [[{ UserId: u.UserId, TenantId: u.TenantId, LoginName: login, DisplayName: login.split('@')[0], Email: null, Title: u.role, TenantCode: u.TenantId ? 'MSD' : null, TenantName: u.TenantId ? 'MSD Fashions' : null, PlanCode: 'Enterprise' }],
      [{ RoleKey: u.role, Name: u.role, LevelCode: u.lvl, Family: u.role, ScopeType: 'COMPANY', DefaultCardsCsv: u.cards }], u.perms.map(x => ({ PermissionKey: x })), u.mods.map(m => ({ ModuleKey: m })), u.scope]; }
  if (/FROM plat\.Tenant t ORDER BY t\.TenantId/.test(sql)) {
    const tenants = [{ ...TENANT, City: 'Hyderabad', SeatLimit: 25, AnnualFee: 1440000, AnnualFeeLy: 1200000, RenewalDate: addDays(today(), 70), AmcStatus: 'Active', UsedSeats: 10, Modules: 17, Logins30: 400 },
      { ...TENANT, TenantId: 2, TenantCode: 'BALAJI', Name: 'Balaji', SeatLimit: 25, AnnualFee: 360000, AnnualFeeLy: 300000, RenewalDate: addDays(today(), 10), AmcStatus: 'Overdue', UsedSeats: 10, Modules: 9, Logins30: 40 }];
    const usage = []; for (const t of tenants) for (let m = 12; m >= 0; m--) usage.push({ TenantId: t.TenantId, MonthStart: new Date(today().getFullYear(), today().getMonth() - m, 1), ActiveUsers: 10, Logins: 300, GmvAmount: 1e7 * (1 + (12 - m) / 40) / t.TenantId });
    return [tenants, usage, [{ TenantId: 2, OpenTickets: 5, Breached: 2, Frt: 60 }], tenants.map(t => ({ TenantId: t.TenantId, InfraCost: 5000, AiCost: 2000 })),
      tenants.flatMap(t => ALLMODS.map((m, i) => ({ TenantId: t.TenantId, ModuleKey: m, IsEnabled: true, Used: i % 3 ? 1 : 0 })))];
  }
  return [[]];
}
function tenantAnswer(sql, p) {
  if (/FROM dash\.vw_Branch ORDER BY BranchId/.test(sql)) return BRANCHES;
  if (/FROM core\.FestivalCalendar/.test(sql)) return [{ FestDate: addDays(today(), 10), Name: 'Diwali', Lift: 0.8, WidthDays: 5 }, { FestDate: addDays(today(), -355), Name: 'Diwali', Lift: 0.8, WidthDays: 5 }];
  if (/FROM dash\.ApprovalRequest WHERE CONCAT/.test(sql)) return approvals.filter(a => p.st === 'All' || (p.st === 'Open' ? a.Status === 'Open' : a.Status !== 'Open'));
  if (/SELECT \* FROM dash\.ApprovalRequest WHERE ApprovalNo/.test(sql)) return approvals.filter(a => a.ApprovalNo === p.n);
  if (/SET Status='Processing' OUTPUT/.test(sql)) { const a = approvals.find(x => x.ApprovalNo === p.n && x.Status === 'Open'); if (!a) return []; a.Status = 'Processing'; return [{ ApprovalNo: a.ApprovalNo }]; }
  if (/UPDATE dash\.ApprovalRequest SET Status=@s/.test(sql)) { const a = approvals.find(x => x.ApprovalNo === p.n); Object.assign(a, { Status: p.s, DecidedBy: p.u, ExecutionResult: p.r, IdempotencyKey: p.ik }); return []; }
  if (/FROM dash\.DashboardActionMapping WHERE ActionKey/.test(sql)) return [{ ActionKey: p.k, Label: p.k, PermissionKey: 'purchase.order.approve', ApproverRolesCsv: 'owner,purchase', ApprovalLimit: 500000, ConfirmationLevel: 'Approval', IsActive: true }];
  if (/FROM dash\.vw_PurchaseOrder WHERE PoId/.test(sql)) return [{ PoNo: 'PO-1', SupplierName: 'S1', PoValue: 486000, OpenValue: 486000, Status: 'Open' }];
  if (/MAX\(TRY_CAST\(SUBSTRING\(ApprovalNo/.test(sql)) return [{ Next: 1100 }];
  if (/SELECT 1 x/.test(sql)) return [{ x: 1 }];
  return [];
}

function install() {
  const isPlat = pool => pool === 'PLATFORM';
  db.platformPool = () => 'PLATFORM';
  db.tenantPool = () => 'TENANT';
  db.query = async (pool, sql, p = {}) => (isPlat(await pool) ? platformAnswer(sql, p) : tenantAnswer(sql, p));
  db.queryMulti = async (pool, sql, p = {}) => (isPlat(await pool) ? platformMulti(sql, p) : /\/\*0 employees\*\//.test(sql) ? misc() : [[]]);
  db.exec = async (_pool, proc) => (proc === 'dash.usp_SalesFacts' ? FACTS : proc === 'dash.usp_StockStats' ? STOCK
    : proc === 'dash.usp_TransferCandidates' ? [{ ItemId: 1, ItemCode: 'IT1000', ItemName: 'Item 0', Brand: 'B0', CostRate: 300, FromBranchId: 2, FromQty: 40, ToBranchId: 1, ToQty: 1, ToSold30: 12, Qty: 13, DestCoverDays: 2.5 }] : []);
  db.withTx = async (pool, fn) => fn({ query: (sql, p) => db.query(pool, sql, p) });
  db.closeAll = async () => {};
}
module.exports = { install, USERS, approvals };
