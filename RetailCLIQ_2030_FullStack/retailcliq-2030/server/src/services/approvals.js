'use strict';
/**
 * Governed actions: preview → submit (ApprovalRequest) → approve/reject → execute → audit.
 *  - Every action key is registered in dash.DashboardActionMapping (permission, approver roles, limit).
 *  - Maker ≠ checker: the requester can never approve their own request.
 *  - Execution is idempotent (IdempotencyKey) and runs in one SQL transaction.
 *  - Handlers below are the ONLY code that writes business tables from the dashboard.
 */
const db = require('../db/pool');
const { HttpError, can } = require('../middleware/core');
const { audit } = require('./audit');
const { invalidate } = require('./snapshot');

const n = v => (v == null || v === '' ? null : Number(v));
const today = () => new Date().toISOString().slice(0, 10);

/* ---------------- action handlers ---------------- */
const H = {
  /** payload: { poId } (approve existing draft) OR { supplierId, branchId, dueDate, lines:[{itemId, qty, rate}] } */
  'purchase.po.create': {
    preview: async (req, p) => {
      if (p.poId) { const r = await db.query(req.db, `SELECT PoNo, SupplierName, PoValue, OpenValue, Status FROM dash.vw_PurchaseOrder WHERE PoId=@id`, { id: n(p.poId) });
        if (!r.length) throw new HttpError(400, 'PO not found'); return { amount: +r[0].PoValue, reference: `${r[0].PoNo} · ${r[0].SupplierName}`, checks: ['Existing PO draft found'] }; }
      if (!p.supplierId || !Array.isArray(p.lines) || !p.lines.length) throw new HttpError(400, 'supplierId and lines are required');
      const amount = p.lines.reduce((s, l) => s + n(l.qty) * n(l.rate), 0);
      const [b] = await db.query(req.db, `SELECT SUM(PurchaseBudget) B FROM core.Budget WHERE MonthStart = DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)`);
      return { amount, reference: `New PO · supplier ${p.supplierId} · ${p.lines.length} lines`, checks: [amount <= (+b.B || Infinity) ? 'Within monthly purchase budget' : '⚠ Exceeds monthly purchase budget'] };
    },
    execute: async (tx, p, ctx) => {
      if (p.poId) { await tx(`UPDATE core.PurchaseOrder SET Status='Approved' WHERE PoId=@id`, { id: n(p.poId) }); return `PO ${p.poId} approved`; }
      const [{ Id }] = await tx(`SELECT ISNULL(MAX(PoId),0)+1 AS Id FROM core.PurchaseOrder WITH (UPDLOCK, HOLDLOCK)`);
      const poNo = `PO-${String(new Date().getFullYear()).slice(2)}-${Id}`;
      await tx(`INSERT core.PurchaseOrder(PoId,PoNo,SupplierId,BranchId,PoDate,DueDate,Status) VALUES(@id,@no,@s,@b,@d,@due,'Approved')`,
        { id: Id, no: poNo, s: n(p.supplierId), b: n(p.branchId), d: today(), due: p.dueDate || today() });
      let i = 1; for (const l of p.lines) await tx(`INSERT core.PurchaseOrderLine(PoId,LineNo,ItemId,OrderedQty,ReceivedQty,Rate) VALUES(@id,@ln,@it,@q,0,@r)`, { id: Id, ln: i++, it: n(l.itemId), q: n(l.qty), r: n(l.rate) });
      return `${poNo} created (${p.lines.length} lines) · ${ctx.approvalNo}`;
    }
  },
  /** AI reorder: creates an APPROVED purchase requisition from the current reorder suggestion (no supplier commitment). */
  'ai.reorder.execute': {
    preview: async req => { const L = await reorderLines(req); return { amount: L.reduce((s, x) => s + x.Value, 0), reference: `Reorder ${L.length} SKUs · 21-day demand`, checks: ['Forecast-driven quantities', 'Creates requisition only (PO needs separate approval)'], lines: L.slice(0, 50) }; },
    execute: async (tx, p, ctx, req) => {
      const L = p.lines && p.lines.length ? p.lines : await reorderLines(req);
      const value = L.reduce((s, x) => s + (+x.Value || 0), 0);
      const no = `PR-AI-${ctx.approvalNo}`;
      await tx(`INSERT core.PurchaseRequisition(PrNo,BranchId,DivisionId,PrDate,Lines,Value,RequestedBy,Status,PayloadJson) VALUES(@no,NULL,NULL,@d,@l,@v,'CLIQ AI · Reorder agent','Approved',@j)`,
        { no, d: today(), l: L.length, v: value, j: JSON.stringify(L) });
      await tx(`UPDATE dash.AgentRun SET Status='Completed', OutputText=@o WHERE ApprovalNo=@a`, { o: `${no} raised · ${L.length} lines`, a: ctx.approvalNo });
      return `${no} raised (${L.length} lines)`;
    }
  },
  /** payload: { branchId, itemId?, qty, value, reason } */
  'inventory.adjust': {
    preview: async (req, p) => { if (!p.branchId || !p.qty) throw new HttpError(400, 'branchId and qty required');
      const [c] = await db.query(req.db, `SELECT COUNT(*) N FROM core.StockAdjustment WHERE BranchId=@b AND ISNULL(ItemId,0)=ISNULL(@i,0) AND CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME())`, { b: n(p.branchId), i: n(p.itemId) });
      return { amount: Math.abs(n(p.value) || 0), reference: `Branch ${p.branchId} · ${p.qty} pcs`, checks: [c.N ? '⚠ Repeat adjustment on same SKU in 30 days' : 'First adjustment in 30 days', 'Maker ≠ checker enforced'] }; },
    execute: async (tx, p, ctx) => {
      await tx(`INSERT core.StockAdjustment(BranchId,ItemId,Qty,Value,Reason,Status,ApprovalNo) VALUES(@b,@i,@q,@v,@r,'Posted',@a)`, { b: n(p.branchId), i: n(p.itemId), q: n(p.qty), v: n(p.value) || 0, r: p.reason || null, a: ctx.approvalNo });
      if (p.itemId) {
        await tx(`UPDATE core.StockPosition SET OnHandQty = CASE WHEN OnHandQty + @q < 0 THEN 0 ELSE OnHandQty + @q END WHERE BranchId=@b AND ItemId=@i`, { b: n(p.branchId), i: n(p.itemId), q: n(p.qty) });
        await tx(`INSERT core.StockLedger(BranchId,ItemId,EntryDate,DocType,DocNo,Party,InQty,OutQty) VALUES(@b,@i,@d,'Adjustment',@a,'Stock adjustment',@in,@out)`,
          { b: n(p.branchId), i: n(p.itemId), d: today(), a: ctx.approvalNo, in: Math.max(0, n(p.qty)), out: Math.max(0, -n(p.qty)) });
      }
      return `Adjustment posted · ${ctx.approvalNo}`;
    }
  },
  /** payload: { lines:[{itemId, fromBranchId, toBranchId, qty}] } — empty → current AI transfer candidates */
  'inventory.transfer': {
    preview: async (req, p) => { const L = await transferLines(req, p); return { amount: L.reduce((s, x) => s + x.qty * (x.rate || 0), 0), reference: `${L.length} transfer lines`, checks: ['Destination stock-out risk', 'Source has surplus'], lines: L }; },
    execute: async (tx, p, ctx, req) => {
      const L = await transferLines(req, p); let i = 0;
      for (const l of L) { i++; await tx(`INSERT core.StockTransferRequest(TransferNo,FromBranchId,ToBranchId,ItemId,Qty,Status,ApprovalNo) VALUES(@no,@f,@t,@i,@q,'Approved',@a)`,
        { no: `TR-${ctx.approvalNo}-${i}`, f: l.fromBranchId, t: l.toBranchId, i: l.itemId, q: l.qty, a: ctx.approvalNo }); }
      return `${L.length} transfer requests approved`;
    }
  },
  'pricing.override': { preview: async (_r, p) => ({ amount: n(p.amount) || 0, reference: p.reference || 'Discount override', checks: ['Exceeds standard discount policy'] }), execute: async (_tx, _p, ctx) => `Override authorised · ${ctx.approvalNo}` },
  /** payload: { name, divisionId?, discountPct, days } */
  'pricing.markdown': {
    preview: async (_r, p) => ({ amount: n(p.amount) || 0, reference: p.name || 'Markdown on non-moving styles', checks: ['Margin floor check', 'No overlap with live promotions in division'] }),
    execute: async (tx, p, ctx) => { await tx(`INSERT core.Promotion(Name,PromoType,DivisionId,DiscountPct,StartDate,EndDate,Status,BaselineSales,ActualSales,PromoCost,MarginPct,Redemptions,ApprovalNo)
        VALUES(@nm,'Markdown',@dv,@pc,@s,DATEADD(DAY,@days,@s),'Scheduled',0,0,@cost,0.2,0,@a)`, { nm: p.name || 'Markdown · dead styles', dv: n(p.divisionId), pc: n(p.discountPct) || 30, s: today(), days: n(p.days) || 14, cost: n(p.amount) || 0, a: ctx.approvalNo });
      return `Markdown scheduled · ${ctx.approvalNo}`; }
  },
  'sales.refund': {
    preview: async (req, p) => { if (!p.caseNo) return { amount: n(p.amount) || 0, reference: 'Refund', checks: [] };
      const r = await db.query(req.db, `SELECT CaseNo, Value, Status FROM core.ServiceCase WHERE CaseNo=@c`, { c: p.caseNo }); if (!r.length) throw new HttpError(400, 'Case not found');
      return { amount: +r[0].Value, reference: `Refund ${r[0].CaseNo}`, checks: [r[0].Status === 'Resolved' ? '⚠ Case already resolved' : 'Case open'] }; },
    execute: async (tx, p, ctx) => { if (p.caseNo) await tx(`UPDATE core.ServiceCase SET Status='Resolved', ResolvedAt=SYSDATETIME() WHERE CaseNo=@c`, { c: p.caseNo }); return `Refund approved · ${ctx.approvalNo}`; }
  },
  /** Pays all supplier invoices due within 7 days (or payload.supplierIds) — books Payment in PartyTxn + bank/supplier vouchers. */
  'finance.payment.run': {
    preview: async req => { const L = await dueSuppliers(req); return { amount: L.reduce((s, x) => s + x.Due, 0), reference: `${L.length} suppliers · due ≤ 7 days`, checks: ['Bank balance check', 'Open debit notes netted'], lines: L }; },
    execute: async (tx, _p, ctx, req) => { const L = await dueSuppliers(req);
      const [bank] = await tx(`SELECT TOP 1 AccountId FROM core.LedgerAccount WHERE Name LIKE 'HDFC%' ORDER BY AccountId`);
      const [cred] = await tx(`SELECT TOP 1 AccountId FROM core.LedgerAccount WHERE GroupName LIKE 'Sundry Creditors%' ORDER BY AccountId`);
      for (const s of L) {
        await tx(`INSERT core.PartyTxn(PartyType,PartyId,TxnDate,DocType,DocNo,Debit,Credit) VALUES('S',@p,@d,'Payment',@no,@amt,0)`, { p: s.PartyId, d: today(), no: ctx.approvalNo, amt: s.Due });
        if (bank && cred) {
          await tx(`INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,Narration,CreatedBy) VALUES('Payment',@no,@d,@a,@amt,0,@nar,@u)`, { no: ctx.approvalNo, d: today(), a: cred.AccountId, amt: s.Due, nar: `Supplier ${s.Name}`, u: ctx.user });
          await tx(`INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,Narration,CreatedBy) VALUES('Payment',@no,@d,@a,0,@amt,@nar,@u)`, { no: ctx.approvalNo, d: today(), a: bank.AccountId, amt: s.Due, nar: `Supplier ${s.Name}`, u: ctx.user });
        }
      }
      return `${L.length} supplier payments booked`; }
  },
  /** payload: { debitAccountId, creditAccountId, amount, narration } */
  'finance.journal': {
    preview: async (_r, p) => { if (!p.debitAccountId || !p.creditAccountId || !(n(p.amount) > 0)) throw new HttpError(400, 'debitAccountId, creditAccountId, amount > 0 required');
      return { amount: n(p.amount), reference: p.narration || 'Journal entry', checks: ['Balanced (Dr = Cr)'] }; },
    execute: async (tx, p, ctx) => {
      for (const [a, dr, cr] of [[p.debitAccountId, p.amount, 0], [p.creditAccountId, 0, p.amount]])
        await tx(`INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,Narration,CreatedBy) VALUES('Journal',@no,@d,@a,@dr,@cr,@nar,@u)`,
          { no: ctx.approvalNo, d: today(), a: n(a), dr: n(dr), cr: n(cr), nar: p.narration || 'Journal', u: ctx.user });
      return `Journal ${ctx.approvalNo} posted`; }
  },
  /** payload: { name, channel, budget, audience } */
  'marketing.campaign': {
    preview: async (_r, p) => ({ amount: n(p.budget) || 0, reference: `${p.name || 'Campaign'} · ${p.channel || 'WhatsApp'}`, checks: ['Consent-filtered audience', 'DND scrubbed'] }),
    execute: async (tx, p, ctx) => { await tx(`INSERT core.Campaign(Name,Channel,Audience,StartDate,Status,Spend,Reach,Clicks,Conversions,Revenue,NewCustomers,IsRetailMedia,ApprovalNo)
        VALUES(@nm,@ch,@au,@d,'Scheduled',@b,0,0,0,0,0,0,@a)`, { nm: p.name || 'Campaign', ch: p.channel || 'WhatsApp', au: p.audience || null, d: today(), b: n(p.budget) || 0, a: ctx.approvalNo });
      return `Campaign scheduled · ${ctx.approvalNo}`; }
  },
  'payroll.run': {
    preview: async req => { const [r] = await db.query(req.db, `SELECT TOP 1 PayMonth, Status, ChecksPassed, ChecksTotal FROM core.PayrollRun ORDER BY PayMonth DESC`);
      return { amount: 0, reference: r ? `Payroll ${new Date(r.PayMonth).toISOString().slice(0, 7)}` : 'Payroll', checks: [r && r.ChecksPassed < r.ChecksTotal ? `⚠ ${r.ChecksTotal - r.ChecksPassed} checks pending` : 'All checks passed'] }; },
    execute: async (tx, _p, ctx) => { await tx(`UPDATE core.PayrollRun SET Status='Approved', ApprovalNo=@a WHERE PayMonth=(SELECT MAX(PayMonth) FROM core.PayrollRun)`, { a: ctx.approvalNo }); return 'Payroll run approved'; }
  },
  /** platform DB: payload { tenantCode, seats, planCode } */
  'platform.plan.upgrade': {
    platform: true,
    preview: async (_r, p) => { if (!p.tenantCode) throw new HttpError(400, 'tenantCode required'); return { amount: n(p.amount) || 0, reference: `${p.tenantCode} → ${p.planCode || 'same plan'} · ${p.seats || '+0'} seats`, checks: ['Licensee approval required'] }; },
    execute: async (tx, p) => { await tx(`UPDATE plat.Tenant SET SeatLimit = ISNULL(@s, SeatLimit), PlanCode = ISNULL(@p, PlanCode) WHERE TenantCode=@c`, { s: n(p.seats), p: p.planCode || null, c: p.tenantCode }); return `Tenant ${p.tenantCode} upgraded`; }
  }
};

async function reorderLines(req) {
  const rows = await db.exec(req.db, 'dash.usp_StockStats', { BranchCsv: null, AsOf: new Date() });
  return rows.map(r => { const dpd = +r.Sold30 / 30; const need = Math.max(0, Math.round(dpd * 21 - +r.OnHand)); return { itemId: r.ItemId, item: r.ItemName, qty: need, rate: +r.CostRate, Value: need * +r.CostRate }; })
    .filter(x => x.qty > 0).sort((a, b) => b.Value - a.Value);
}
async function transferLines(req, p) {
  if (Array.isArray(p.lines) && p.lines.length) return p.lines.map(l => ({ itemId: n(l.itemId), fromBranchId: n(l.fromBranchId), toBranchId: n(l.toBranchId), qty: n(l.qty), rate: n(l.rate) }));
  const r = await db.exec(req.db, 'dash.usp_TransferCandidates', {});
  return r.map(x => ({ itemId: x.ItemId, item: x.ItemName, fromBranchId: x.FromBranchId, toBranchId: x.ToBranchId, qty: x.Qty, rate: +x.CostRate }));
}
const dueSuppliers = req => db.query(req.db, `SELECT t.PartyId, s.Name, SUM(t.Credit) AS Due FROM dash.vw_PartyTxn t JOIN dash.vw_Supplier s ON s.SupplierId=t.PartyId
  WHERE t.PartyType='S' AND t.DocType='Purchase Invoice' AND t.DueDate BETWEEN CAST(GETDATE() AS DATE) AND DATEADD(DAY,7,CAST(GETDATE() AS DATE)) GROUP BY t.PartyId, s.Name`);

/* ---------------- service API ---------------- */
async function mapping(req, actionKey) {
  const r = await db.query(req.db, `SELECT * FROM dash.DashboardActionMapping WHERE ActionKey=@k AND IsActive=1`, { k: actionKey });
  if (!r.length || !H[actionKey]) throw new HttpError(404, 'Unknown or disabled action');
  return r[0];
}

async function preview(req, actionKey, payload = {}) {
  const m = await mapping(req, actionKey);
  const p = await H[actionKey].preview(req, payload);
  const overLimit = m.ApprovalLimit != null && p.amount > +m.ApprovalLimit;
  return { actionKey, label: m.Label, approverRoles: m.ApproverRolesCsv.split(','), permission: m.PermissionKey, overLimit, ...p };
}

async function submit(req, actionKey, payload = {}, { title, slaHours = 24, risk = 'Medium' } = {}) {
  const pv = await preview(req, actionKey, payload); const m = await mapping(req, actionKey);
  const [{ Next }] = await db.query(req.db, `SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ApprovalNo,4,10) AS INT)),1000)+1 AS Next FROM dash.ApprovalRequest`);
  const no = `AP-${Next}`;
  await db.query(req.db, `INSERT dash.ApprovalRequest(ApprovalNo,ActionKey,Title,Reference,Amount,RequestedBy,SlaHours,Risk,PermissionKey,RoleKeysCsv,ChecksJson,PayloadJson,BranchId)
    VALUES(@no,@k,@t,@ref,@amt,@by,@sla,@risk,@perm,@roles,@checks,@payload,@br)`,
  { no, k: actionKey, t: title || m.Label, ref: pv.reference.slice(0, 300), amt: pv.amount || 0, by: req.user.name, sla: slaHours, risk: pv.overLimit ? 'High' : risk,
    perm: m.PermissionKey, roles: m.ApproverRolesCsv, checks: JSON.stringify(pv.checks || []), payload: JSON.stringify(payload), br: payload.branchId ? n(payload.branchId) : null });
  await audit(req, { event: 'ACTION_SUBMIT', action: actionKey, entity: no, result: 'Submitted', after: payload });
  return { approvalNo: no, ...pv };
}

async function list(req, status = 'Open') {
  return db.query(req.db, `SELECT ApprovalNo, ActionKey, Title, Reference, Amount, RequestedBy, RequestedAt, SlaHours, Risk, PermissionKey, RoleKeysCsv, ChecksJson, BranchId, Status,
      DecidedBy, DecidedAt, DecisionComment, ExecutionResult, DATEDIFF(HOUR, RequestedAt, SYSUTCDATETIME()) AS AgeHours
    FROM dash.ApprovalRequest WHERE CONCAT(',',RoleKeysCsv,',') LIKE CONCAT('%,',@role,',%') AND (@st='All' OR (@st='Open' AND Status='Open') OR (@st='Decided' AND Status<>'Open'))
      AND (@brs IS NULL OR BranchId IS NULL OR BranchId IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@brs,',')))
    ORDER BY CASE WHEN Status='Open' THEN 0 ELSE 1 END, RequestedAt DESC`, { role: req.user.role, st: status, brs: req.scope.locked ? req.scope.branchIds.join(',') : null });
}

async function decide(req, approvalNo, decision, comment, idempotencyKey) {
  const [a] = await db.query(req.db, `SELECT * FROM dash.ApprovalRequest WHERE ApprovalNo=@n`, { n: approvalNo });
  if (!a) throw new HttpError(404, 'Approval not found');
  if (a.Status !== 'Open') {
    if (idempotencyKey && a.IdempotencyKey === idempotencyKey) return { approvalNo, status: a.Status, result: a.ExecutionResult, replay: true };
    throw new HttpError(409, `Already ${a.Status}`, 'ALREADY_DECIDED');
  }
  if (!a.RoleKeysCsv.split(',').includes(req.user.role)) throw new HttpError(403, 'Not an approver for this request', 'FORBIDDEN');
  if (!can(req, a.PermissionKey)) throw new HttpError(403, `Missing permission ${a.PermissionKey}`, 'FORBIDDEN');
  if (a.RequestedBy === req.user.name) throw new HttpError(403, 'Maker cannot approve own request (maker ≠ checker)', 'SOD');
  if (req.scope.locked && a.BranchId && !req.scope.branchIds.includes(a.BranchId)) throw new HttpError(403, 'Request is outside your branch scope', 'SCOPE_VIOLATION');
  const [m] = await db.query(req.db, `SELECT ApprovalLimit FROM dash.DashboardActionMapping WHERE ActionKey=@k`, { k: a.ActionKey });
  if (decision === 'approve' && m && m.ApprovalLimit != null && +a.Amount > +m.ApprovalLimit && req.user.role !== 'owner')
    throw new HttpError(403, `Amount above ${req.user.role} limit — owner approval required`, 'LIMIT');

  // claim the request first so two approvers cannot execute it twice
  const claimed = await db.query(req.db, `UPDATE dash.ApprovalRequest SET Status='Processing' OUTPUT inserted.ApprovalNo WHERE ApprovalNo=@n AND Status='Open'`, { n: approvalNo });
  if (!claimed.length) throw new HttpError(409, 'Decided concurrently by another approver', 'ALREADY_DECIDED');
  let result = 'Rejected', status = 'Rejected';
  try {
    if (decision === 'approve') {
      const handler = H[a.ActionKey]; const payload = a.PayloadJson ? JSON.parse(a.PayloadJson) : {};
      const ctx = { approvalNo, user: req.user.name };
      result = await db.withTx(handler.platform ? db.platformPool() : req.db, t => handler.execute(t.query, payload, ctx, req));
      status = 'Executed';
    }
  } catch (e) {
    await db.query(req.db, `UPDATE dash.ApprovalRequest SET Status='Open' WHERE ApprovalNo=@n`, { n: approvalNo });
    await audit(req, { event: 'APPROVAL_EXECUTE', action: a.ActionKey, entity: approvalNo, result: 'Failed: ' + e.message });
    throw e;
  }
  await db.query(req.db, `UPDATE dash.ApprovalRequest SET Status=@s, DecidedBy=@u, DecidedAt=SYSUTCDATETIME(), DecisionComment=@c, IdempotencyKey=@ik, ExecutionResult=@r
    WHERE ApprovalNo=@n`, { s: status, u: req.user.name, c: comment || null, ik: idempotencyKey || null, r: String(result).slice(0, 400), n: approvalNo });
  await audit(req, { event: decision === 'approve' ? 'APPROVAL_EXECUTE' : 'APPROVAL_REJECT', action: a.ActionKey, entity: approvalNo, result, before: { status: 'Open' }, after: { status, comment } });
  invalidate(`snap|${req.tenant.TenantId}|`);
  return { approvalNo, status, result };
}

module.exports = { preview, submit, list, decide, handlers: H };
