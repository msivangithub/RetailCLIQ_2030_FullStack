'use strict';
/**
 * Snapshot builder — loads everything the KPI registry needs for ONE
 * (tenant, data scope, period, role) in two round trips, then derives the
 * aggregates used by every KPI formula. Cached for 60 s (sales facts 5 min).
 * The KPI registry (catalog/kpiRegistry.js) only reads this object, so the
 * same numbers feed cards, grids, drill-downs, Ask-AI and exports.
 */
const db = require('../db/pool');
const { addDays, iso, startOfDay, diffDays } = require('./period');
const { forecast, anomalies, festFactor } = require('./forecast');

const cache = new Map();
const getCache = (k, ttl) => { const h = cache.get(k); return h && Date.now() - h.at < ttl ? h.v : null; };
const setCache = (k, v) => { cache.set(k, { v, at: Date.now() }); if (cache.size > 500) cache.delete(cache.keys().next().value); return v; };
const sum = (a, f = x => x) => a.reduce((s, x) => s + (f(x) || 0), 0);
const avg = (a, f = x => x) => (a.length ? sum(a, f) / a.length : 0);
const NDAYS = 730;
const FIELDS = ['s', 'r', 'cd', 'kd', 'md', 'n', 'u', 'cg', 'sh', 'f', 'nf', 'kb', 'comm'];

/* ---------- daily facts (all branches, 2 years) ---------- */
async function loadFacts(req) {
  const key = `facts|${req.tenant.TenantId}|${iso(new Date())}`;
  const hit = getCache(key, 5 * 60 * 1000); if (hit) return hit;
  const today = startOfDay(new Date()); const d0 = addDays(today, -(NDAYS - 1));
  const [rows, fest] = await Promise.all([
    db.exec(req.db, 'dash.usp_SalesFacts', { From: d0, To: today, BranchCsv: null }),
    db.query(req.db, 'SELECT FestDate, Name, Lift, WidthDays FROM core.FestivalCalendar')
  ]);
  const dates = Array.from({ length: NDAYS }, (_, i) => addDays(d0, i));
  const byBranch = new Map();
  for (const r of rows) {
    const i = diffDays(d0, new Date(r.BizDate)); if (i < 0 || i >= NDAYS) continue;
    if (!byBranch.has(r.BranchId)) byBranch.set(r.BranchId, Array(NDAYS).fill(null));
    const known = r.Footfall != null;
    byBranch.get(r.BranchId)[i] = { s: +r.GrossSales, r: +r.ReturnsValue, cd: +r.CashDiscount, kd: +r.CardDiscount, md: +r.MarkdownValue, n: +r.Bills, u: +r.Units,
      cg: +r.Cogs, sh: +r.Shrinkage, f: known ? +r.Footfall : 0, nf: known ? +r.Bills : 0, footNull: !known, kb: +r.KbSales, comm: +r.Commission };
  }
  const festival = fest.map(f => ({ d: startOfDay(new Date(f.FestDate)), n: f.Name, l: +f.Lift, w: +f.WidthDays }));
  return setCache(key, { d0, dates, byBranch, festival });
}

function aggFacts(F, from, to, brs, partialLastFrac = null) {
  const o = Object.fromEntries(FIELDS.map(k => [k, 0])); o.days = diffDays(from, to) + 1; o.footNull = 0;
  const a = Math.max(0, diffDays(F.d0, from)), b = Math.min(NDAYS - 1, diffDays(F.d0, to));
  for (const bi of brs) {
    const arr = F.byBranch.get(bi); if (!arr) continue;
    for (let i = a; i <= b; i++) {
      const x = arr[i]; if (!x) continue;
      const k = partialLastFrac != null && i === b ? partialLastFrac : 1;
      for (const f of FIELDS) o[f] += x[f] * k;
      if (x.footNull) o.footNull++;
    }
  }
  o.net = o.s - o.r; o.gm = o.net - o.cg;
  return o;
}
const seriesOf = (F, brs, from, to, k = 's') => {
  const a = Math.max(0, diffDays(F.d0, from)), b = Math.min(NDAYS - 1, diffDays(F.d0, to)); const out = [];
  for (let i = a; i <= b; i++) out.push(sum(brs, bi => { const x = (F.byBranch.get(bi) || [])[i]; return x ? x[k] : 0; }));
  return out;
};

/** Profit & loss lines (% of net sales). Occupancy/staff/etc. use the tenant's cost ratios. */
function plFrom(o, ratios) {
  const S = o.net; const R = ratios || { occ: .058, emp: .079, adv: .021, energy: .014, ops: .028, int: .012, dep: .015 };
  const L = [['Sales / Other Income', S], ['Cost of Goods', o.cg], ['Shrinkage', o.sh], ['Occupation cost', S * R.occ], ['Employment cost', S * R.emp], ['Advrt_Promotion', S * R.adv], ['Energy Cost', S * R.energy], ['Operations_Admin', S * R.ops]];
  const pbdit = S - sum(L.slice(1), x => x[1]); L.push(['PBDIT', pbdit]); const it = S * R.int; L.push(['Interest', it]); L.push(['PBDT', pbdit - it]);
  const dep = S * R.dep; L.push(['Depreciation', dep]); L.push(['Profit Before Tax', pbdit - it - dep]);
  return L.map(([k, v]) => ({ k, v, p: S ? v / S : 0 }));
}

/* ---------- misc domain aggregates (one batch) ---------- */
const MISC_SQL = `
DECLARE @t TABLE(BranchId INT PRIMARY KEY); INSERT @t SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@csv, ',');
/*0 employees*/ SELECT e.EmployeeId, e.EmpCode, e.Name, e.BranchId, e.Department, e.Designation, e.EmploymentType, e.MonthlySalary, e.ShiftCode,
  a.Present, a.Late, a.Absent, a.Rostered, a.LateAvgToday, a.StatusToday, p1.Gross AS GrossLast, p1.Overtime AS OtLast, p2.Overtime AS OtPrev, p1.Deductions AS DedLast
  FROM dash.vw_Employee e
  OUTER APPLY (SELECT SUM(CASE WHEN Status IN ('P','L') THEN 1 ELSE 0 END) Present, SUM(CASE WHEN Status='L' THEN 1 ELSE 0 END) Late, SUM(CASE WHEN Status='A' THEN 1 ELSE 0 END) Absent,
                      SUM(CASE WHEN Status<>'W' THEN 1 ELSE 0 END) Rostered, AVG(CASE WHEN WorkDate=@today AND Status='L' THEN LateMinutes*1.0 END) LateAvgToday,
                      MAX(CASE WHEN WorkDate=@today THEN Status END) StatusToday
               FROM dash.vw_Attendance WHERE EmployeeId=e.EmployeeId AND WorkDate > DATEADD(DAY,-30,@today)) a
  OUTER APPLY (SELECT TOP 1 Salary+Overtime+Incentive AS Gross, Overtime, Pf+Esi+Pt+Lop AS Deductions FROM core.PayrollLine WHERE EmployeeId=e.EmployeeId ORDER BY PayMonth DESC) p1
  OUTER APPLY (SELECT Overtime FROM core.PayrollLine WHERE EmployeeId=e.EmployeeId ORDER BY PayMonth DESC OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY) p2
  WHERE e.IsActive=1 AND (e.BranchId IN (SELECT BranchId FROM @t) OR (@all=1 AND e.BranchId IS NULL));
/*1 exits 90d*/ SELECT COUNT(*) AS Exits FROM dash.vw_Employee WHERE ExitDate > DATEADD(DAY,-90,@today);
/*2 counter shifts*/ SELECT cs.BranchId, cs.CounterCode, MAX(cs.CashierName) CashierName, MAX(cs.CashierLogin) CashierLogin, SUM(cs.Bills) Bills, SUM(cs.Sales) Sales, SUM(cs.Units) Units,
  SUM(cs.AddOnBills) AddOn, SUM(cs.Voids) Voids, SUM(cs.Refunds) Refunds, SUM(cs.Overrides) Overrides, SUM(ABS(ISNULL(cs.DeclaredCash,cs.ExpectedCash)-cs.ExpectedCash)) CashVarAbs,
  AVG(cs.AvgCheckoutSec*1.0) Checkout, AVG(cs.AvgQueueSec*1.0) Queue, SUM(cs.Target) Target
  FROM core.CounterShift cs WHERE cs.BizDate BETWEEN @from AND @to AND cs.BranchId IN (SELECT BranchId FROM @t) GROUP BY cs.BranchId, cs.CounterCode;
/*3 party balances*/ SELECT
  (SELECT SUM(Balance) FROM dash.vw_PartyBalance WHERE PartyType='C' AND Balance>0) AS Receivables,
  (SELECT -SUM(Balance) FROM dash.vw_PartyBalance WHERE PartyType='S' AND Balance<0) AS Payables,
  (SELECT COUNT(*) FROM dash.vw_PartyBalance WHERE PartyType='C' AND Balance>0 AND LastTxnDate < DATEADD(DAY,-90,@today)) AS IdleDebtors,
  (SELECT COUNT(*) FROM dash.vw_PartyBalance b JOIN dash.vw_Customer c ON c.CustomerId=b.PartyId WHERE b.PartyType='C' AND c.CustomerType<>'Member' AND b.Balance>c.CreditLimit) AS OverLimit,
  (SELECT SUM(b.Balance-c.CreditLimit) FROM dash.vw_PartyBalance b JOIN dash.vw_Customer c ON c.CustomerId=b.PartyId WHERE b.PartyType='C' AND c.CustomerType<>'Member' AND b.Balance>c.CreditLimit) AS OverLimitValue,
  (SELECT SUM(Credit) FROM dash.vw_PartyTxn WHERE PartyType='S' AND DocType='Purchase Invoice' AND DueDate BETWEEN @today AND DATEADD(DAY,7,@today)) AS Due7,
  (SELECT COUNT(DISTINCT PartyId) FROM dash.vw_PartyTxn WHERE PartyType='S' AND DocType='Purchase Invoice' AND DueDate BETWEEN @today AND DATEADD(DAY,7,@today)) AS Due7Suppliers;
/*4 service cases (30 d)*/ SELECT CaseId, CaseType, Reason, BranchId, Status, SlaHours, OpenedAt, FirstContactResolved, Csat, Value,
  CASE WHEN Status<>'Resolved' AND DATEDIFF(HOUR,OpenedAt,SYSDATETIME())>SlaHours THEN 1 ELSE 0 END AS Breached
  FROM core.ServiceCase WHERE OpenedAt >= DATEADD(DAY,-30,@today) AND BranchId IN (SELECT BranchId FROM @t);
/*5 customers*/ SELECT
  SUM(CASE WHEN CustomerType='Member' THEN 1 ELSE 0 END) Members,
  SUM(CASE WHEN CustomerType='Member' AND LastPurchaseDate >= DATEADD(DAY,-90,@today) THEN 1 ELSE 0 END) Active90,
  SUM(CASE WHEN CustomerType='Member' AND CreatedOn BETWEEN @from AND @to THEN 1 ELSE 0 END) NewInPeriod,
  SUM(CASE WHEN CustomerType='Member' AND CreatedOn BETWEEN @lyFrom AND @lyTo THEN 1 ELSE 0 END) NewLy,
  SUM(CASE WHEN CustomerType='Member' AND Visits12m>1 THEN 1 ELSE 0 END) Repeaters,
  SUM(CASE WHEN CustomerType='Member' AND ChurnScore>=0.75 THEN 1 ELSE 0 END) ChurnRisk,
  SUM(CASE WHEN CustomerType='Member' AND ChurnScore>=0.75 AND (SmsConsent=1 OR WhatsAppConsent=1) THEN 1 ELSE 0 END) ChurnReachable,
  AVG(CASE WHEN CustomerType='Member' THEN Value12m*3.2*(1-ChurnScore*0.6)*0.37 END) Clv,
  SUM(CASE WHEN CustomerType='Member' AND (SmsConsent=1 OR WhatsAppConsent=1 OR EmailConsent=1) THEN 1 ELSE 0 END) Contactable,
  SUM(CASE WHEN CustomerType='Member' AND SmsConsent=1 THEN 1 ELSE 0 END) SmsC, SUM(CASE WHEN CustomerType='Member' AND WhatsAppConsent=1 THEN 1 ELSE 0 END) WaC,
  SUM(CASE WHEN CustomerType='Member' AND EmailConsent=1 THEN 1 ELSE 0 END) EmailC, SUM(CAST(LoyaltyPoints AS BIGINT)) Points
  FROM dash.vw_Customer WHERE @all=1 OR HomeBranchId IN (SELECT BranchId FROM @t) OR CustomerType<>'Member';
/*6 channels*/ SELECT Channel, SUM(CASE WHEN BizDate BETWEEN @from AND @to THEN NetSales END) Net, SUM(CASE WHEN BizDate BETWEEN @lyFrom AND @lyTo THEN NetSales END) NetLy,
  SUM(CASE WHEN BizDate BETWEEN @from AND @to THEN Orders END) Orders, SUM(CASE WHEN BizDate BETWEEN @lyFrom AND @lyTo THEN Orders END) OrdersLy,
  SUM(CASE WHEN BizDate BETWEEN @from AND @to THEN Cancelled END) Cancelled, SUM(CASE WHEN BizDate BETWEEN @from AND @to THEN Settled END) Settled,
  MAX(CommissionPct) CommissionPct, MAX(FeePct) FeePct
  FROM core.ChannelDaily WHERE BizDate BETWEEN @lyFrom AND @to GROUP BY Channel;
/*7 promotions*/ SELECT PromoId, Name, PromoType, Status, BaselineSales, ActualSales, PromoCost, MarginPct, Redemptions FROM core.Promotion;
/*8 campaigns*/ SELECT CampaignId, Name, Channel, Spend, Reach, Clicks, Conversions, Revenue, NewCustomers, IsRetailMedia FROM core.Campaign;
/*9 procurement*/ SELECT
  (SELECT SUM(OpenValue) FROM dash.vw_PurchaseOrder WHERE Status<>'Closed') OpenPo, (SELECT COUNT(*) FROM dash.vw_PurchaseOrder WHERE Status<>'Closed') OpenPoCount,
  (SELECT COUNT(*) FROM dash.vw_PurchaseOrder WHERE Status='Overdue') OverduePo, (SELECT SUM(OpenValue) FROM dash.vw_PurchaseOrder WHERE Status='Overdue') OverduePoValue,
  (SELECT COUNT(*) FROM core.Grn WHERE IsPosted=0) PendingGrn, (SELECT COUNT(*) FROM core.Grn WHERE IsPosted=0 AND MatchStatus<>'3-way matched') GrnVariance,
  (SELECT SUM(CASE WHEN OnTime<InFull THEN OnTime ELSE InFull END)*1.0/NULLIF(SUM(DeliveriesDue),0) FROM core.SupplierPerformance WHERE MonthStart >= DATEADD(MONTH,-3,@today)) Otif,
  (SELECT SUM(CASE WHEN OnTime<InFull THEN OnTime ELSE InFull END)*1.0/NULLIF(SUM(DeliveriesDue),0) FROM core.SupplierPerformance WHERE MonthStart >= DATEADD(MONTH,-6,@today) AND MonthStart < DATEADD(MONTH,-3,@today)) OtifPrev,
  (SELECT SUM(Ppv) FROM core.SupplierPerformance WHERE MonthStart >= DATEADD(MONTH,-3,@today)) Ppv,
  (SELECT COUNT(DISTINCT SupplierId) FROM core.SupplierPerformance WHERE MonthStart >= DATEADD(MONTH,-3,@today) AND Ppv>0) PpvSuppliers,
  (SELECT SUM(s.LeadDays*p.V)/NULLIF(SUM(p.V),0) FROM dash.vw_Supplier s JOIN (SELECT SupplierId, SUM(PurchaseValue) V FROM core.SupplierPerformance GROUP BY SupplierId) p ON p.SupplierId=s.SupplierId) LeadTime,
  (SELECT SUM(PurchaseBudget) FROM core.Budget WHERE MonthStart = DATEFROMPARTS(YEAR(@today),MONTH(@today),1)) PurchaseBudget,
  (SELECT SUM(Amount) FROM core.PurchaseDaily WHERE BizDate >= DATEFROMPARTS(YEAR(@today),MONTH(@today),1)) PurchaseMtd;
/*10 warehouse*/ SELECT TaskType, COUNT(*) Cnt, SUM(CASE WHEN DueAt < SYSDATETIME() THEN 1 ELSE 0 END) Breaching FROM core.WmsTask WHERE Status='Open' GROUP BY TaskType;
/*11 zones+ship*/ SELECT (SELECT SUM(UsedBins)*1.0/NULLIF(SUM(Bins),0) FROM core.WarehouseZone) Capacity,
  (SELECT COUNT(*) FROM core.Shipment WHERE ShipDate >= DATEADD(DAY,-7,@today)) Shipments, (SELECT COUNT(*) FROM core.Shipment WHERE ShipDate >= DATEADD(DAY,-7,@today) AND Status LIKE 'Exception%') ShipExceptions,
  (SELECT COUNT(*) FROM core.Shipment WHERE ShipDate=@today) DispatchToday, (SELECT COUNT(*) FROM core.Shipment WHERE ShipDate=DATEADD(DAY,-1,@today)) DispatchYday,
  (SELECT SUM(CASE WHEN Status IN ('Delivered','Dispatched') OR (Status NOT IN ('Cancelled','RTO') AND PromisedBy>=@today) THEN 1 ELSE 0 END)*1.0/NULLIF(COUNT(*),0) FROM core.OnlineOrder WHERE OrderDate >= DATEADD(DAY,-30,@today)) FulfilmentSla;
/*12 finance*/ SELECT
  (SELECT SUM(a.OpeningBalance)+ISNULL((SELECT SUM(v.Debit-v.Credit) FROM dash.vw_Voucher v WHERE v.AccountId IN (SELECT AccountId FROM core.LedgerAccount WHERE GroupName='Cash-in-Hand' OR Name LIKE 'HDFC%')),0)
     FROM core.LedgerAccount a WHERE a.GroupName='Cash-in-Hand' OR a.Name LIKE 'HDFC%') CashBank,
  (SELECT -SUM(a.OpeningBalance) FROM core.LedgerAccount a WHERE a.Name LIKE 'SBI%') CcDrawn,
  (SELECT COUNT(*) FROM core.BankStatementLine WHERE MatchStatus<>'Matched') BankUnmatched, (SELECT SUM(ABS(Amount)) FROM core.BankStatementLine WHERE MatchStatus<>'Matched') BankUnmatchedValue,
  (SELECT COUNT(*) FROM core.CloseChecklist WHERE Status<>'ok' AND PeriodMonth=(SELECT MAX(PeriodMonth) FROM core.CloseChecklist)) CloseOpen,
  (SELECT SUM(Credit) FROM dash.vw_Voucher WHERE AccountName IN ('CGST Payable','SGST Payable') AND VoucherDate >= DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@today),MONTH(@today),1)) AND VoucherDate < DATEFROMPARTS(YEAR(@today),MONTH(@today),1)) GstPayable,
  (SELECT COUNT(*) FROM dash.vw_Voucher WHERE VoucherType IN ('Journal','Contra') AND DATEDIFF(DAY,'19000107',VoucherDate)%7=0) WeekendJournals;
/*13 tax*/ SELECT (SELECT COUNT(*) FROM core.EInvoice WHERE Status='Failed') EinvFailed, (SELECT COUNT(*) FROM core.EInvoice WHERE Status='Generated') EinvGenerated,
  (SELECT COUNT(*) FROM core.EWayBill WHERE ValidUntil BETWEEN SYSDATETIME() AND DATEADD(HOUR,24,SYSDATETIME())) EwbExpiring, (SELECT COUNT(*) FROM core.EWayBill WHERE ValidUntil > SYSDATETIME()) EwbActive,
  (SELECT SUM(ItcBooks-Itc2B) FROM core.ItcRecon WHERE ItcBooks<>Itc2B) ItcMismatch, (SELECT COUNT(*) FROM core.ItcRecon WHERE ItcBooks<>Itc2B) ItcSuppliers,
  (SELECT COUNT(*) FROM core.ComplianceCalendar WHERE DueDate BETWEEN @today AND DATEADD(DAY,15,@today)) FilingsDue,
  (SELECT TOP 1 CONCAT(Obligation,' · ',FORMAT(DueDate,'dd-MMM')) FROM core.ComplianceCalendar WHERE DueDate >= @today ORDER BY DueDate) NextFiling,
  (SELECT SUM(CASE WHEN IsLate=0 THEN 1 ELSE 0 END)*1.0/NULLIF(COUNT(*),0) FROM core.GstReturn) OnTimeFilings;
/*14 risk*/ SELECT EventType, Severity, Exposure, ModuleKey, Status FROM core.RiskEvent WHERE Status<>'Closed';
/*15 incidents*/ SELECT COUNT(*) OpenIncidents FROM core.Incident WHERE Status<>'Resolved';
/*16 energy*/ SELECT SUM(e.Kwh) Kwh, SUM(b.SqFt) SqFt FROM core.EnergyMonthly e JOIN dash.vw_Branch b ON b.BranchId=e.BranchId
  WHERE e.MonthStart = DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@today),MONTH(@today),1)) AND e.BranchId IN (SELECT BranchId FROM @t);
/*17 approvals*/ SELECT ApprovalNo, Title, Reference, Amount, SlaHours, Risk, DATEDIFF(HOUR,RequestedAt,SYSUTCDATETIME()) AgeHours FROM dash.ApprovalRequest
  WHERE Status='Open' AND CONCAT(',',RoleKeysCsv,',') LIKE CONCAT('%,',@role,',%');
/*18 size + accuracy*/ SELECT (SELECT AVG(AvailablePct)/100.0 FROM core.SizeAvailability) SizeAvail,
  (SELECT SUM(CASE WHEN l.SystemQty=l.CountedQty THEN 1 ELSE 0 END)*1.0/NULLIF(COUNT(*),0) FROM core.StockCountLine l JOIN core.StockCount c ON c.CountId=l.CountId WHERE c.BranchId IN (SELECT BranchId FROM @t)) Accuracy,
  (SELECT SUM(ABS(l.SystemQty-l.CountedQty)*i.CostRate) FROM core.StockCountLine l JOIN core.StockCount c ON c.CountId=l.CountId JOIN dash.vw_Item i ON i.ItemId=l.ItemId WHERE c.BranchId IN (SELECT BranchId FROM @t)) CountVarianceValue;
/*19 payroll run + AI feedback*/ SELECT (SELECT TOP 1 ChecksPassed*1.0/NULLIF(ChecksTotal,0) FROM core.PayrollRun ORDER BY PayMonth DESC) PayrollReady,
  (SELECT TOP 1 Status FROM core.PayrollRun ORDER BY PayMonth DESC) PayrollStatus,
  (SELECT AVG(CASE WHEN Useful=1 THEN 1.0 ELSE 0 END) FROM dash.DashboardInsightFeedback WHERE CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME())) AiAccept,
  (SELECT COUNT(*) FROM dash.DashboardInsightFeedback WHERE CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME())) AiFeedbackN;
/*20 cashier (own shift)*/ SELECT cs.*, (SELECT SUM(Sales)/NULLIF(SUM(Bills),0) FROM core.CounterShift x WHERE x.BranchId=cs.BranchId AND x.BizDate=cs.BizDate) BranchAbv,
  (SELECT SUM(Units)*1.0/NULLIF(SUM(Bills),0) FROM core.CounterShift x WHERE x.BranchId=cs.BranchId AND x.BizDate=cs.BizDate) BranchUpt,
  (SELECT SUM(AddOnBills)*1.0/NULLIF(SUM(Bills),0) FROM core.CounterShift x WHERE x.BranchId=cs.BranchId AND x.BizDate=cs.BizDate) BranchAttach
  FROM core.CounterShift cs WHERE cs.CashierLogin=@login AND cs.BizDate=@today;
/*21 budget*/ SELECT MonthStart, SUM(NetSalesBudget) Budget FROM core.Budget WHERE BranchId IN (SELECT BranchId FROM @t) GROUP BY MonthStart;
/*22 checklist today*/ SELECT SUM(CASE WHEN Status='Done' THEN 1 ELSE 0 END)*1.0/NULLIF(SUM(CASE WHEN Status<>'Pending' THEN 1 ELSE 0 END),0) OnTimePct
  FROM core.StoreChecklist WHERE BizDate=@today AND BranchId IN (SELECT BranchId FROM @t);
`;

async function loadMisc(req, P, brs) {
  const csv = brs.join(',');
  const sets = await db.queryMulti(req.db, MISC_SQL, {
    csv, all: req.scope.all ? 1 : 0, today: P.today, from: P.from, to: P.to, lyFrom: P.ly.from, lyTo: P.ly.to,
    role: req.user.role, login: req.user.login
  });
  return sets;
}

async function buildSnapshot(req, brsOverride = null) {
  const P = req.period; const brs = brsOverride || req.scope.branchIds;
  const key = `snap|${req.tenant.TenantId}|${req.user.role}|${req.user.login}|${brs.join(',')}|${iso(P.from)}|${iso(P.to)}|${iso(new Date())}`;
  const hit = getCache(key, 60 * 1000); if (hit) return hit;

  const [F, stock, transfers, misc] = await Promise.all([
    loadFacts(req),
    db.exec(req.db, 'dash.usp_StockStats', { BranchCsv: brs.join(','), AsOf: P.today }),
    db.exec(req.db, 'dash.usp_TransferCandidates', {}),
    loadMisc(req, P, brs)
  ]);
  const [emp, exits, cash, party, cases, cust, chans, promos, camps, proc, whTasks, whMisc, fin, tax, risk, inc, energy, appr, sizeAcc, payAi, myShift, budget, checklist] = misc;

  const frac = P.live ? P.fraction : null;
  const c = aggFacts(F, P.from, P.to, brs);
  const p = aggFacts(F, P.prev.from, P.prev.to, brs, frac);
  const l = aggFacts(F, P.ly.from, P.ly.to, brs, frac);
  const allB = req.scope.allBranches.map(b => b.BranchId);
  const cAll = aggFacts(F, P.from, P.to, allB);
  const branches = req.scope.allBranches.filter(b => brs.includes(b.BranchId));
  const sq = sum(branches, b => b.SqFt);

  /* target: approved budget when present (pro-rated by days), else LY + 15 % */
  let tgt = l.net * 1.15;
  if (budget.length) {
    let bsum = 0, covered = 0;
    for (let d = new Date(P.from); d <= P.to; d = addDays(d, 1)) {
      const ms = new Date(d.getFullYear(), d.getMonth(), 1); const row = budget.find(x => +new Date(x.MonthStart) === +ms);
      if (row) { bsum += +row.Budget / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); covered++; }
    }
    if (covered === P.days) tgt = bsum * (P.live ? (P.days - 1 + P.fraction) / P.days : 1);
  }

  /* forecast on scope totals */
  const totals = F.dates.map((_, i) => sum(brs, bi => { const x = (F.byBranch.get(bi) || [])[i]; return x ? x.s : 0; }));
  const fc = forecast(F.dates, totals, F.festival, 30, P.fraction);
  const fc91 = forecast(F.dates, totals, F.festival, 91, P.fraction);
  const fc30 = sum(fc.out, x => x.m);
  const ly30 = sum(fc.out, x => { const i = diffDays(F.d0, addDays(x.d, -364)); return i >= 0 ? totals[i] : 0; });
  const last28 = totals.slice(-29, -1).reduce((a, b) => a + b, 0) / 28 || 1;
  const fcMult = fc.out.length ? sum(fc.out.slice(0, 21), x => x.m) / 21 / last28 : 1;

  /* stock statistics per item (scope) */
  const st = stock.map(r => {
    const q = +r.OnHand, s30 = +r.Sold30, dpd = s30 / 30, doc = dpd ? q / dpd : 999;
    const need = Math.max(0, Math.round(dpd * fcMult * 21 - q));
    return { it: { id: r.ItemId, code: r.ItemCode, name: r.ItemName, brand: r.Brand, div: r.Division, mrp: +r.Mrp, rate: +r.CostRate, age: +r.AgeDays, last: +r.DaysSinceSale, dead: +r.DaysSinceSale > 90 && s30 === 0 },
      q, reserved: +r.Reserved, s30, dpd, doc, val: q * r.CostRate, mval: q * r.Mrp, need, fc: fcMult, stockoutLocations: +r.StockoutLocations, lostWeek: +r.LostSalesWeek };
  });

  /* employees */
  const employees = emp.map(e => {
    const risk = Math.min(1, (+e.Absent || 0) * 0.09 + (+e.Late || 0) * 0.035 + (e.EmploymentType === 'Probation' ? 0.15 : 0) + (+e.MonthlySalary < 16000 ? 0.08 : 0));
    return { id: e.EmployeeId, code: e.EmpCode, name: e.Name, br: e.BranchId, dept: e.Department, desig: e.Designation, type: e.EmploymentType, sal: +e.MonthlySalary,
      present: +e.Present || 0, late: +e.Late || 0, abs: +e.Absent || 0, rostered: +e.Rostered || 0, today: e.StatusToday, lateToday: +e.LateAvgToday || 0,
      gross: +e.GrossLast || 0, ot: +e.OtLast || 0, otPrev: +e.OtPrev || 0, ded: +e.DedLast || 0, risk };
  });
  const lh = sum(employees, e => e.present) * 9 * (P.days / 30);

  const ch = ['POS', 'WEB', 'MKT', 'B2B'].map(k => { const r = chans.find(x => x.Channel === k) || {}; return { k, n: { POS: 'Store POS', WEB: 'Web store', MKT: 'Marketplace', B2B: 'B2B / Dealer' }[k],
    v: +r.Net || 0, lv: +r.NetLy || 0, orders: +r.Orders || 0, ordersLy: +r.OrdersLy || 0, cancelled: +r.Cancelled || 0, settled: +r.Settled || 0, comm: +r.CommissionPct || 0, fee: +r.FeePct || 0 }; });
  const share = cAll.net ? c.net / cAll.net : 1;

  const Q = {
    key, P, brs, branches, all: req.scope.all, c, p, l, cAll, days: P.days, live: P.live, sq, tgt, share,
    sp: (k = 's') => seriesOf(F, brs, addDays(P.to, -13), P.to, k),
    pl: plFrom(c), plL: plFrom(l), plP: plFrom(p), plFrom,
    fc, fc91, fc30, ly30, fcMult, F, totals,
    st, sv: sum(st, x => x.val), mv: sum(st, x => x.mval),
    transfers: transfers.filter(t => brs.includes(t.ToBranchId) || brs.includes(t.FromBranchId)), emp: employees, exits: +(exits[0] || {}).Exits || 0, lh,
    cash: cash.map(x => ({ br: x.BranchId, ctr: x.CounterCode, name: x.CashierName, login: x.CashierLogin, bills: +x.Bills, sales: +x.Sales, units: +x.Units, addOn: +x.AddOn,
      voids: +x.Voids, refunds: +x.Refunds, ovr: +x.Overrides, cashVarAbs: +x.CashVarAbs, chk: +x.Checkout, queue: +x.Queue, target: +x.Target })),
    party: party[0] || {}, cases, cust: cust[0] || {}, ch, promos, camps, proc: proc[0] || {},
    wh: { tasks: whTasks, ...(whMisc[0] || {}) }, fin: fin[0] || {}, tax: tax[0] || {}, risk, incidents: +(inc[0] || {}).OpenIncidents || 0,
    energy: energy[0] || {}, approvals: appr, sizeAcc: sizeAcc[0] || {}, payAi: payAi[0] || {}, my: myShift[0] || null,
    staleBranches: branches.filter(b => b.FootfallSource !== 'POS bill proxy' && b.FootfallLastReadingAt && (Date.now() - new Date(b.FootfallLastReadingAt)) > 60 * 60000).map(b => b.Name),
    festival: F.festival,
    checklist: checklist[0] && checklist[0].OnTimePct != null ? +checklist[0].OnTimePct : null,
    discountLeak: sum(risk.filter(r => /Discount/i.test(r.EventType)), r => +r.Exposure), discountLeakCount: risk.filter(r => /Discount/i.test(r.EventType)).length
  };
  Q.anomalies = anomalies(F.dates, brs.map(b => [b, F.byBranch.get(b) || []]), F.festival, fc, 45);
  Q.branchStats = () => branches.map(b => {
    const bc = aggFacts(F, P.from, P.to, [b.BranchId]), bl = aggFacts(F, P.ly.from, P.ly.to, [b.BranchId], frac);
    return { id: b.BranchId, code: b.BranchCode, name: `${b.Name} · ${b.Area}`, short: b.Name, sqft: b.SqFt, comparable: !!b.IsComparable, c: bc, l: bl,
      tgt: bl.net * 1.15, ach: bl.net ? bc.net / (bl.net * 1.15) : null, g: bl.net ? bc.net / bl.net - 1 : null, psf: bc.net / b.SqFt, gm: bc.net ? bc.gm / bc.net : 0,
      contrib: bc.gm - bc.net * 0.151, conv: bc.f ? bc.nf / bc.f : null, abv: bc.n ? bc.s / bc.n : 0, ret: bc.s ? bc.r / bc.s : 0, shr: bc.net ? bc.sh / bc.net : 0 };
  });
  return setCache(key, Q);
}

/* ---------- licensee portfolio (platform DB) ---------- */
async function buildPlatformSnapshot() {
  const hit = getCache('platform', 60 * 1000); if (hit) return hit;
  const [tenants, usage, tickets, costs, adoption] = await db.queryMulti(db.platformPool(), `
    SELECT t.TenantId, t.TenantCode, t.Name, t.Industry, t.City, t.PlanCode, t.SeatLimit, t.AnnualFee, t.AnnualFeeLy, t.RenewalDate, t.AmcStatus, t.DbName, t.IsActive,
           (SELECT COUNT(*) FROM plat.AppUser u WHERE u.TenantId=t.TenantId AND u.IsActive=1) AS UsedSeats,
           (SELECT COUNT(*) FROM plat.TenantModule m WHERE m.TenantId=t.TenantId AND m.IsEnabled=1) AS Modules,
           (SELECT COUNT(*) FROM plat.AuthEvent e WHERE e.TenantId=t.TenantId AND e.EventType='LOGIN_OK' AND e.CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME())) AS Logins30
      FROM plat.Tenant t ORDER BY t.TenantId;
    SELECT TenantId, MonthStart, ActiveUsers, Logins, GmvAmount FROM plat.TenantUsageMonthly WHERE MonthStart >= DATEADD(MONTH,-12,SYSUTCDATETIME()) ORDER BY MonthStart;
    SELECT TenantId, COUNT(*) AS OpenTickets, SUM(CASE WHEN DATEDIFF(HOUR,OpenedAt,SYSUTCDATETIME())>SlaHours THEN 1 ELSE 0 END) AS Breached,
           AVG(DATEDIFF(MINUTE,OpenedAt,ISNULL(FirstResponseAt,SYSUTCDATETIME()))*1.0) AS Frt FROM plat.SupportTicket WHERE Status<>'Resolved' GROUP BY TenantId;
    SELECT TenantId, InfraCost, AiCost FROM plat.TenantCostMonthly WHERE MonthStart = (SELECT MAX(MonthStart) FROM plat.TenantCostMonthly);
    SELECT TenantId, ModuleKey, IsEnabled, CASE WHEN LastUsedAt >= DATEADD(DAY,-30,SYSUTCDATETIME()) THEN 1 ELSE 0 END AS Used FROM plat.TenantModule;`);
  const T = tenants.map(t => {
    const u = usage.filter(x => x.TenantId === t.TenantId);
    const trend = u.map(x => +x.GmvAmount); const g = trend.length > 12 ? trend[trend.length - 1] / trend[0] - 1 : (trend.length > 1 ? trend[trend.length - 1] / trend[0] - 1 : 0);
    const tk = tickets.find(x => x.TenantId === t.TenantId) || {}; const cs = costs.find(x => x.TenantId === t.TenantId) || {};
    const used = +t.UsedSeats, lic = +t.SeatLimit;
    const renewDays = t.RenewalDate ? Math.round((new Date(t.RenewalDate) - new Date()) / 86400000) : null;
    const health = Math.round(Math.max(15, Math.min(98, 40 + g * 120 + (lic ? used / lic : 0) * 25 + Math.min(+t.Logins30 / 2000, 1) * 15 - (t.AmcStatus === 'Overdue' ? 20 : t.AmcStatus === 'Due' ? 6 : 0))));
    return { ...t, used, lic, trend, months: u.map(x => x.MonthStart), mtd: trend[trend.length - 1] || 0, g, health, renewDays,
      open: +tk.OpenTickets || 0, breach: +tk.Breached || 0, frt: +tk.Frt || 0, infra: +cs.InfraCost || 0, ai: +cs.AiCost || 0,
      adoption: adoption.filter(a => a.TenantId === t.TenantId) };
  });
  return setCache('platform', { tenants: T });
}

function invalidate(prefix = '') { for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k); }

module.exports = { buildSnapshot, buildPlatformSnapshot, plFrom, aggFacts, seriesOf, loadFacts, invalidate, festFactor, sum, avg };
