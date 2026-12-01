'use strict';
/**
 * Screen catalogue — the blueprint's drill-down screens (§7), every classic
 * MyAccounts screen with all its tabs, the workspace screens and the admin /
 * governance screens (§8–§17). The React ScreenPage renders `blocks` generically.
 *
 * Block types: kpis · table · chart · tabs · filters · insights · approvals · exceptions ·
 *              form (governed action) · sms · mail · segment · whatif · kpiAdmin · alertAdmin ·
 *              apiDoc · selfTest · markdown · detail (master → detail table)
 */
const S = []; const add = (id, mod, title, desc, blocks, o = {}) => S.push({ id, mod, title, desc, blocks, ...o });
const T = (title, dataset, o = {}) => ({ type: 'table', title, dataset, span: 12, ...o });
const Cc = (title, dataset, kind, x, y, span = 6, o = {}) => ({ type: 'chart', title, dataset, kind, x, y, span, ...o });
const tabs = (...t) => ({ type: 'tabs', tabs: t.map(([key, label, blocks]) => ({ key, label, blocks })) });
const filt = (...fields) => ({ type: 'filters', fields });
const sel = (name, label, options) => ({ name, label, options });
const md = text => ({ type: 'markdown', text, span: 12 });
const form = (title, action, fields, o = {}) => ({ type: 'form', title, action, fields, span: 12, ...o });
const DIVS = ['WOMENS', 'TEXTILES', 'KIDS', 'ACCESSORIES', 'PERFUMES'];
const CL = 'Classic MyAccounts screen';

/* ---------------- workspace (every user) ---------------- */
add('ws:approvals', 'ws', 'Approval inbox', 'All approval requests within your authority — preview, validate, approve or reject; every decision is audited.',
  [filt(sel('status', 'Show', ['Open', 'Decided', 'All'])), { type: 'approvals', title: 'Approvals', span: 12, full: true }]);
add('ws:notif', 'ws', 'Notification centre', 'Exceptions, alerts and approvals for your scope.',
  [{ type: 'exceptions', title: 'Exceptions', span: 7 }, { type: 'approvals', title: 'Approvals', span: 5 }, { type: 'insights', title: 'AI signals', span: 12 }]);
add('ws:settings', 'ws', 'Dashboard settings', 'Choose cards, reset role defaults, theme and default period (DashboardUserLayout).', [{ type: 'layoutSettings', span: 12 }]);

/* ---------------- m00 ---------------- */
add('m00:tenants', 'm00', 'Tenants', 'Tenant register with plan, seats, GMV, health and AMC.', [T('Tenants', 'plat.tenants')]);
add('m00:renew', 'm00', 'Renewals & subscriptions', 'Renewals due in 30/60/90 days with owner and next action.',
  [T('Renewals', 'plat.renewals'), form('Propose plan / seat upgrade', 'platform.plan.upgrade', [{ name: 'tenantCode', label: 'Tenant code', required: true }, { name: 'planCode', label: 'New plan', options: ['Growth', 'Enterprise', 'Enterprise+AI'] }, { name: 'seats', label: 'Seat limit', type: 'number' }, { name: 'amount', label: 'Incremental ARR (₹)', type: 'number' }])]);
add('m00:support', 'm00', 'Support SLA', 'Tickets by tenant: open, breached, first response and resolution.', [T('SLA by tenant', 'plat.support'), T('Open tickets', 'plat.tickets')]);
add('m00:cost', 'm00', 'Cloud & AI unit economics', 'Infrastructure and model cost per tenant, per active user.', [Cc('Cost per tenant', 'plat.cost', 'stacked', 'Tenant', ['InfraCost', 'AiCost'], 12), T('Unit economics', 'plat.cost')]);
add('m00:adopt', 'm00', 'Module adoption', 'Enabled vs actively used modules by tenant.', [T('Adoption heatmap', 'plat.adoption', { heat: true })]);

/* ---------------- m01 ---------------- */
add('m01:dash', 'm01', 'Dash board (classic KPIs & P&L %)', CL, [{ type: 'kpis', keys: ['NET_SALES', 'GROSS_PROFIT', 'GROSS_MARGIN_PCT', 'EBITDA', 'INVENTORY_VALUE', 'AR_TOTAL', 'AP_DUE7', 'CASH_POSITION'], span: 12 },
  T('Profit & loss (% of sales)', 'pl.summary', { span: 7 }), Cc('Daily sales', 'sales.daily', 'bar', 'd', ['net'], 5, { reverse: true })], { classic: 'dash' });
add('m01:company', 'm01', 'Company view (daily ops)', CL, [T('Today vs yesterday', 'ops.company', { span: 6 }), T('By branch', 'ops.companybranch', { span: 6, pivot: { row: 'Particular', col: 'Branch', val: 'TValue' } })], { classic: 'company' });
add('m01:sales', 'm01', 'Sales analysis', CL, [tabs(['sum', 'Summary', [filt(sel('f1', 'Group by', ['Branch', 'Date', 'Counter', 'Payment'])), T('Sales summary', 'sales.summary')]],
  ['attr', 'Attribute', [T('Sales by division & brand', 'sales.attribute')]], ['mrp', 'MRP-wise', [Cc('MRP bands', 'sales.mrp', 'bar', 'Band', ['Amount'], 12), T('MRP-wise sales', 'sales.mrp')]])], { classic: 'sales' });
add('m01:pnl', 'm01', 'P&L vs budget & LY', 'Profit and loss with budget (LY + 12%) and prior-year comparison.', [T('P&L vs budget', 'pl.budget'), Cc('Actual vs budget', 'pl.budget', 'bar', 'k', ['v', 'bud', 'ly'], 12)]);
add('m01:cash', 'm01', 'Cash flow', '13-week direct cash forecast: opening cash + forecast receipts − forecast payments.', [Cc('Closing balance', 'cash.forecast', 'line', 'w', ['bal'], 12), T('Weekly cash flow', 'cash.forecast')]);
add('m01:branchpl', 'm01', 'Branch profitability', 'Contribution after allocated costs. Allocation: occupancy by sq.ft, staff by payroll, energy by meter.', [Cc('Contribution', 'branch.stats', 'hbar', 'name', ['contrib'], 12), T('Branch P&L', 'branch.pl')]);
add('m01:approvals', 'm01', 'Approval inbox', 'Shortcut to the approval inbox.', [{ type: 'approvals', title: 'Approvals', span: 12, full: true }]);

/* ---------------- m02 ---------------- */
add('m02:master', 'm02', 'Branch master', 'Branches with format, area, comparability and footfall source.', [T('Branches', 'branch.stats')]);
add('m02:sales', 'm02', 'Branch sales (tiles)', CL, [tabs(['tiles', 'Branch View', [{ type: 'tiles', dataset: 'branch.stats', title: 'name', value: 'net', sub: ['g', 'ach', 'abv'], span: 12 }]],
  ['bss', 'Branch Stock & Sales', [T('Stock by location', 'stock.bybranch'), T('Sales by branch', 'branch.stats')]])], { classic: 'branch' });
add('m02:pnl', 'm02', 'Branch P&L', CL, [T('Branch-wise profit & loss', 'branch.pl')], { classic: 'fin' });
add('m02:stock', 'm02', 'Stock by location', CL, [Cc('Value by branch', 'stock.bybranch', 'bar', 'Branch', ['CostValue', 'MrpValue'], 12), T('Stock by location', 'stock.bybranch')], { classic: 'branch' });

/* ---------------- m03 ---------------- */
add('m03:register', 'm03', 'Sales register', 'Invoice-level register with branch, counter, payment and status. Click a row for invoice detail.',
  [filt(sel('f1', 'Status', ['Completed', 'Voided', 'Returned'])), T('Invoices', 'sales.register', { rowLink: { screen: 'm03:invoice', param: 'InvoiceNo' } })]);
add('m03:invoice', 'm03', 'Invoice detail', 'Line items, tax breakdown and payment for a selected invoice.', [{ type: 'detail', param: 'id', label: 'Invoice no', blocks: [T('Invoice lines', 'sales.invoice')] }]);
add('m03:orders', 'm03', 'Order manager', 'Online & marketplace orders: created → paid → picked → dispatched → delivered, with SLA breaches.', [Cc('Status funnel', 'sales.orderfunnel', 'hbar', 'Status', ['Orders'], 12), T('Orders', 'sales.orders')]);
add('m03:recon', 'm03', 'Channel reconciliation', 'Marketplace & gateway settlements vs booked sales — commission, fees, settled, pending, difference.', [T('Settlement reconciliation', 'sales.channelrecon')]);
add('m03:classic', 'm03', 'Sales view (Summary · Attribute · MRP-wise)', CL, [tabs(['sum', 'Summary', [filt(sel('f1', 'Group by', ['Branch', 'Date', 'Counter', 'Payment'])), T('Sales summary', 'sales.summary')]],
  ['attr', 'Attribute', [T('Sales by attribute', 'sales.attribute')]], ['mrp', 'MRP-wise Sales', [T('MRP-wise sales', 'sales.mrp')]])], { classic: 'sales' });

/* ---------------- m04 ---------------- */
add('m04:shift', 'm04', 'Shift close', 'Counter shifts with expected vs declared cash, card/UPI settlement and close status.', [T('Shifts (7 days)', 'ops.shifts')]);
add('m04:cashier', 'm04', 'Cashier performance', 'Billing productivity per counter: bills, sales, ATV, checkout time, queue, exceptions.', [Cc('Sales by cashier', 'cashier.perf', 'hbar', 'name', ['sales'], 12), T('Cashiers', 'cashier.perf')]);
add('m04:exceptions', 'm04', 'Transaction exceptions', 'Voids, refunds, manual discounts and price overrides — with user, terminal and reason.',
  [T('Exceptions', 'ops.exceptions'), form('Request discount override approval', 'pricing.override', [{ name: 'reference', label: 'Reference (bill / customer)', required: true }, { name: 'amount', label: 'Discount amount (₹)', type: 'number', required: true }, { name: 'branchId', label: 'Branch id', type: 'number' }])]);
add('m04:checklist', 'm04', 'Store checklist', 'Opening, hygiene, VM and closing tasks by branch with SLA.', [T('Checklist (today)', 'ops.checklist')]);

/* ---------------- m05 ---------------- */
add('m05:items', 'm05', 'Item analysis', 'SKU sales, margin, sell-through and cover. Filter by division.', [filt(sel('f1', 'Division', DIVS)), T('Items', 'stock.items', { rowLink: { screen: 'm05:movement', param: 'code' } })]);
add('m05:category', 'm05', 'Category performance', 'Division-level sales, stock, sell-through, GMROI and turn.', [Cc('Sales by division', 'division.perf', 'bar', 'div', ['sales30', 'val'], 12), T('Divisions', 'division.perf')]);
add('m05:movement', 'm05', 'SKU movement (stock ledger)', CL, [{ type: 'detail', param: 'id', label: 'Item code', optional: true, blocks: [T('Stock ledger', 'stock.ledger')] }], { classic: 'stock' });
add('m05:assort', 'm05', 'Assortment planner', 'Price-band × division coverage, size-curve gaps and AI assortment actions.',
  [T('Price-band coverage (styles in stock)', 'stock.priceband', { heat: true }), Cc('Size availability', 'stock.size', 'bar', 'SizeCode', ['AvailablePct'], 12, { groupBy: 'Division' }), { type: 'insights', module: 'm05', span: 12 }]);
add('m05:classic', 'm05', 'Stock view — closing stock', CL, [filt(sel('f1', 'Division', DIVS)), T('Closing stock', 'stock.closing')], { classic: 'stock' });

/* ---------------- m06 ---------------- */
add('m06:promo', 'm06', 'Promotion manager', 'Live and past promotions with uplift & ROI; create a new promotion with AI pre-evaluation → approval.',
  [T('Promotions', 'promo.list'), form('New markdown / promotion', 'pricing.markdown', [{ name: 'name', label: 'Name', required: true }, { name: 'divisionId', label: 'Division', options: DIVS.map((d, i) => [i + 1, d]) },
    { name: 'discountPct', label: 'Discount %', type: 'number', default: 30 }, { name: 'days', label: 'Days', type: 'number', default: 14 }, { name: 'amount', label: 'Estimated cost (₹)', type: 'number' }])]);
add('m06:approval', 'm06', 'Pricing approval', 'Discount overrides, markdowns and POS price changes awaiting decision.', [{ type: 'approvals', title: 'Pricing approvals', span: 12, actions: ['pricing.override', 'pricing.markdown'] }]);
add('m06:scheme', 'm06', 'Scheme performance', 'Actual vs baseline per scheme, redemptions and margin.', [Cc('Actual vs baseline', 'promo.list', 'bar', 'Name', ['BaselineSales', 'ActualSales'], 12), T('Schemes', 'promo.list')]);
add('m06:margin', 'm06', 'Margin audit', 'SKUs selling below the 25% realised-margin floor after discounts.', [T('Below margin floor', 'pricing.margin')]);

/* ---------------- m07 ---------------- */
add('m07:c360', 'm07', 'Customer 360 (Customers · Transactions · Accounts)', CL, [tabs(['cust', 'Customers', [filt(sel('f1', 'Type', ['Member', 'Dealer', 'Corporate'])), T('Customers', 'cust.list', { rowLink: { tab: 'trn', param: 'CustomerId' } })]],
  ['trn', 'Transactions', [T('Transactions', 'cust.txn')]], ['acc', 'Accounts', [T('Accounts', 'cust.accounts'), T('Ageing', 'cust.ageing')]])], { classic: 'customer' });
add('m07:loyalty', 'm07', 'Loyalty ledger', 'Points earned, redeemed, expired and adjusted, with liability.', [Cc('Points by type', 'loyalty.summary', 'bar', 'EntryType', ['Points'], 12), T('Ledger', 'loyalty.ledger')]);
add('m07:segment', 'm07', 'Segment builder', 'Build a consent-aware audience from recency, frequency, value, location and channel.', [{ type: 'segment', span: 12 }]);
add('m07:churn', 'm07', 'Churn worklist', 'Members with churn probability ≥ 0.75, reason codes and next best action.', [T('Churn worklist', 'cust.churn')]);

/* ---------------- m08 ---------------- */
add('m08:planner', 'm08', 'Campaign planner', 'Plan a campaign on a segment, predict ROAS and submit spend for approval.',
  [T('Past campaigns', 'mkt.campaigns'), form('Plan campaign', 'marketing.campaign', [{ name: 'name', label: 'Campaign name', required: true }, { name: 'channel', label: 'Channel', options: ['WhatsApp', 'SMS', 'E-mail', 'Meta Ads', 'Google Ads'] },
    { name: 'audience', label: 'Audience / segment' }, { name: 'budget', label: 'Budget (₹)', type: 'number', required: true }])]);
add('m08:msg', 'm08', 'Message centre (8 screens)', CL, [tabs(
  ['smscfg', 'SMS Configuration', [T('Gateways', 'msg.gateways')]], ['mailcfg', 'Mail Configuration', [T('Mail servers', 'msg.mailcfg')]],
  ['sms', 'Send SMS', [{ type: 'sms', span: 12 }]], ['mail', 'Send Mail', [{ type: 'mail', span: 12 }]],
  ['tpl', 'Message Template', [filt(sel('f1', 'Channel', ['SMS', 'WhatsApp'])), T('Templates', 'msg.templates')]], ['mtpl', 'Mail Template', [T('Mail templates', 'msg.templates', { params: { f1: 'E-mail' } })]],
  ['report', 'SMS Report', [T('SMS log (30 days)', 'msg.smslog')]], ['import', 'Import from Excel', [{ type: 'import', target: 'addressbook', span: 12 }]])], { classic: 'msg' });
add('m08:attrib', 'm08', 'Attribution report', 'Attributed revenue by window and model — last-touch vs linear.', [Cc('Attribution', 'mkt.attribution', 'bar', 'Channel', ['LastTouch', 'Linear'], 12), T('Attribution', 'mkt.attribution')]);
add('m08:consent', 'm08', 'Consent audit', 'Opt-in / opt-out / DND events with source and timestamp.', [T('Consent events', 'mkt.consent')]);
add('m08:address', 'm08', 'Address book', CL, [tabs(['add', 'Add Address', [{ type: 'addressForm', span: 12 }]], ['sel', 'Select Address', [filt(sel('f1', 'Type', ['Customer', 'Supplier', 'Staff', 'Other'])), T('Contacts', 'addr.list')]])], { classic: 'address' });

/* ---------------- m09 ---------------- */
add('m09:ledger', 'm09', 'Stock ledger', CL, [{ type: 'detail', param: 'id', label: 'Item code', optional: true, blocks: [T('Stock ledger', 'stock.ledger')] }], { classic: 'stock' });
add('m09:status', 'm09', 'Stock status (closing stock)', CL, [tabs(['cs', 'Closing Stock', [filt(sel('f1', 'Division', DIVS)), T('Closing stock', 'stock.closing')]], ['led', 'Stock Ledger', [T('Stock ledger', 'stock.ledger')]])], { classic: 'stock' });
add('m09:ageing', 'm09', 'Ageing', 'Stock value by age band × division, with no-movement flags.', [Cc('Ageing', 'stock.ageing', 'stacked', 'div', ['a0', 'a1', 'a2', 'a3', 'a4'], 12), T('Ageing', 'stock.ageing'), T('Dead stock', 'stock.dead')]);
add('m09:count', 'm09', 'Stock count', 'Cycle-count schedule and results; matched vs counted with value variance.',
  [T('Counts', 'stock.counts'), T('Adjustments', 'stock.adjustments'), form('Request stock adjustment', 'inventory.adjust', [{ name: 'branchId', label: 'Branch id', type: 'number', required: true }, { name: 'itemId', label: 'Item id', type: 'number' },
    { name: 'qty', label: 'Qty (+/−)', type: 'number', required: true }, { name: 'value', label: 'Value (₹)', type: 'number' }, { name: 'reason', label: 'Reason' }])]);
add('m09:transfer', 'm09', 'Transfer planner', 'AI-proposed transfers: source surplus → destination shortage. Select lines and raise a transfer request.',
  [T('Transfer candidates', 'stock.transfers', { select: { action: 'inventory.transfer', map: { itemId: 'ItemId', fromBranchId: 'FromBranchId', toBranchId: 'ToBranchId', qty: 'Qty', rate: 'CostRate' }, label: 'Raise transfer for approval' } }), T('Transfer requests', 'stock.transferreq')]);

/* ---------------- m10 ---------------- */
add('m10:pr', 'm10', 'Purchase requisition', 'Requisitions from branches and the AI reorder agent; convert approved PRs to POs.', [T('Requisitions', 'proc.pr'), T('AI reorder suggestion', 'stock.reorder', { action: { key: 'ai.reorder.execute', label: 'Submit AI reorder for approval' } })]);
add('m10:po', 'm10', 'Purchase orders', 'Open POs with due dates, received quantity and overdue lines. Click a PO for lines.',
  [filt(sel('f1', 'Status', ['Open', 'Overdue', 'Partially received', 'Closed'])), T('Purchase orders', 'proc.po', { rowLink: { drill: 'proc.polines', param: 'PoNo' } })]);
add('m10:grn', 'm10', 'GRN & invoice match', 'Pending receipts with 3-way match (PO ↔ GRN ↔ invoice) and variance.', [T('GRN', 'proc.grn')]);
add('m10:supplier', 'm10', 'Supplier view (scorecard)', CL, [tabs(['sup', 'Supplier', [T('Supplier scorecard', 'proc.suppliers', { rowLink: { tab: 'trn', param: 'SupplierId' } })]], ['trn', 'Transactions', [T('Transactions', 'proc.suppliertxn')]], ['acc', 'Accounts', [T('Accounts', 'proc.supplieracc')]])], { classic: 'supplier' });
add('m10:price', 'm10', 'Price history', 'Unit cost trend vs reference cost by supplier; landed-cost variance.', [T('Price history', 'proc.price')]);
add('m10:classic', 'm10', 'Purchase view (Summary · Attribute · MRP-wise)', CL, [tabs(['sum', 'Summary', [T('Purchase summary', 'purchase.summary')]], ['attr', 'Attribute', [T('Purchase by attribute', 'purchase.attribute')]], ['mrp', 'MRP-wise Purchase', [T('MRP-wise purchase', 'purchase.mrp')]])], { classic: 'purchase' });

/* ---------------- m11 ---------------- */
add('m11:board', 'm11', 'WMS task board', 'Putaway, pick, pack, dispatch and count tasks with SLA ageing.', [{ type: 'kanban', dataset: 'wh.tasks', groupBy: 'TaskType', title: 'TaskNo', sub: ['Location', 'Lines', 'AgeMin'], flag: 'Breach', span: 12 }]);
add('m11:dispatch', 'm11', 'Dispatch register', 'Shipments and transfers handed to carriers.', [T('Shipments (30 days)', 'wh.shipments')]);
add('m11:track', 'm11', 'Delivery tracking', 'Carrier event timeline for a shipment; exception queue.', [T('Exception queue', 'wh.exceptions'), T('Carrier performance', 'wh.carriers')]);
add('m11:capacity', 'm11', 'Capacity', 'Bin utilisation by zone with festive inbound projection.', [Cc('Utilisation', 'wh.zones', 'hbar', 'ZoneName', ['Util'], 12), T('Zones', 'wh.zones')]);

/* ---------------- m12 (classic Financials View) ---------------- */
add('m12:tb', 'm12', 'Trial balance', 'Ledger balances by group (book, provisional until close).', [T('Trial balance', 'fin.tb')]);
add('m12:accounts', 'm12', 'Accounts (groups & vouchers)', CL, [tabs(['grp', 'Groups', [T('Account groups', 'fin.groups')]], ['vch', 'Vouchers', [filt(sel('f2', 'Voucher type', ['Sales', 'Purchase', 'Receipt', 'Payment', 'Journal', 'Contra'])), T('Vouchers', 'fin.vouchers')]])], { classic: 'fin' });
add('m12:ledger', 'm12', 'Ledgers', CL, [T('Ledgers', 'fin.ledgers', { span: 5, rowLink: { drill: 'fin.ledger', param: 'AccountId' } }), T('Ledger statement (select a ledger)', 'fin.ledger', { span: 7 })], { classic: 'fin' });
add('m12:pl', 'm12', 'Profit & Loss (branch-wise)', CL, [T('Branch-wise P&L', 'branch.pl')], { classic: 'fin' });
add('m12:bs', 'm12', 'Balance sheet', CL, [T('Balance sheet', 'fin.bs', { groupBy: 'Side' })], { classic: 'fin' });
add('m12:bank', 'm12', 'Bank reconciliation', 'Bank statement lines vs book vouchers with AI match suggestions.', [T('Statement lines', 'fin.bank'),
  form('Post journal (requires approval)', 'finance.journal', [{ name: 'debitAccountId', label: 'Debit ledger id', type: 'number', required: true }, { name: 'creditAccountId', label: 'Credit ledger id', type: 'number', required: true }, { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'narration', label: 'Narration' }])]);
add('m12:cash', 'm12', 'Cash flow', '13-week direct cash forecast.', [Cc('Cash forecast', 'cash.forecast', 'line', 'w', ['bal', 'inflow', 'out'], 12), T('Weekly', 'cash.forecast'), { type: 'actionButton', action: 'finance.payment.run', label: 'Propose payment run (due ≤ 7 days)', span: 12 }]);

/* ---------------- m13 ---------------- */
add('m13:gst', 'm13', 'GST register', 'Output tax by rate and supply type for the open period.', [T('GST register', 'tax.gst'), T('Returns filed', 'tax.returns')]);
add('m13:einv', 'm13', 'E-invoice status', 'B2B invoices with IRN status; failed IRNs with error and retry.', [T('E-invoices', 'tax.einv')]);
add('m13:ewb', 'm13', 'E-way bill', 'Active e-way bills with validity and expiry risk.', [T('E-way bills', 'tax.ewb')]);
add('m13:recon', 'm13', 'Tax reconciliation', 'Supplier-wise ITC in books vs GSTR-2B.', [T('ITC reconciliation', 'tax.itc')]);
add('m13:cal', 'm13', 'Compliance calendar', 'Statutory filings and payments, jurisdiction-wise.', [T('Calendar', 'tax.calendar')]);

/* ---------------- m14 (classic Payroll View) ---------------- */
add('m14:emp', 'm14', 'Employee master', CL, [T('Employees', 'emp.list')], { classic: 'payroll' });
add('m14:att', 'm14', 'Attendance', CL, [tabs(['sum', '30-day summary', [T('Attendance summary', 'hr.attendance')]], ['day', 'Day-wise register', [T('Last 7 days', 'hr.attendancedaily')]])], { classic: 'payroll' });
add('m14:pay', 'm14', 'Payroll register', CL, [T('Payroll', 'hr.payroll'), Cc('Payroll cost trend', 'hr.payrolltrend', 'stacked', 'PayMonth', ['Salary', 'Overtime', 'Incentive'], 12),
  { type: 'actionButton', action: 'payroll.run', label: 'Submit payroll run for approval', span: 12 }], { classic: 'payroll' });
add('m14:roster', 'm14', 'Roster', 'Next 7 days shift roster vs forecast traffic; AI flags under-staffed peaks.', [T('Roster', 'hr.roster')]);
add('m14:prod', 'm14', 'Employee productivity', 'Sales staff: attributed sales, bills, ATV, attach rate and sales per hour.', [T('Productivity', 'hr.productivity')]);
add('m14:exc', 'm14', 'HR exceptions', 'Missing punches, long lates, unapproved overtime and payroll blockers.', [T('Exceptions', 'hr.exceptions')]);

/* ---------------- m15 ---------------- */
add('m15:returns', 'm15', 'Returns', 'Return & exchange cases by reason, SKU and branch.', [Cc('By reason', 'svc.returns', 'hbar', 'Reason', ['Cases'], 12), T('Return cases', 'svc.cases', { params: { f1: 'Return' } })]);
add('m15:refund', 'm15', 'Refund queue', 'Refunds awaiting approval or processing.', [T('Refund queue', 'svc.refunds'), form('Request refund approval', 'sales.refund', [{ name: 'caseNo', label: 'Case no', required: true }])]);
add('m15:complaint', 'm15', 'Complaint register', 'Complaints with SLA and resolution status.', [T('Complaints', 'svc.cases', { params: { f1: 'Complaint' } })]);
add('m15:sla', 'm15', 'Service SLA dashboard', 'SLA by case type: open, breached, average resolution.', [Cc('SLA', 'svc.sla', 'stacked', 'CaseType', ['Open', 'Breached'], 12), T('SLA', 'svc.sla')]);

/* ---------------- m16 ---------------- */
add('m16:insight', 'm16', 'AI insight detail', 'Insight list with evidence, provenance, affected records and feedback.', [{ type: 'insights', span: 12, full: true }, T('Statistical anomalies', 'ai.anomalies'), T('Feedback', 'ai.feedback')]);
add('m16:forecast', 'm16', 'Forecast explorer & what-if', CL, [{ type: 'whatif', dataset: 'ai.forecast', span: 12 }, Cc('Learned factors', 'ai.factors', 'bar', 'k', ['v'], 12)], { classic: 'ai' });
add('m16:recs', 'm16', 'Recommendation approval', 'AI recommendations awaiting human approval (plan → preview → approve → execute → audit).', [{ type: 'approvals', title: 'Recommendations', span: 12, full: true }]);
add('m16:agents', 'm16', 'Agent activity', 'Agent runs with steps and audit trail.', [T('Agent runs', 'ai.agents')]);

/* ---------------- m17 ---------------- */
add('m17:audit', 'm17', 'Audit trail', 'Every login, export, layout change, approval and action — actor, time, entity, result, correlation ID.',
  [filt(sel('f1', 'Event', ['DATA_EXPORT', 'LAYOUT_SAVE', 'ACTION_SUBMIT', 'APPROVAL_EXECUTE', 'APPROVAL_REJECT', 'THRESHOLD_CHANGE', 'TENANT_VIEW', 'SMS_SEND'])), T('Audit log', 'risk.audit')]);
add('m17:access', 'm17', 'Access review', 'Users, roles, MFA, last login and risky grants; role × permission matrix.', [T('Users', 'risk.access'), T('Role × permission', 'risk.rolematrix')]);
add('m17:register', 'm17', 'Risk register', 'Operational, financial, security and ESG risks with controls and owners.', [T('Risk register', 'risk.register'), T('Open alerts', 'risk.events')]);
add('m17:incident', 'm17', 'Incident centre', 'Incidents with status and response timeline.', [T('Incidents', 'risk.incidents')]);
add('m17:esg', 'm17', 'ESG report', 'Energy, solar share, waste and packaging per branch (where metered).', [Cc('kWh / sq.ft', 'risk.esg', 'hbar', 'Branch', ['KwhPerSqft'], 6), Cc('Energy trend', 'risk.energytrend', 'line', 'MonthStart', ['Kwh'], 6), T('ESG by branch', 'risk.esg')]);

/* ---------------- governance / admin ---------------- */
add('adm:kpi', 'adm', 'KPI dictionary', 'DashboardKPIDefinition + DashboardKPIThreshold — every governed KPI with formula, unit, refresh, owner module. Edit thresholds live.', [{ type: 'kpiAdmin', span: 12 }]);
add('adm:widgets', 'adm', 'Widget catalogue', 'DashboardWidgetMaster — reusable widgets with key, component, version, permission and drill-down route.', [T('Widgets', 'adm.widgets')]);
add('adm:roles', 'adm', 'Role & module mapping', 'Modules and default cards per role template.', [T('Roles', 'adm.roles'), T('Action mapping', 'adm.actions')]);
add('adm:alerts', 'adm', 'Alert rules', 'DashboardAlertRule — conditions, severity, cooldown, on/off.', [{ type: 'alertAdmin', span: 12 }]);
add('adm:refresh', 'adm', 'Data refresh status', 'DashboardRefreshLog — source watermark, duration and status per data class (§12).', [T('Refresh log', 'adm.refresh')]);
add('adm:schema', 'adm', 'Data model & source mapping', '§8 dashboard tables and §9 logical-to-MSSQL mapping (adapter views in dash.vw_*).',
  [md('The API reads transactional data **only** through `dash.vw_*` adapter views and `dash.usp_*` procedures. To run on an existing RetailCLIQ database, edit `database/mapping/20_map_existing_retailcliq.sql` so each view selects from your production tables (InvTransaction, T_SalesInvoice, Itemmaster, T_AccountDetails …). The API, KPIs and React app do not change.'),
    T('Objects in this tenant database', 'adm.schema')]);
add('adm:api', 'adm', 'API contracts', '§10 Node.js / Express endpoints and a live KPI response contract.', [{ type: 'apiDoc', span: 12 }]);
add('adm:tests', 'adm', 'Acceptance tests', '§15 acceptance criteria — run live checks against this build.', [{ type: 'selfTest', span: 12 }]);
add('adm:roadmap', 'adm', 'Roadmap & decisions', '§16 delivery phases and §17 decisions required before coding.', [md(`### Delivery phases
1. **Phase 0 — Mapping (2 weeks):** map dash.vw_* adapter views to production tables; validate KPI values against existing MyAccounts reports.
2. **Phase 1 — Executive & branch (4 weeks):** m01, m02, m03, m04 with role dashboards, approvals inbox and audit.
3. **Phase 2 — Supply chain & finance (6 weeks):** m05, m09–m13, governed actions (PO, transfer, adjustment, journal, payment run).
4. **Phase 3 — Customer, people, AI (6 weeks):** m06–m08, m14–m17, agents, insight feedback loop, ESG.
5. **Phase 4 — Hardening:** MFA, SSO, row-level security in SQL, load tests, DR.

### Decisions required
- Comparable-store rule (default ≥ 13 months trading).
- Target source (budget table vs LY + x %).
- Footfall source per branch (sensor vs bill proxy).
- Approval limits per role (dash.DashboardActionMapping.ApprovalLimit).
- PII masking policy for exports.`)]);

/* ---------------- cashier ---------------- */
add('shift:my', 'shift', 'My Shift (classic)', 'Own counter & shift only.', [{ type: 'kpis', keys: ['MY_SHIFT_SALES', 'MY_TARGET', 'MY_ABV', 'MY_UPT', 'MY_ATTACH', 'MY_CASH_VAR', 'MY_TASKS', 'SHIFT_CLOSE'], span: 12 }, T('My shift', 'my.shift')], { classic: 'shift' });

const byId = Object.fromEntries(S.map(s => [s.id, s]));
module.exports = { SCREENS: S, byId };
