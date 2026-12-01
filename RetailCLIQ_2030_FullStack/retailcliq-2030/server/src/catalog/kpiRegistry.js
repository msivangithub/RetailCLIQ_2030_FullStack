'use strict';
/**
 * Governed KPI registry (mirror of dash.DashboardKPIDefinition).
 * Each KPI: key, module, name, unit, formula text, refresh cadence, calc(Q), options
 *   th:[onTrack, critical] dir: 1 higher-better / -1 lower-better / 0 neutral, ai: model-driven, rel: % is a ratio
 * calc returns { v, cmp, basis, tgt, sub, spark, st, stale, na }.
 * Thresholds in dash.DashboardKPIThreshold override th/dir per tenant (see kpiService).
 * `npm run db:sync-kpis` upserts these definitions into each tenant DB.
 */
const { sum, avg } = require('../services/snapshot');

const KPI = {}; const ORDER = [];
function K(key, mod, n, u, f, r, calc, o = {}) { KPI[key] = { key, mod, n, u, f, r, calc, ver: 1, ...o }; ORDER.push(key); }

const dpct = (a, b) => (b ? a / b - 1 : null);
const div = (a, b) => (b ? a / b : null);
const sh = v => { const a = Math.abs(v); const s = v < 0 ? '-' : ''; return a >= 1e7 ? `${s}₹${(a / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `${s}₹${(a / 1e5).toFixed(2)} L` : a >= 1e3 ? `${s}₹${(a / 1e3).toFixed(1)} K` : `${s}₹${Math.round(a)}`; };
const pct = (v, d = 1) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const nf = v => Math.round(v).toLocaleString('en-IN');
const pl = (Q, k, L = Q.pl) => L.find(x => x.k === k);

/* ---------- shared calcs over the snapshot ---------- */
const deadVal = Q => sum(Q.st.filter(x => x.it.dead), x => x.val);
const stockouts = Q => Q.st.filter(x => x.q <= 2 && x.s30 > 0);
const excessVal = Q => sum(Q.st.filter(x => x.doc > 120 && !x.it.dead), x => x.val * (1 - 120 / x.doc));
const voidRate = Q => div(sum(Q.cash, x => x.voids), sum(Q.cash, x => x.bills));
const online = Q => Q.ch.filter(c => c.k === 'WEB' || c.k === 'MKT');
const livePromos = Q => Q.promos.filter(p => p.Status === 'Live');
const paidCamps = Q => Q.camps.filter(c => !c.IsRetailMedia);
const recv = Q => (+Q.party.Receivables || 0) * (Q.all ? 1 : Q.share);
const payb = Q => +Q.party.Payables || 0;
const attend = Q => { const r = sum(Q.emp, e => e.rostered); return { r, p: sum(Q.emp, e => e.present), a: sum(Q.emp, e => e.abs) }; };
const myApprovals = Q => Q.approvals;
function cashForecast(Q) {
  let run = +Q.fin.CashBank || 0; const rec = +Q.party.Receivables || 0; const payroll = sum(Q.emp, e => e.sal);
  return Array.from({ length: 13 }, (_, w) => {
    const s = sum(Q.fc91.out.slice(w * 7, w * 7 + 7), x => x.m);
    const inflow = s * 0.98 + rec * 0.06 / (w + 1);
    const out = s * 0.78 + (w === 0 ? +Q.party.Due7 || 0 : 0) + (w % 4 === 0 ? payroll + Q.branches.length * 180000 : 0);
    run += inflow - out; return { w: w + 1, inflow, out, bal: run };
  });
}

/* ---------------- 00 Platform (Licensee) — Q.plat ---------------- */
const T = Q => (Q.plat ? Q.plat.tenants.filter(t => t.IsActive) : []);
const ARR = Q => sum(T(Q), t => +t.AnnualFee);
K('ARR', 'm00', 'ARR', 'cur', 'Annualised recurring subscription revenue from active contracts (excl. one-time fees)', 'Monthly', Q => ({ v: ARR(Q), sub: 'MRR ' + sh(ARR(Q) / 12) }), { dir: 1 });
K('MRR', 'm00', 'MRR', 'cur', 'ARR / 12 for active recurring contracts', 'Monthly', Q => ({ v: ARR(Q) / 12 }), { dir: 1 });
K('NRR', 'm00', 'Net revenue retention', 'pct', 'Current recurring revenue of tenants active 12 months ago / their recurring revenue then', 'Monthly', Q => { const L = T(Q).filter(t => t.AnnualFeeLy != null); const ly = sum(L, t => +t.AnnualFeeLy); return { v: ly ? sum(L, t => +t.AnnualFee) / ly : null, sub: L.length + ' cohort tenants' }; }, { th: [1.05, 1], dir: 1 });
K('TENANT_HEALTH', 'm00', 'Tenant portfolio health', 'score', 'Avg composite of growth, seat use, logins and AMC status', 'Daily', Q => ({ v: T(Q).length ? Math.round(avg(T(Q), t => t.health)) : null, sub: T(Q).filter(t => t.health < 50).length + ' at risk' }), { th: [70, 55], dir: 1 });
K('RENEWALS_90', 'm00', 'Renewals in 90 days', 'cur', 'Contract value with renewal date within 90 days', 'Daily', Q => { const L = T(Q).filter(t => t.renewDays != null && t.renewDays >= -30 && t.renewDays <= 90); return { v: sum(L, t => +t.AnnualFee), sub: L.length + ' tenants · ' + L.filter(t => t.renewDays <= 30).length + ' ≤30d', st: T(Q).some(t => t.AmcStatus === 'Overdue') ? 'warn' : 'ok' }; });
K('MODULE_ADOPTION', 'm00', 'Module adoption', 'pct', 'Modules actively used (30d) / modules enabled, all tenants', 'Daily', Q => { const a = T(Q).flatMap(t => t.adoption.filter(x => x.IsEnabled)); return { v: div(a.filter(x => x.Used).length, a.length), sub: a.filter(x => x.Used).length + ' of ' + a.length + ' enabled' }; }, { th: [0.75, 0.6], dir: 1 });
K('SEAT_UTIL', 'm00', 'Seat utilisation', 'pct', 'Active named users / licensed seats', 'Daily', Q => ({ v: div(sum(T(Q), t => t.used), sum(T(Q), t => t.lic)), sub: T(Q).filter(t => t.used >= t.lic).length + ' at limit' }), { th: [0.7, 0.5], dir: 1 });
K('SUPPORT_SLA', 'm00', 'Support SLA breach', 'pct', 'Breached tickets / open tickets', 'Near real-time · 5 min', Q => ({ v: div(sum(T(Q), t => t.breach), Math.max(1, sum(T(Q), t => t.open))), sub: sum(T(Q), t => t.open) + ' open tickets' }), { th: [0.08, 0.15], dir: -1 });
K('AI_UNIT_COST', 'm00', 'Cloud & AI cost / user', 'cur0', '(Infra + model cost) / active users, per month', 'Daily', Q => { const c = sum(T(Q), t => t.infra + t.ai); return { v: div(c, sum(T(Q), t => t.used)), sub: 'AI ' + pct(div(sum(T(Q), t => t.ai), c), 0) + ' of cost' }; }, { dir: -1 });

/* ---------------- 01 Executive ---------------- */
K('NET_SALES', 'm01', 'Net sales', 'cur', 'Gross sales − discounts − returns, excluding collected taxes', 'Near real-time · 60s', Q => ({ v: Q.c.net, cmp: Q.l.net, basis: 'ly', tgt: Q.tgt, spark: Q.sp() }), { dir: 1 });
K('SALES_GROWTH', 'm01', 'Sales growth', 'pct', '(Current comparable net sales − prior comparable) / prior comparable', 'Daily', Q => ({ v: dpct(Q.c.net, Q.l.net), sub: 'vs prior period ' + pct(dpct(Q.c.net, Q.p.net)) }), { th: [0.08, 0], dir: 1, rel: 1 });
K('TARGET_ACHIEVEMENT', 'm01', 'Target achievement', 'pct', 'Actual net sales / approved target (budget, else LY +15%)', 'Daily', Q => ({ v: div(Q.c.net, Q.tgt), sub: 'target ' + sh(Q.tgt) }), { th: [0.97, 0.88], dir: 1, rel: 1 });
K('GROSS_PROFIT', 'm01', 'Gross profit', 'cur', 'Net sales − COGS (weighted average cost)', 'Daily / close', Q => ({ v: Q.c.gm, cmp: Q.l.gm, basis: 'ly' }), { dir: 1 });
K('GROSS_MARGIN_PCT', 'm01', 'Gross margin %', 'pct', 'Gross profit / net sales × 100; null if net sales = 0', 'Daily / close', Q => ({ v: div(Q.c.gm, Q.c.net), cmp: div(Q.l.gm, Q.l.net), basis: 'ly' }), { th: [0.37, 0.34], dir: 1 });
K('EBITDA', 'm01', 'EBITDA', 'cur', 'Gross profit − operating expenses (before interest, tax, depreciation)', 'Close', Q => { const x = pl(Q, 'PBDIT'), y = pl(Q, 'PBDIT', Q.plL); return { v: x.v, cmp: y.v, basis: 'ly', sub: pct(x.p) + ' margin' }; }, { dir: 1 });
K('CASH_POSITION', 'm01', 'Cash & bank', 'cur', 'Cash-in-hand + current account balances (book)', 'Near real-time · 60s', Q => ({ v: Q.fin.CashBank == null ? null : +Q.fin.CashBank, sub: 'CC drawn ' + sh(+Q.fin.CcDrawn || 0) }), { dir: 1 });
K('WORKING_CAPITAL', 'm01', 'Working capital', 'cur', 'Receivables + inventory − payables', 'Daily', Q => ({ v: recv(Q) + Q.sv - payb(Q), sub: 'Inv ' + sh(Q.sv) + ' · AR ' + sh(recv(Q)) }), { dir: 0 });
K('FORECAST_30', 'm01', '30-day forecast', 'cur', 'Seasonal + festival-calendar model, next 30 days', 'Daily (model v2.1)', Q => ({ v: Q.fc30, tgt: Q.ly30 * 1.15, sub: 'range ' + sh(sum(Q.fc.out, x => x.lo)) + '–' + sh(sum(Q.fc.out, x => x.hi)) }), { ai: 1, dir: 1 });
K('APPROVALS_PENDING', 'm01', 'Decisions awaiting approval', 'num', 'Open approval requests within your authority', 'Near real-time · 60s', Q => { const L = myApprovals(Q); return { v: L.length, sub: sh(sum(L, a => +a.Amount)) + ' · ' + L.filter(a => a.SlaHours - a.AgeHours <= 4).length + ' due ≤4h', st: L.some(a => a.SlaHours - a.AgeHours <= 2) ? 'warn' : 'ok' }; });

/* ---------------- 02 Branch ---------------- */
K('SSSG', 'm02', 'Same-store sales growth', 'pct', 'Comparable branches only (≥13 months trading)', 'Daily', Q => { const b = Q.branchStats().filter(x => x.comparable); if (!b.length) return { v: null, na: 'No comparable branch in scope' }; return { v: dpct(sum(b, x => x.c.net), sum(b, x => x.l.net)), sub: b.length + ' of ' + Q.branches.length + ' branches comparable' }; }, { th: [0.08, 0], dir: 1, rel: 1 });
K('BRANCHES_ON_TARGET', 'm02', 'Branches on target', 'txt', 'Branches with ≥97% target achievement', 'Daily', Q => { const b = Q.branchStats(); const n = b.filter(x => x.ach >= 0.97).length; const r = b.length ? n / b.length : 0; return { v: n + ' / ' + b.length, st: r >= 0.6 ? 'ok' : r >= 0.34 ? 'warn' : 'crit' }; });
K('SALES_PER_SQFT', 'm02', 'Sales per sq.ft', 'cur0', 'Net sales / selling area (sq.ft) for period', 'Daily', Q => ({ v: div(Q.c.net, Q.sq), cmp: div(Q.l.net, Q.sq), basis: 'ly' }), { dir: 1 });
K('BRANCH_CONTRIB', 'm02', 'Branch contribution', 'cur', 'Gross profit − occupancy − employment − energy (allocated)', 'Close', Q => ({ v: Q.c.gm - Q.c.net * 0.151, cmp: Q.l.gm - Q.l.net * 0.151, basis: 'ly', sub: pct(div(Q.c.gm - Q.c.net * 0.151, Q.c.net)) + ' of sales' }), { dir: 1 });

/* ---------------- 03 Sales & Unified Commerce ---------------- */
K('ONLINE_SHARE', 'm03', 'Digital channel share', 'pct', '(Web + marketplace net sales) / all-channel net sales', 'Near real-time · 60s', Q => { const t = sum(Q.ch, c => c.v), tl = sum(Q.ch, c => c.lv); return { v: div(sum(online(Q), c => c.v), t), cmp: div(sum(online(Q), c => c.lv), tl), basis: 'ly' }; }, { dir: 1 });
K('ORDERS', 'm03', 'Online orders', 'num', 'Web + marketplace orders created in period', 'Near real-time · 60s', Q => ({ v: sum(online(Q), c => c.orders), cmp: sum(online(Q), c => c.ordersLy), basis: 'ly' }), { dir: 1 });
K('AOV', 'm03', 'Avg online order value', 'cur0', 'Online net sales / online orders', 'Near real-time · 60s', Q => ({ v: div(sum(online(Q), c => c.v), sum(online(Q), c => c.orders)), cmp: div(sum(online(Q), c => c.lv), sum(online(Q), c => c.ordersLy)), basis: 'ly' }), { dir: 1 });
K('FULFILMENT_SLA', 'm03', 'Fulfilment SLA', 'pct', 'Orders dispatched within promised SLA / orders due (30 d)', '5 min', Q => ({ v: Q.wh.FulfilmentSla == null ? null : +Q.wh.FulfilmentSla, sub: 'promise 24h metro / 48h rest' }), { th: [0.95, 0.9], dir: 1 });
K('CANCEL_RATE', 'm03', 'Cancellation + RTO', 'pct', '(Cancelled + returned-to-origin orders) / orders', '5 min', Q => ({ v: div(sum(online(Q), c => c.cancelled), sum(online(Q), c => c.orders)) }), { th: [0.06, 0.1], dir: -1 });
K('DISCOUNT_RATE', 'm03', 'Discount rate', 'pct', '(Cash + card + promo discounts) / gross sales', 'Near real-time · 60s', Q => ({ v: div(Q.c.cd + Q.c.kd, Q.c.s), cmp: div(Q.l.cd + Q.l.kd, Q.l.s), basis: 'ly' }), { th: [0.035, 0.05], dir: -1 });

/* ---------------- 04 Store Operations ---------------- */
const staleNote = Q => (Q.live && Q.staleBranches.length ? Q.staleBranches.join(', ') + ' sensor stale' : null);
K('FOOTFALL', 'm04', 'Footfall', 'num', 'Counted walk-ins (door sensor / POS proxy per branch)', '5 min', Q => ({ v: Q.c.f, cmp: Q.l.f, basis: 'ly', spark: Q.sp('f'), stale: staleNote(Q) }), { dir: 1 });
K('CONVERSION_RATE', 'm04', 'Conversion rate', 'pct', 'Completed bills / measured footfall × 100 (days without footfall excluded)', '5 min', Q => ({ v: div(Q.c.nf, Q.c.f), cmp: div(Q.l.nf, Q.l.f), basis: 'ly', stale: Q.c.footNull ? Q.c.footNull + ' branch-days excluded (no sensor data)' : null }), { th: [0.34, 0.3], dir: 1 });
K('AVG_TRANSACTION_VALUE', 'm04', 'Avg transaction value', 'cur0', 'Net sales / completed sales transactions (voids excluded)', 'Near real-time · 60s', Q => { const s = Q.sp('s'), n = Q.sp('n'); return { v: div(Q.c.s, Q.c.n), cmp: div(Q.l.s, Q.l.n), basis: 'ly', spark: s.map((v, i) => (n[i] ? v / n[i] : 0)) }; }, { dir: 1 });
K('UNITS_PER_TRANSACTION', 'm04', 'Units per transaction', 'dec', 'Net units sold / completed transactions', 'Near real-time · 60s', Q => ({ v: div(Q.c.u, Q.c.n), cmp: div(Q.l.u, Q.l.n), basis: 'ly' }), { dir: 1 });
K('CHECKOUT_TIME', 'm04', 'Avg checkout time', 'sec', 'Bill open → payment complete, average seconds', 'Near real-time · 60s', Q => ({ v: Q.cash.length ? Math.round(avg(Q.cash, c => c.chk)) : null }), { th: [75, 95], dir: -1 });
K('VOID_RATE', 'm04', 'Void rate', 'pct2', 'Voided bills / completed bills (count)', 'Near real-time · 60s', Q => ({ v: voidRate(Q), sub: sum(Q.cash, x => x.voids) + ' voids · ' + sum(Q.cash, x => x.refunds) + ' refunds' }), { th: [0.015, 0.03], dir: -1 });
K('CASH_VARIANCE', 'm04', 'Cash variance', 'cur0', 'Σ |expected − declared cash| at shift close', 'Shift close', Q => ({ v: sum(Q.cash, c => c.cashVarAbs), sub: Q.cash.filter(c => c.cashVarAbs > 500).length + ' counters > ₹500' }), { th: [1500, 4000], dir: -1 });
K('CHECKLIST', 'm04', 'Store checklist done', 'pct', 'Tasks completed on time / tasks due so far today', '5 min', Q => ({ v: Q.checklist ?? null, sub: 'opening + hygiene + VM' }), { th: [0.95, 0.85], dir: 1 });

/* ---------------- 05 Product & Merchandising ---------------- */
K('SELL_THROUGH', 'm05', 'Sell-through (30d)', 'pct', 'Units sold / (units sold + on hand) for active styles', 'Daily', Q => { const s = sum(Q.st, x => x.s30), q = sum(Q.st, x => x.q); return { v: div(s, s + q) }; }, { th: [0.25, 0.15], dir: 1 });
K('GMROI', 'm05', 'GMROI', 'x', 'Annualised gross margin / average inventory at cost', 'Monthly', Q => ({ v: div(Q.c.gm * 365 / Q.days, Q.sv) }), { th: [2.5, 1.8], dir: 1 });
K('MARKDOWN_PCT', 'm05', 'Markdown %', 'pct', 'Markdown value / gross sales', 'Daily', Q => ({ v: div(Q.c.md, Q.c.s), cmp: div(Q.l.md, Q.l.s), basis: 'ly' }), { th: [0.07, 0.09], dir: -1 });
K('A_CLASS', 'm05', 'A-class SKU share', 'pct', '% of SKUs producing 80% of sales value (Pareto)', 'Daily', Q => { const v = Q.st.map(x => x.s30 * x.it.mrp).sort((a, b) => b - a); const t = sum(v); let c = 0, n = 0; for (const x of v) { c += x; n++; if (c >= t * 0.8) break; } return { v: div(n, v.length), sub: n + ' of ' + v.length + ' SKUs' }; }, { dir: 0 });
K('SIZE_AVAIL', 'm05', 'Core size availability', 'pct', 'Size-options in stock / size-options planned (S–XXL)', 'Daily', Q => ({ v: Q.sizeAcc.SizeAvail == null ? null : +Q.sizeAcc.SizeAvail }), { th: [0.9, 0.8], dir: 1 });
K('NEW_LAUNCH_ST', 'm05', 'New launch sell-through', 'pct', 'Sell-through of styles introduced ≤45 days', 'Daily', Q => { const L = Q.st.filter(x => x.it.age <= 45); const s = sum(L, x => x.s30), q = sum(L, x => x.q); return { v: L.length ? div(s, s + q) : null, sub: L.length + ' new styles' }; }, { th: [0.3, 0.18], dir: 1 });

/* ---------------- 06 Pricing & Promotions ---------------- */
K('PRICE_REALIZATION', 'm06', 'Price realisation', 'pct', '1 − (markdown + discounts) / gross sales', 'Daily', Q => ({ v: Q.c.s ? 1 - (Q.c.md + Q.c.cd + Q.c.kd) / Q.c.s : null, cmp: Q.l.s ? 1 - (Q.l.md + Q.l.cd + Q.l.kd) / Q.l.s : null, basis: 'ly' }), { th: [0.9, 0.86], dir: 1 });
K('DISCOUNT_LEAKAGE', 'm06', 'Discount leakage', 'cur', 'Open discount-override exposure flagged by risk rules', 'Near real-time · 60s', Q => ({ v: Q.discountLeak ?? null, sub: (Q.discountLeakCount || 0) + ' overrides' }), { dir: -1 });
K('PROMO_UPLIFT', 'm06', 'Promotion uplift', 'pct', '(Promo-period sales − baseline) / baseline, live promotions', 'Daily', Q => { const L = livePromos(Q); return { v: div(sum(L, p => p.ActualSales - p.BaselineSales), sum(L, p => +p.BaselineSales)), sub: 'baseline = 4-wk pre-period, seasonality-adjusted' }; }, { th: [0.15, 0.05], dir: 1, ai: 1 });
K('PROMO_ROI', 'm06', 'Promotion incremental ROI', 'pct', '(Incremental margin − promo cost) / promo cost', 'Campaign close', Q => { const r = Q.promos.map(p => ({ c: +p.PromoCost, i: (p.ActualSales - p.BaselineSales) * p.MarginPct })); return { v: div(sum(r, x => x.i - x.c), sum(r, x => x.c)), sub: r.filter(x => x.i < x.c).length + ' promos negative' }; }, { th: [0.5, 0], dir: 1 });
K('REDEMPTIONS', 'm06', 'Scheme redemptions', 'num', 'Coupons / schemes redeemed in live promotions', 'Near real-time · 60s', Q => ({ v: sum(livePromos(Q), p => +p.Redemptions) }), { dir: 1 });

/* ---------------- 07 Customer & Loyalty ---------------- */
K('ACTIVE_CUSTOMERS', 'm07', 'Active customers (90d)', 'num', 'Distinct members with ≥1 qualifying purchase in 90 days', 'Daily', Q => ({ v: +Q.cust.Active90 || 0, sub: 'of ' + nf(+Q.cust.Members || 0) + ' members' }), { dir: 1 });
K('NEW_CUSTOMERS', 'm07', 'New customers', 'num', 'Members enrolled in period', 'Daily', Q => ({ v: +Q.cust.NewInPeriod || 0, cmp: +Q.cust.NewLy || 0, basis: 'ly' }), { dir: 1 });
K('REPEAT_PURCHASE_RATE', 'm07', 'Repeat purchase rate', 'pct', 'Members with 2+ visits / members with ≥1 (12 months)', 'Monthly', Q => ({ v: div(+Q.cust.Repeaters, +Q.cust.Members), sub: 'members, 12 months' }), { th: [0.6, 0.45], dir: 1 });
K('CUSTOMER_CLV', 'm07', 'Avg customer CLV (3y)', 'cur0', 'Expected contribution over 36 months; margin-based model v1.3', 'Monthly', Q => ({ v: Q.cust.Clv == null ? null : +Q.cust.Clv, sub: 'contribution basis' }), { ai: 1, dir: 1 });
K('CHURN_RISK_COUNT', 'm07', 'Churn-risk customers', 'num', 'Members with churn probability ≥ 0.75 (rule+model v1.3)', 'Daily', Q => ({ v: +Q.cust.ChurnRisk || 0, sub: nf(+Q.cust.ChurnReachable || 0) + ' opted-in, reachable' }), { ai: 1, dir: -1 });
K('LOYALTY_LIABILITY', 'm07', 'Loyalty liability', 'cur', 'Outstanding redeemable points × point value (₹0.25)', 'Daily', Q => ({ v: (+Q.cust.Points || 0) * 0.25 }), { dir: 0 });
K('CONTACTABLE', 'm07', 'Contactable audience', 'pct', 'Members with valid consent on ≥1 channel', 'Daily', Q => ({ v: div(+Q.cust.Contactable, +Q.cust.Members), sub: 'SMS ' + pct(div(+Q.cust.SmsC, +Q.cust.Members), 0) + ' · WhatsApp ' + pct(div(+Q.cust.WaC, +Q.cust.Members), 0) }), { th: [0.75, 0.6], dir: 1 });

/* ---------------- 08 Marketing ---------------- */
K('CAMPAIGN_SPEND', 'm08', 'Campaign spend', 'cur', 'Paid media + messaging cost', 'Daily', Q => ({ v: sum(paidCamps(Q), c => +c.Spend), sub: paidCamps(Q).length + ' campaigns' }), { dir: 0 });
K('CAMPAIGN_ROAS', 'm08', 'ROAS', 'x', 'Attributed revenue / ad spend (7-day click, last-touch)', 'Campaign', Q => ({ v: div(sum(paidCamps(Q), c => +c.Revenue), sum(paidCamps(Q), c => +c.Spend)) }), { th: [8, 4], dir: 1 });
K('CAC', 'm08', 'Customer acquisition cost', 'cur0', 'Campaign spend / new customers attributed', 'Campaign', Q => ({ v: div(sum(paidCamps(Q), c => +c.Spend), sum(paidCamps(Q), c => +c.NewCustomers)) }), { th: [150, 250], dir: -1 });
K('ATTRIBUTED_REV', 'm08', 'Attributed revenue', 'cur', 'Revenue attributed to campaigns (window 7d)', 'Daily', Q => ({ v: sum(paidCamps(Q), c => +c.Revenue) }), { dir: 1 });
K('RETAIL_MEDIA_REV', 'm08', 'Retail media income', 'cur', 'Advertiser fees from in-store screens / app placements', 'Monthly', Q => ({ v: sum(Q.camps.filter(c => c.IsRetailMedia), c => +c.Revenue), sub: Q.camps.filter(c => c.IsRetailMedia).length + ' advertisers' }), { dir: 1 });

/* ---------------- 09 Inventory ---------------- */
K('INVENTORY_VALUE', 'm09', 'Inventory value', 'cur', 'On-hand qty × weighted average cost', 'Daily snapshot', Q => ({ v: Q.sv, sub: sh(Q.mv) + ' at MRP' }), { dir: 0 });
K('ATP_UNITS', 'm09', 'Available to promise', 'num', 'On-hand − reserved (units)', 'Near real-time · 60s', Q => { const q = sum(Q.st, x => x.q), r = sum(Q.st, x => x.reserved); return { v: q - r, sub: pct(div(r, q)) + ' reserved' }; }, { dir: 0 });
K('STOCK_COVER_DAYS', 'm09', 'Days of cover', 'days', 'Stock value / forecast avg daily demand at cost (zero demand excluded)', 'Daily', Q => ({ v: div(Q.sv, sum(Q.st, x => x.dpd * x.it.rate * x.fc)) }), { th: [90, 120], dir: -1 });
K('DEAD_STOCK_VALUE', 'm09', 'Dead stock (90d+)', 'cur', 'Value of SKUs with no sale for 90+ days', 'Daily', Q => ({ v: deadVal(Q), sub: Q.st.filter(x => x.it.dead && x.q > 0).length + ' styles' }), { dir: -1 });
K('STOCKOUT_SKUS', 'm09', 'Stock-out SKUs', 'num', 'Selling SKUs with ≤2 units in scope', 'Near real-time · 60s', Q => ({ v: stockouts(Q).length, sub: 'lost sales est. ' + sh(sum(Q.st, x => x.lostWeek)) + '/wk' }), { th: [5, 15], dir: -1 });
K('EXCESS_VALUE', 'm09', 'Excess stock', 'cur', 'Value above 120 days cover (non-dead)', 'Daily', Q => ({ v: excessVal(Q) }), { dir: -1 });
K('STOCK_ACCURACY', 'm09', 'Stock accuracy', 'pct', 'Matched counted lines / counted lines (last cycle count)', 'Count event', Q => ({ v: Q.sizeAcc.Accuracy == null ? null : +Q.sizeAcc.Accuracy, sub: 'value variance ' + sh(+Q.sizeAcc.CountVarianceValue || 0) }), { th: [0.98, 0.95], dir: 1 });
K('SHRINKAGE_PCT', 'm09', 'Shrinkage', 'pct2', 'Unexplained stock loss / net sales', 'Close', Q => ({ v: div(Q.c.sh, Q.c.net), cmp: div(Q.l.sh, Q.l.net), basis: 'ly' }), { th: [0.01, 0.015], dir: -1 });
K('TRANSFER_OPPS', 'm09', 'Transfer opportunities', 'num', 'SKU pairs: source surplus → destination stock-out', 'Daily', Q => ({ v: Q.transfers.length, sub: 'avoids fresh purchase' }), { ai: 1, dir: 0 });
K('INVENTORY_TURNOVER', 'm09', 'Inventory turnover', 'x', 'Annualised COGS / average inventory', 'Monthly', Q => ({ v: div(Q.c.cg * 365 / Q.days, Q.sv) }), { th: [4, 3], dir: 1 });

/* ---------------- 10 Procurement ---------------- */
K('DEMAND_21', 'm10', '21-day demand forecast', 'cur', 'Σ SKU forecast × cost for next 21 days (festival-adjusted)', 'Daily (model v2.1)', Q => ({ v: sum(Q.st, x => x.dpd * x.fc * 21 * x.it.rate), sub: 'back-test accuracy ' + Q.fc.acc + '%' }), { ai: 1, dir: 0 });
K('REORDER_VALUE', 'm10', 'Suggested reorder', 'cur', 'Σ max(0, demand×21d − on-hand) × cost', 'Daily', Q => ({ v: sum(Q.st, x => x.need * x.it.rate), sub: Q.st.filter(x => x.need > 0).length + ' SKUs' }), { ai: 1, dir: 0 });
K('OPEN_PO_VALUE', 'm10', 'Open PO exposure', 'cur', 'Open quantity × PO price for un-received lines', '5 min', Q => ({ v: +Q.proc.OpenPo || 0, sub: (+Q.proc.OpenPoCount || 0) + ' POs' }), { dir: 0 });
K('OVERDUE_PO', 'm10', 'Overdue POs', 'num', 'POs past due date with open quantity', '5 min', Q => ({ v: +Q.proc.OverduePo || 0, sub: sh(+Q.proc.OverduePoValue || 0) }), { th: [3, 8], dir: -1 });
K('SUPPLIER_OTIF', 'm10', 'Supplier OTIF', 'pct', 'Deliveries on time and in full / deliveries due (3 months)', 'Weekly', Q => ({ v: Q.proc.Otif == null ? null : +Q.proc.Otif, cmp: Q.proc.OtifPrev == null ? null : +Q.proc.OtifPrev, basis: 'pp' }), { th: [0.85, 0.7], dir: 1 });
K('PPV', 'm10', 'Purchase price variance', 'cur', '(Actual landed unit cost − reference cost) × received qty', 'GRN / invoice', Q => ({ v: +Q.proc.Ppv || 0, sub: (+Q.proc.PpvSuppliers || 0) + ' suppliers above reference' }), { th: [0, 150000], dir: -1 });
K('PENDING_GRN', 'm10', 'Pending GRN', 'num', 'Expected receipts not yet posted', '5 min', Q => ({ v: +Q.proc.PendingGrn || 0, sub: (+Q.proc.GrnVariance || 0) + ' with variance' }), { th: [8, 15], dir: -1 });
K('LEAD_TIME', 'm10', 'Avg supplier lead time', 'days', 'Order-to-receipt days, volume-weighted', 'Weekly', Q => ({ v: Q.proc.LeadTime == null ? null : +Q.proc.LeadTime }), { th: [10, 14], dir: -1 });
K('PURCHASE_BUDGET_UTIL', 'm10', 'Purchase budget used', 'pct', '(Open PO × 40% + purchases MTD) / approved monthly budget', 'Daily', Q => ({ v: div((+Q.proc.OpenPo || 0) * 0.4 + (+Q.proc.PurchaseMtd || 0), +Q.proc.PurchaseBudget), sub: 'budget ' + sh(+Q.proc.PurchaseBudget || 0) }), { th: [0.8, 0.95], dir: -1 });

/* ---------------- 11 Warehouse ---------------- */
const task = (Q, t) => Q.wh.tasks.find(x => x.TaskType === t) || { Cnt: 0, Breaching: 0 };
K('WH_TASKS', 'm11', 'Pending warehouse tasks', 'num', 'Open putaway, pick, pack, dispatch and count tasks', 'Near real-time · 60s', Q => ({ v: sum(Q.wh.tasks, t => +t.Cnt), sub: sum(Q.wh.tasks, t => +t.Breaching) + ' breaching SLA', st: sum(Q.wh.tasks, t => +t.Breaching) ? 'warn' : 'ok' }));
K('PUTAWAY_BACKLOG', 'm11', 'Putaway backlog', 'num', 'Received lines awaiting bin putaway', 'Near real-time · 60s', Q => ({ v: +task(Q, 'Putaway').Cnt, sub: task(Q, 'Putaway').Breaching + ' past SLA' }), { th: [30, 60], dir: -1 });
K('PICK_ACCURACY', 'm11', 'Pick accuracy', 'pct', 'Correct lines picked / lines picked', 'Daily', Q => (Q.wh.PickAccuracy == null ? { v: null, na: 'Pick confirmations not captured — map WMS pick scans to enable' } : { v: +Q.wh.PickAccuracy }), { th: [0.995, 0.985], dir: 1 });
K('DISPATCH_TODAY', 'm11', 'Dispatched today', 'num', 'Shipments handed over today', 'Near real-time · 60s', Q => ({ v: +Q.wh.DispatchToday || 0, cmp: +Q.wh.DispatchYday || 0, basis: 'pp' }), { dir: 1 });
K('CAPACITY_UTIL', 'm11', 'Capacity utilisation', 'pct', 'Occupied bin locations / usable bin locations', 'Daily', Q => ({ v: Q.wh.Capacity == null ? null : +Q.wh.Capacity }), { th: [0.85, 0.92], dir: -1 });
K('DELIVERY_EXCEPTIONS', 'm11', 'Delivery exceptions', 'pct', 'Delayed / failed deliveries / shipments (7 d)', '5 min', Q => ({ v: div(+Q.wh.ShipExceptions, +Q.wh.Shipments) }), { th: [0.03, 0.05], dir: -1 });

/* ---------------- 12 Finance ---------------- */
K('AR_TOTAL', 'm12', 'Receivables', 'cur', 'Open trade receivables (book)', 'Near real-time · 60s', Q => ({ v: recv(Q), sub: (+Q.party.IdleDebtors || 0) + ' accounts idle 90d+' }), { dir: -1 });
K('DSO', 'm12', 'DSO', 'days', 'Trade receivables / credit sales per day (B2B share of sales)', 'Daily', Q => { const credit = (Q.c.kb || Q.c.net * 0.07) / Q.days; return { v: div(recv(Q), credit) }; }, { th: [45, 60], dir: -1 });
K('AP_DUE7', 'm12', 'Payables due 7 days', 'cur', 'Supplier liabilities due in next 7 days', 'Near real-time · 60s', Q => ({ v: +Q.party.Due7 || 0, sub: (+Q.party.Due7Suppliers || 0) + ' suppliers' }), { dir: 0 });
K('DPO', 'm12', 'DPO', 'days', 'Trade payables / credit purchases per day', 'Monthly', Q => ({ v: div(payb(Q), Q.c.cg * 1.03 / Q.days) }), { th: [30, 20], dir: 1 });
K('CASH_FORECAST', 'm12', '13-wk cash low point', 'cur', 'Min projected balance: opening cash + forecast receipts − payments', 'Daily', Q => { const f = cashForecast(Q); const m = f.reduce((a, x) => (x.bal < a.bal ? x : a), f[0]); return { v: m.bal, sub: 'week ' + m.w }; }, { th: [1e6, 0], dir: 1, ai: 1 });
K('BANK_RECON', 'm12', 'Unreconciled bank items', 'num', 'Unmatched bank statement lines', 'Daily', Q => ({ v: +Q.fin.BankUnmatched || 0, sub: sh(+Q.fin.BankUnmatchedValue || 0) }), { th: [10, 25], dir: -1 });
K('CLOSE_OPEN', 'm12', 'Close checklist open', 'num', 'Unposted vouchers, suspense, unreconciled, provisions', 'Daily', Q => ({ v: +Q.fin.CloseOpen || 0, st: +Q.fin.CloseOpen ? 'warn' : 'ok' }));
K('CREDIT_OVERDUE', 'm12', 'Customers over credit limit', 'num', 'Customers with balance > approved limit', 'Daily', Q => ({ v: +Q.party.OverLimit || 0, sub: sh(+Q.party.OverLimitValue || 0) + ' above limit' }), { th: [2, 5], dir: -1 });

/* ---------------- 13 Tax ---------------- */
K('GST_PAYABLE', 'm13', 'GST payable (last month)', 'cur', 'Output CGST + SGST booked for the last closed month', 'Daily', Q => ({ v: +Q.fin.GstPayable || 0, sub: 'next: ' + (Q.tax.NextFiling || '—') }), { dir: 0 });
K('ITC_MISMATCH', 'm13', 'ITC mismatch (2B vs books)', 'cur', 'Input credit in books not reflected in GSTR-2B', 'Daily', Q => ({ v: +Q.tax.ItcMismatch || 0, sub: (+Q.tax.ItcSuppliers || 0) + ' suppliers' }), { th: [20000, 75000], dir: -1 });
K('EINV_FAILED', 'm13', 'E-invoice failures', 'num', 'IRN generation failures pending retry', 'Near real-time · 60s', Q => ({ v: +Q.tax.EinvFailed || 0, sub: nf(+Q.tax.EinvGenerated || 0) + ' generated' }), { th: [0, 10], dir: -1 });
K('EWB_EXPIRING', 'm13', 'E-way bills expiring 24h', 'num', 'Active e-way bills expiring within 24 hours', 'Near real-time · 60s', Q => ({ v: +Q.tax.EwbExpiring || 0, sub: (+Q.tax.EwbActive || 0) + ' active' }), { th: [0, 8], dir: -1 });
K('FILINGS_DUE', 'm13', 'Filings due ≤ 15 days', 'num', 'Statutory returns / payments due in 15 days', 'Daily', Q => ({ v: +Q.tax.FilingsDue || 0, sub: 'next: ' + (Q.tax.NextFiling || '—'), st: 'info' }));
K('COMPLIANCE_SCORE', 'm13', 'Compliance score', 'score', '40% on-time filings + 30% ITC match + 30% e-invoice success', 'Daily', Q => { const ot = Q.tax.OnTimeFilings == null ? 1 : +Q.tax.OnTimeFilings; const itc = Math.max(0, 1 - (+Q.tax.ItcMismatch || 0) / 200000); const ei = div(+Q.tax.EinvGenerated, (+Q.tax.EinvGenerated || 0) + (+Q.tax.EinvFailed || 0)) ?? 1; return { v: Math.round((ot * 0.4 + itc * 0.3 + ei * 0.3) * 100) }; }, { th: [90, 80], dir: 1 });

/* ---------------- 14 Workforce ---------------- */
K('HEADCOUNT', 'm14', 'Headcount', 'num', 'Active employees in scope', 'Daily', Q => ({ v: Q.emp.length, sub: Q.emp.filter(e => e.type !== 'Permanent').length + ' contract/probation' }), { dir: 0 });
K('ATTENDANCE_COMPLIANCE', 'm14', 'Attendance compliance', 'pct', 'Present (incl. late) / rostered shifts, 30 days', 'Daily', Q => { const a = attend(Q); return { v: div(a.p, a.r) }; }, { th: [0.95, 0.9], dir: 1 });
K('ABSENTEEISM', 'm14', 'Absenteeism', 'pct', 'Unplanned absences / rostered shifts, 30 days', 'Daily', Q => { const a = attend(Q); return { v: div(a.a, a.r) }; }, { th: [0.04, 0.07], dir: -1 });
K('OVERTIME_COST', 'm14', 'Overtime cost (last month)', 'cur', 'Approved OT hours × OT rate', 'Payroll', Q => ({ v: sum(Q.emp, e => e.ot), cmp: sum(Q.emp, e => e.otPrev), basis: 'lm' }), { dir: -1 });
K('LABOUR_COST_PCT', 'm14', 'Labour cost % of sales', 'pct', 'Payroll cost (gross + employer PF/ESI 13%) / net sales', 'Payroll', Q => ({ v: div(sum(Q.emp, e => e.gross * 1.13) * (Q.days / 30), Q.c.net) }), { th: [0.08, 0.1], dir: -1 });
K('SALES_PER_LABOUR_HOUR', 'm14', 'Sales per labour hour', 'cur0', 'Net sales / worked labour hours (9 h per present day)', 'Daily', Q => ({ v: div(Q.c.net, Math.max(1, Q.lh)) }), { dir: 1 });
K('ATTRITION', 'm14', 'Attrition (annualised)', 'pct', 'Separations / headcount, annualised from 90 days', 'Monthly', Q => ({ v: div(Q.exits * 4, Math.max(1, Q.emp.length)), sub: Q.exits + ' exits in 90 days · ' + Q.emp.filter(e => e.risk > 0.45).length + ' at risk' }), { th: [0.25, 0.4], dir: -1 });
K('PAYROLL_READINESS', 'm14', 'Payroll readiness', 'pct', 'Pay-run checks passed / total checks (latest run)', 'Event', Q => ({ v: Q.payAi.PayrollReady == null ? null : +Q.payAi.PayrollReady, sub: Q.payAi.PayrollStatus || '' }), { th: [1, 0.9], dir: 1 });

/* ---------------- 15 Service ---------------- */
const openCases = Q => Q.cases.filter(c => c.Status !== 'Resolved');
K('OPEN_CASES', 'm15', 'Open cases', 'num', 'Service cases not resolved', 'Near real-time · 60s', Q => ({ v: openCases(Q).length, sub: Q.cases.filter(c => c.Breached).length + ' breached' }), { dir: -1 });
K('SLA_BREACH_RATE', 'm15', 'SLA breach rate', 'pct', 'Open cases breaching SLA / open cases', 'Near real-time · 60s', Q => ({ v: div(Q.cases.filter(c => c.Breached).length, Math.max(1, openCases(Q).length)) }), { th: [0.1, 0.2], dir: -1 });
K('RETURN_RATE', 'm15', 'Return rate (value)', 'pct2', 'Returned value / sold value', 'Daily', Q => ({ v: div(Q.c.r, Q.c.s), cmp: div(Q.l.r, Q.l.s), basis: 'ly' }), { th: [0.025, 0.035], dir: -1 });
K('REFUND_QUEUE', 'm15', 'Refund approval queue', 'cur', 'Refunds awaiting approval / processing', 'Near real-time · 60s', Q => { const L = openCases(Q).filter(c => c.CaseType === 'Refund'); return { v: sum(L, c => +c.Value), sub: L.length + ' refunds' }; }, { dir: -1 });
K('FCR', 'm15', 'First-contact resolution', 'pct', 'Cases resolved at first contact / cases (30 d)', 'Daily', Q => ({ v: div(Q.cases.filter(c => c.FirstContactResolved).length, Q.cases.length) }), { th: [0.75, 0.6], dir: 1 });
K('CSAT', 'm15', 'Customer satisfaction', 'csat', 'Avg post-resolution rating (1–5)', 'Daily', Q => { const L = Q.cases.filter(c => c.Csat); return { v: L.length ? avg(L, c => +c.Csat) : null }; }, { th: [4.2, 3.8], dir: 1 });

/* ---------------- 16 AI ---------------- */
K('AI_INSIGHTS', 'm16', 'Active AI insights', 'num', 'Unexpired insights in your scope', 'Daily', Q => ({ v: (Q.insights || []).length, sub: (Q.insights || []).filter(x => x.sev === 'risk').length + ' risks', st: 'info' }), { ai: 1 });
K('FORECAST_ACCURACY', 'm16', 'Forecast accuracy', 'pct', '1 − MAPE on 8-week rolling back-test (daily)', 'Weekly', Q => ({ v: Q.fc.acc / 100, sub: 'model ' + Q.fc.model }), { th: [0.9, 0.8], dir: 1, ai: 1 });
K('ANOMALIES_OPEN', 'm16', 'Open anomalies', 'num', 'Statistical sales/returns anomalies (|z|≥3.2, 45 d) + open risk events', 'Near real-time · 60s', Q => ({ v: Q.anomalies.length + Q.risk.filter(r => r.Severity !== 'info').length }), { th: [3, 8], dir: -1, ai: 1 });
K('REC_IMPACT', 'm16', 'Pending recommendation value', 'cur', 'Σ expected impact of open AI recommendations', 'Daily', Q => ({ v: sum((Q.insights || []).filter(x => x.impV), x => x.impV) }), { ai: 1, dir: 0 });
K('AI_ACCEPT', 'm16', 'Recommendation acceptance', 'pct', 'Insights rated useful / insights rated, 30 days', 'Daily', Q => ({ v: +Q.payAi.AiFeedbackN ? +Q.payAi.AiAccept : null, sub: (+Q.payAi.AiFeedbackN || 0) + ' ratings' }), { th: [0.6, 0.4], dir: 1, ai: 1 });

/* ---------------- 17 Risk & ESG ---------------- */
K('FRAUD_ALERTS', 'm17', 'Fraud / exception alerts', 'num', 'Void, refund, discount, price-change anomalies open', 'Near real-time · 60s', Q => { const L = Q.risk.filter(r => /Void|Discount|price|Refund/i.test(r.EventType)); return { v: L.length, sub: sh(sum(Q.risk, r => +r.Exposure)) + ' exposure' }; }, { th: [1, 4], dir: -1 });
K('ACCESS_ANOMALIES', 'm17', 'Access anomalies', 'num', 'After-hours, failed-login bursts, privilege grants', 'Near real-time · 60s', Q => ({ v: Q.risk.filter(r => /login|Privilege|After-hours/i.test(r.EventType)).length }), { th: [1, 3], dir: -1 });
K('ENERGY_INTENSITY', 'm17', 'Energy intensity', 'dec', 'kWh per sq.ft for last month (metered branches)', 'Monthly', Q => ({ v: div(+Q.energy.Kwh, +Q.energy.SqFt), sub: 'kWh / sq.ft' }), { th: [3.2, 3.8], dir: -1 });
K('OPEN_INCIDENTS', 'm17', 'Open incidents', 'num', 'Operational / security incidents not closed', 'Near real-time · 60s', Q => ({ v: Q.incidents }), { th: [0, 3], dir: -1 });
K('AUDIT_EXCEPTIONS', 'm17', 'Audit exceptions', 'num', 'Weekend journals/contras (maker-checker review)', 'Daily', Q => ({ v: +Q.fin.WeekendJournals || 0 }), { th: [3, 10], dir: -1 });

/* ---------------- L3 operator (own shift only — server filters by CashierLogin) ---------------- */
const my = Q => Q.my;
const noShift = { v: null, na: 'No shift opened today for your login' };
K('MY_SHIFT_SALES', 'shift', 'My shift sales', 'cur0', 'Completed net sales for my authenticated shift & counter', 'Near real-time · 30s', Q => (my(Q) ? { v: +my(Q).Sales, sub: nf(+my(Q).Bills) + ' bills' } : noShift), { dir: 1 });
K('MY_TARGET', 'shift', 'My target achievement', 'pct', 'Shift net sales / assigned counter target', 'Near real-time · 30s', Q => (my(Q) ? { v: div(+my(Q).Sales, +my(Q).Target), sub: 'target ₹' + nf(+my(Q).Target) } : noShift), { th: [0.97, 0.85], dir: 1, rel: 1 });
K('MY_ABV', 'shift', 'My avg bill value', 'cur0', 'My net sales / my completed bills', 'Near real-time · 30s', Q => (my(Q) ? { v: div(+my(Q).Sales, +my(Q).Bills), cmp: +my(Q).BranchAbv, basis: 'bm' } : noShift), { dir: 1 });
K('MY_UPT', 'shift', 'Units per bill', 'dec', 'My units sold / my bills', 'Near real-time · 30s', Q => (my(Q) ? { v: div(+my(Q).Units, +my(Q).Bills), cmp: +my(Q).BranchUpt, basis: 'bm' } : noShift), { dir: 1 });
K('MY_ATTACH', 'shift', 'Add-on attach rate', 'pct', 'Bills with an add-on / bills', 'Near real-time · 30s', Q => (my(Q) ? { v: div(+my(Q).AddOnBills, +my(Q).Bills), cmp: +my(Q).BranchAttach, basis: 'bm' } : noShift), { dir: 1, ai: 1 });
K('MY_CASH_VAR', 'shift', 'Cash variance (live)', 'cur0', 'Declared drawer cash − expected cash', 'Near real-time · 30s', Q => (my(Q) ? (my(Q).DeclaredCash == null ? { v: null, na: 'Not declared yet' } : { v: +my(Q).DeclaredCash - +my(Q).ExpectedCash }) : noShift), { th: [200, 500], dir: -1, abs: 1 });
K('MY_TASKS', 'shift', 'My pending tasks', 'num', 'Open approvals routed to my role', 'Near real-time · 30s', Q => ({ v: Q.approvals.length, st: Q.approvals.length ? 'warn' : 'ok' }));
K('SHIFT_CLOSE', 'shift', 'Shift close readiness', 'pct', 'Close checklist: cash declared, voids reviewed, returns closed', 'Near real-time · 30s', Q => { if (!my(Q)) return noShift; const c = [my(Q).DeclaredCash != null, +my(Q).Voids <= 3, !Q.approvals.length]; return { v: c.filter(Boolean).length / c.length, sub: my(Q).DeclaredCash == null ? 'cash declaration pending' : 'cash declared' }; }, { th: [1, 0.8], dir: 1 });

/* ---------------- evaluation ---------------- */
function status(d, r) {
  if (r.v == null || (typeof r.v === 'number' && !isFinite(r.v))) return 'na';
  if (r.st) return r.st;
  if (r.tgt) { const a = r.v / r.tgt; return a >= 0.97 ? 'ok' : a >= 0.88 ? 'warn' : 'crit'; }
  if (d.th) { const [o, w] = d.th; const dir = d.dir || 1; const v = d.abs ? Math.abs(r.v) : r.v; return dir > 0 ? (v >= o ? 'ok' : v >= w ? 'warn' : 'crit') : (v <= o ? 'ok' : v <= w ? 'warn' : 'crit'); }
  if (r.cmp != null && d.dir) return (r.v - r.cmp) * d.dir >= 0 ? 'ok' : 'warn';
  return 'info';
}
function evaluate(key, Q, override) {
  const base = KPI[key]; if (!base) return null; const d = override ? { ...base, ...override } : base;
  let r; try { r = d.calc(Q) || {}; } catch (e) { r = { v: null, na: 'Calculation error: ' + e.message }; }
  if (typeof r.v === 'number' && !isFinite(r.v)) r.v = null;
  if (typeof r.cmp === 'number' && !isFinite(r.cmp)) r.cmp = null;
  r.status = status(d, r);
  return { key, mod: d.mod, name: d.n, unit: d.u, formula: d.f, refresh: d.r, ai: !!d.ai, dir: d.dir ?? 0, rel: !!d.rel, th: d.th || null, ver: d.ver, ...r };
}
const list = () => ORDER.map(k => { const { calc, ...d } = KPI[k]; return d; });

module.exports = { KPI, ORDER, evaluate, list, status, cashForecast, stockouts, deadVal, excessVal, sh, pct, nf };
