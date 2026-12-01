'use strict';
/**
 * Module catalogue (mirror of plat.Module + dash.DashboardWidgetMaster).
 * Each module page has three views — the React app renders whatever is listed:
 *   cards     : KPI strip + widget blocks          (Cards view)
 *   grids     : dataset keys shown as data grids   (Grid view)
 *   analytics : chart blocks                       (Analytics view)
 * Block = { type, title, dataset, kind, x, y, span, ... } (see client/src/blocks/BlockRenderer.jsx)
 */
const chart = (title, dataset, kind, x, y, span = 6, o = {}) => ({ type: 'chart', title, dataset, kind, x, y, span, ...o });
const table = (title, dataset, span = 12, o = {}) => ({ type: 'table', title, dataset, span, ...o });
const insights = (span = 6, module) => ({ type: 'insights', title: 'AI risks & opportunities', span, module });

const MODULES = [
  { key: 'm00', name: 'Tenant Portfolio', group: 'Platform', icon: '🏢', desc: 'Subscription revenue, renewals, adoption, seat use, support SLA and cloud/AI unit economics across tenants.',
    kpis: ['ARR', 'MRR', 'NRR', 'TENANT_HEALTH', 'RENEWALS_90', 'MODULE_ADOPTION', 'SEAT_UTIL', 'SUPPORT_SLA', 'AI_UNIT_COST'],
    cards: [chart('Tenant GMV — 12 months', 'plat.gmv', 'stacked', 'm', '*', 8), table('Renewals 30 / 60 / 90', 'plat.renewals', 4, { compact: ['Name', 'DaysLeft', 'AmcStatus'] }),
      chart('Seat utilisation', 'plat.tenants', 'hbar', 'Name', ['used', 'lic'], 6), chart('Cloud & AI cost per tenant / month', 'plat.cost', 'stacked', 'Tenant', ['InfraCost', 'AiCost'], 6), insights(12, 'm00')],
    grids: ['plat.tenants', 'plat.support', 'plat.cost', 'plat.adoption'],
    analytics: [chart('Growth vs health', 'plat.tenants', 'scatter', 'g', ['health'], 7, { label: 'Name' }), table('Module adoption heatmap', 'plat.adoption', 5, { heat: true })] },

  { key: 'm01', name: 'Executive Cockpit', group: 'Executive', icon: '📊', desc: 'Revenue, gross profit, EBITDA, cash, target, forecast, business risks and decisions.',
    kpis: ['NET_SALES', 'TARGET_ACHIEVEMENT', 'GROSS_PROFIT', 'GROSS_MARGIN_PCT', 'EBITDA', 'CASH_POSITION', 'WORKING_CAPITAL', 'FORECAST_30', 'SSSG', 'APPROVALS_PENDING'],
    cards: [chart('Sales vs target vs last year · 30-day AI forecast', 'sales.forecast', 'forecast', 'd', ['actual', 'forecast', 'ly', 'target'], 8, { band: ['lo', 'hi'] }),
      chart('Branch contribution', 'branch.stats', 'hbar', 'name', ['contrib'], 4), insights(7), { type: 'approvals', title: 'Decisions awaiting approval', span: 5 }],
    grids: ['pl.summary', 'branch.stats', 'sales.daily', 'cash.forecast'],
    analytics: [chart('P&L — current vs last year', 'pl.summary', 'bar', 'k', ['v', 'ly'], 7), chart('13-week cash forecast', 'cash.forecast', 'line', 'w', ['bal', 'inflow', 'out'], 5),
      chart('Growth vs achievement by branch', 'branch.stats', 'scatter', 'g', ['ach'], 6, { label: 'name' }), chart('Channel mix', 'channel.mix', 'pie', 'n', ['v'], 6)] },

  { key: 'm02', name: 'Company & Branch Intelligence', group: 'Executive', icon: '🏬', desc: 'Branch ranking, same-store growth, sales density, contribution, stock-outs, returns and shrinkage.',
    kpis: ['NET_SALES', 'SSSG', 'BRANCHES_ON_TARGET', 'SALES_PER_SQFT', 'BRANCH_CONTRIB', 'CONVERSION_RATE', 'RETURN_RATE', 'SHRINKAGE_PCT'],
    cards: [table('Branch league table', 'branch.stats', 12), chart('Daily sales by branch', 'branch.daily', 'line', 'd', '*', 8), insights(4, 'm02')],
    grids: ['branch.stats', 'branch.pl', 'stock.bybranch'],
    analytics: [chart('Sales per sq.ft', 'branch.stats', 'hbar', 'name', ['psf'], 6), chart('Achievement vs target', 'branch.stats', 'hbar', 'name', ['ach'], 6),
      chart('Growth vs margin', 'branch.stats', 'scatter', 'g', ['gm'], 12, { label: 'name' })] },

  { key: 'm03', name: 'Sales & Unified Commerce', group: 'Commerce', icon: '🛒', desc: 'POS, web, marketplace and B2B — orders, discounts, returns and fulfilment.',
    kpis: ['NET_SALES', 'ONLINE_SHARE', 'ORDERS', 'AOV', 'FULFILMENT_SLA', 'CANCEL_RATE', 'DISCOUNT_RATE', 'RETURN_RATE'],
    cards: [chart('Daily net sales vs LY', 'sales.daily', 'bar', 'd', ['net', 'ly'], 8, { reverse: true }), chart('Channel mix', 'channel.mix', 'pie', 'n', ['v'], 4),
      chart('Order status (30 days)', 'sales.orderfunnel', 'hbar', 'Status', ['Orders'], 6), chart('Payment mix', 'sales.payment', 'pie', 'PaymentMode', ['Net'], 6)],
    grids: ['sales.daily', 'sales.register', 'sales.orders', 'channel.mix', 'sales.channelrecon'],
    analytics: [chart('Sales by attribute', 'sales.attribute', 'hbar', 'Division', ['Amount'], 6, { top: 12 }), chart('MRP-band sales', 'sales.mrp', 'bar', 'Band', ['Amount'], 6),
      chart('Sales by hour', 'sales.hourly', 'bar', 'Hr', ['Net'], 12)] },

  { key: 'm04', name: 'Store Operations', group: 'Commerce', icon: '🏪', desc: 'Footfall, conversion, checkout, counters, voids/refunds, cash variance and checklists.',
    kpis: ['FOOTFALL', 'CONVERSION_RATE', 'AVG_TRANSACTION_VALUE', 'UNITS_PER_TRANSACTION', 'CHECKOUT_TIME', 'VOID_RATE', 'CASH_VARIANCE', 'CHECKLIST'],
    cards: [chart('Footfall & conversion', 'sales.daily', 'combo', 'd', ['f', 'conv'], 8, { reverse: true }), table('Exceptions (voids, refunds)', 'ops.exceptions', 4, { compact: ['Branch', 'ExceptionType', 'Amount'] }),
      table('Cashier performance', 'cashier.perf', 12)],
    grids: ['cashier.perf', 'ops.shifts', 'ops.exceptions', 'ops.checklist'],
    analytics: [chart('Bills by hour', 'sales.hourly', 'bar', 'Hr', ['Bills'], 6), chart('Checkout time by counter', 'cashier.perf', 'hbar', 'ctr', ['chk'], 6)] },

  { key: 'm05', name: 'Product & Merchandising', group: 'Commerce', icon: '👗', desc: 'SKU velocity, category mix, ABC, sell-through, size availability, markdown and new launches.',
    kpis: ['SELL_THROUGH', 'GMROI', 'MARKDOWN_PCT', 'A_CLASS', 'SIZE_AVAIL', 'NEW_LAUNCH_ST', 'DEAD_STOCK_VALUE', 'INVENTORY_TURNOVER'],
    cards: [table('Category performance', 'division.perf', 8), chart('ABC classes', 'stock.abc', 'pie', 'cls', ['share'], 4), table('Top items', 'stock.items', 12, { pageSize: 10 })],
    grids: ['stock.items', 'division.perf', 'stock.size', 'stock.abc'],
    analytics: [chart('Sell-through by division', 'division.perf', 'hbar', 'div', ['st'], 6), chart('Core size availability', 'stock.size', 'bar', 'SizeCode', ['AvailablePct'], 6, { groupBy: 'Division' }),
      table('Price-band × division coverage', 'stock.priceband', 12, { heat: true })] },

  { key: 'm06', name: 'Pricing & Promotions', group: 'Commerce', icon: '🏷️', desc: 'Price realisation, discount leakage, promotion uplift and incremental ROI.',
    kpis: ['PRICE_REALIZATION', 'DISCOUNT_RATE', 'DISCOUNT_LEAKAGE', 'MARKDOWN_PCT', 'PROMO_UPLIFT', 'PROMO_ROI', 'REDEMPTIONS'],
    cards: [table('Promotions', 'promo.list', 12), chart('Discount rate by branch', 'pricing.discounts', 'hbar', 'Branch', ['Rate'], 6), insights(6, 'm06')],
    grids: ['promo.list', 'pricing.discounts', 'pricing.margin'],
    analytics: [chart('Promotion uplift vs ROI', 'promo.list', 'scatter', 'Uplift', ['Roi'], 12, { label: 'Name' })] },

  { key: 'm07', name: 'Customer & Loyalty', group: 'Commerce', icon: '💳', desc: 'Active, new and repeat customers, cohorts, CLV, RFM, churn, loyalty liability and consent.',
    kpis: ['ACTIVE_CUSTOMERS', 'NEW_CUSTOMERS', 'REPEAT_PURCHASE_RATE', 'CUSTOMER_CLV', 'CHURN_RISK_COUNT', 'LOYALTY_LIABILITY', 'CONTACTABLE'],
    cards: [chart('RFM segments', 'cust.segments', 'hbar', 'Segment', ['Members'], 6), chart('Loyalty points (12 months)', 'loyalty.summary', 'bar', 'EntryType', ['Points'], 6), table('Churn worklist', 'cust.churn', 12, { pageSize: 10 })],
    grids: ['cust.segments', 'cust.list', 'cust.churn', 'loyalty.ledger'],
    analytics: [table('Cohort retention', 'cust.cohort', 12, { pivot: { row: 'CohortMonth', col: 'MonthNo', val: 'RetainedPct' }, heat: true })] },

  { key: 'm08', name: 'Marketing & Retail Media', group: 'Commerce', icon: '📣', desc: 'Campaigns, ROAS, CAC, consent, messaging and retail media.',
    kpis: ['CAMPAIGN_SPEND', 'CAMPAIGN_ROAS', 'CAC', 'ATTRIBUTED_REV', 'RETAIL_MEDIA_REV', 'CONTACTABLE'],
    cards: [table('Campaigns', 'mkt.campaigns', 12), chart('ROAS by campaign', 'mkt.campaigns', 'hbar', 'Name', ['Roas'], 6), chart('Attribution', 'mkt.attribution', 'bar', 'Channel', ['LastTouch', 'Linear'], 6)],
    grids: ['mkt.campaigns', 'mkt.attribution', 'mkt.retailmedia', 'msg.smslog'],
    analytics: [chart('Spend vs revenue', 'mkt.campaigns', 'scatter', 'Spend', ['Revenue'], 12, { label: 'Name' })] },

  { key: 'm09', name: 'Inventory Intelligence', group: 'Supply Chain', icon: '📦', desc: 'Stock value, ATP, cover, ageing, stock-outs, accuracy, shrinkage and transfers.',
    kpis: ['INVENTORY_VALUE', 'ATP_UNITS', 'STOCK_COVER_DAYS', 'DEAD_STOCK_VALUE', 'STOCKOUT_SKUS', 'EXCESS_VALUE', 'STOCK_ACCURACY', 'SHRINKAGE_PCT', 'TRANSFER_OPPS', 'INVENTORY_TURNOVER'],
    cards: [chart('Stock ageing by division', 'stock.ageing', 'stacked', 'div', ['a0', 'a1', 'a2', 'a3', 'a4'], 7), table('Stock-out SKUs', 'stock.stockouts', 5, { compact: ['name', 'q', 'doc'] }),
      table('AI transfer candidates', 'stock.transfers', 12, { pageSize: 8 })],
    grids: ['stock.bybranch', 'stock.closing', 'stock.ageing', 'stock.dead', 'stock.counts'],
    analytics: [chart('Stock by location', 'stock.bybranch', 'bar', 'Branch', ['CostValue'], 6), chart('Days of cover by division', 'division.perf', 'hbar', 'div', ['doc'], 6)] },

  { key: 'm10', name: 'Procurement & Suppliers', group: 'Supply Chain', icon: '🚚', desc: 'Demand plan, reorder, POs, OTIF, lead time, price variance, GRN and purchase budget.',
    kpis: ['DEMAND_21', 'REORDER_VALUE', 'OPEN_PO_VALUE', 'OVERDUE_PO', 'SUPPLIER_OTIF', 'PPV', 'PENDING_GRN', 'LEAD_TIME', 'PURCHASE_BUDGET_UTIL'],
    cards: [table('Purchase orders', 'proc.po', 7, { compact: ['PoNo', 'SupplierName', 'OpenValue', 'Status'] }), chart('Supplier OTIF trend', 'proc.otif', 'line', 'MonthStart', ['Otif'], 5),
      table('AI reorder suggestion', 'stock.reorder', 12, { pageSize: 8, action: { key: 'ai.reorder.execute', label: 'Submit reorder for approval' } })],
    grids: ['proc.po', 'proc.suppliers', 'proc.grn', 'proc.pr', 'stock.reorder'],
    analytics: [chart('Purchase trend (90 days)', 'purchase.daily', 'line', 'BizDate', ['Amount'], 12), chart('Supplier score', 'proc.suppliers', 'hbar', 'Name', ['Score'], 12, { top: 15 })] },

  { key: 'm11', name: 'Warehouse & Logistics', group: 'Supply Chain', icon: '🏭', desc: 'Putaway, pick-pack-dispatch, fulfilment SLA, carriers and capacity.',
    kpis: ['WH_TASKS', 'PUTAWAY_BACKLOG', 'PICK_ACCURACY', 'DISPATCH_TODAY', 'CAPACITY_UTIL', 'DELIVERY_EXCEPTIONS', 'FULFILMENT_SLA'],
    cards: [chart('Open tasks by type', 'wh.tasksummary', 'stacked', 'TaskType', ['Open', 'Breaching'], 6), chart('Capacity by zone', 'wh.zones', 'hbar', 'ZoneName', ['Util'], 6), table('Delivery exception queue', 'wh.exceptions', 12)],
    grids: ['wh.tasks', 'wh.shipments', 'wh.carriers', 'wh.zones'],
    analytics: [chart('Carrier exception rate', 'wh.carriers', 'bar', 'Carrier', ['ExRate'], 12)] },

  { key: 'm12', name: 'Financial Intelligence', group: 'Finance', icon: '💰', desc: 'P&L, cash flow, receivables, payables, bank reconciliation, margin bridge and close.',
    kpis: ['AR_TOTAL', 'DSO', 'AP_DUE7', 'DPO', 'CASH_FORECAST', 'BANK_RECON', 'CLOSE_OPEN', 'CREDIT_OVERDUE', 'GROSS_MARGIN_PCT', 'EBITDA'],
    cards: [chart('13-week cash forecast', 'cash.forecast', 'line', 'w', ['bal'], 8), table('Close checklist', 'fin.close', 4), table('Receivable ageing', 'cust.ageing', 12, { pageSize: 10 })],
    grids: ['fin.tb', 'pl.summary', 'fin.bank', 'cust.ageing', 'proc.supplieracc'],
    analytics: [chart('Expenses by ledger', 'fin.expenses', 'pie', 'Name', ['Amount'], 6), chart('P&L lines (% of sales)', 'pl.summary', 'hbar', 'k', ['p'], 6)] },

  { key: 'm13', name: 'Tax & Compliance', group: 'Finance', icon: '🧾', desc: 'GST returns, e-invoice, e-way bill, ITC reconciliation and filing calendar.',
    kpis: ['GST_PAYABLE', 'ITC_MISMATCH', 'EINV_FAILED', 'EWB_EXPIRING', 'FILINGS_DUE', 'COMPLIANCE_SCORE'],
    cards: [table('Compliance calendar', 'tax.calendar', 6), table('ITC mismatch', 'tax.itc', 6, { compact: ['Supplier', 'Diff'] }), table('E-invoice failures', 'tax.einv', 12, { pageSize: 8 })],
    grids: ['tax.gst', 'tax.returns', 'tax.einv', 'tax.ewb', 'tax.itc'],
    analytics: [chart('Output tax by rate', 'tax.gst', 'bar', 'GstRate', ['Total'], 12)] },

  { key: 'm14', name: 'Workforce & Payroll', group: 'People', icon: '👥', desc: 'Headcount, attendance, overtime, labour cost, productivity, attrition and payroll readiness.',
    kpis: ['HEADCOUNT', 'ATTENDANCE_COMPLIANCE', 'ABSENTEEISM', 'OVERTIME_COST', 'LABOUR_COST_PCT', 'SALES_PER_LABOUR_HOUR', 'ATTRITION', 'PAYROLL_READINESS'],
    cards: [table('Attendance compliance (30 days)', 'hr.attendance', 7, { compact: ['Name', 'Branch', 'Compliance'] }), table('HR exceptions', 'hr.exceptions', 5), table('Roster vs expected traffic', 'hr.roster', 12, { pageSize: 8 })],
    grids: ['emp.list', 'hr.attendance', 'hr.payroll', 'hr.productivity'],
    analytics: [chart('Payroll cost trend', 'hr.payrolltrend', 'stacked', 'PayMonth', ['Salary', 'Overtime', 'Incentive'], 7), chart('Sales per staff', 'hr.productivity', 'hbar', 'Name', ['Sales'], 5, { top: 12 })] },

  { key: 'm15', name: 'Customer Service & Returns', group: 'People', icon: '🎧', desc: 'Cases, SLA, returns and refunds by reason, first-contact resolution and CSAT.',
    kpis: ['OPEN_CASES', 'SLA_BREACH_RATE', 'RETURN_RATE', 'REFUND_QUEUE', 'FCR', 'CSAT'],
    cards: [chart('SLA by case type', 'svc.sla', 'stacked', 'CaseType', ['Open', 'Breached'], 6), chart('Returns by reason', 'svc.returns', 'hbar', 'Reason', ['Cases'], 6), table('Refund queue', 'svc.refunds', 12)],
    grids: ['svc.cases', 'svc.sla', 'svc.returns'],
    analytics: [chart('Return value by reason', 'svc.returns', 'pie', 'Reason', ['Value'], 12)] },

  { key: 'm16', name: 'CLIQ AI & Decision Centre', group: 'Intelligence', icon: '🤖', desc: 'Forecasts, anomalies, evidence-based recommendations, agents and approvals.',
    kpis: ['AI_INSIGHTS', 'FORECAST_ACCURACY', 'ANOMALIES_OPEN', 'REC_IMPACT', 'AI_ACCEPT', 'FORECAST_30'],
    cards: [chart('30-day forecast with 90% band', 'sales.forecast', 'forecast', 'd', ['actual', 'forecast', 'ly'], 8, { band: ['lo', 'hi'] }), insights(4), { type: 'approvals', title: 'Recommendations awaiting approval', span: 6 },
      table('Agent activity', 'ai.agents', 6, { compact: ['AgentName', 'Status', 'OutputText'] })],
    grids: ['ai.insights', 'ai.anomalies', 'ai.forecast', 'ai.agents'],
    analytics: [chart('Model factors', 'ai.factors', 'bar', 'k', ['v'], 12)] },

  { key: 'm17', name: 'Risk, Security & Sustainability', group: 'Intelligence', icon: '🛡️', desc: 'Fraud/exception alerts, access anomalies, incidents, audit and ESG.',
    kpis: ['FRAUD_ALERTS', 'ACCESS_ANOMALIES', 'OPEN_INCIDENTS', 'AUDIT_EXCEPTIONS', 'ENERGY_INTENSITY', 'ANOMALIES_OPEN'],
    cards: [table('Risk & anomaly alerts', 'risk.events', 7), table('Incidents', 'risk.incidents', 5, { compact: ['IncidentNo', 'Title', 'Status'] }), chart('Energy intensity by branch', 'risk.esg', 'hbar', 'Branch', ['KwhPerSqft'], 12)],
    grids: ['risk.events', 'risk.audit', 'risk.register', 'risk.esg'],
    analytics: [chart('Energy trend', 'risk.energytrend', 'line', 'MonthStart', ['Kwh'], 12)] }
];

const byKey = Object.fromEntries(MODULES.map(m => [m.key, m]));
module.exports = { MODULES, byKey };
