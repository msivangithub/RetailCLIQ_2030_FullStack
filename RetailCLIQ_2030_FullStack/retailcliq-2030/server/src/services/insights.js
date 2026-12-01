'use strict';
/**
 * CLIQ AI insight engine — evidence-based, explainable signals built from the
 * snapshot (no black box): each insight carries evidence lines, confidence,
 * model/rule version, expected impact, expiry, the roles it is relevant to and
 * (optionally) an approval request it maps to. Generated insights are upserted
 * into dash.DashboardInsight so feedback and audit can reference a stable id.
 */
const db = require('../db/pool');
const { sum } = require('./snapshot');
const { addDays, iso, diffDays } = require('./period');
const { sh, pct, nf, stockouts, deadVal } = require('../catalog/kpiRegistry');

const dpct = (a, b) => (b ? a / b - 1 : 0);
const fdate = d => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

function generate(Q, role) {
  const L = [];
  const add = x => L.push({ expires: iso(addDays(new Date(), x.sev === 'risk' ? 2 : 7)), ...x });
  const today = Q.P.today;
  const nextFest = Q.festival.find(f => f.d >= today && diffDays(today, f.d) < 21);
  const nx = sum(Q.fc.out.slice(1, 8), x => x.m); const ls = sum(Q.totals.slice(-8, -1));
  if (nextFest) add({ id: 'I-FC', m: 'm16', sev: 'opp', t: `${nextFest.n} surge: next 7 days ${sh(nx)} (${pct(dpct(nx, ls))} vs last 7)`,
    ev: [`Festival lift ×${nextFest.l.toFixed(2)} from core.FestivalCalendar (${fdate(nextFest.d)})`, 'Weekday + month seasonality learned from 2 years, 28-day base', `Back-test accuracy ${Q.fc.acc}% (8 weeks)`],
    conf: Q.fc.acc, model: Q.fc.model, impV: nx - ls, act: 'Plan staffing & stock', route: '/m/m16', roles: ['owner', 'branch', 'purchase', 'inventory', 'hr', 'specialist'] });

  const bs = Q.branchStats().filter(b => b.g != null).sort((a, b) => a.g - b.g);
  if (bs.length > 1 && bs[0].g < 0) { const w = bs[0];
    add({ id: 'I-BR-' + w.code, m: 'm02', sev: 'risk', t: `${w.name} declining ${pct(w.g)} vs LY`,
      ev: [`Bills ${pct(dpct(w.c.n, w.l.n))}, ABV ${pct(dpct(w.abv, w.l.n ? w.l.s / w.l.n : 0))}`, `Conversion ${w.conv == null ? '—' : pct(w.conv)} vs ${w.l.f ? pct(w.l.nf / w.l.f) : '—'} LY`, `Footfall ${pct(dpct(w.c.f, w.l.f))}`],
      conf: 81, model: 'driver-decomposition rule r3', impV: w.c.net - w.l.net, act: 'Open branch analytics', route: '/m/m02', roles: ['owner'] }); }

  const so = Q.st.filter(x => x.doc < 10 && x.s30 > 0);
  if (so.length) add({ id: 'I-RO', m: 'm10', sev: 'risk', t: `${so.length} fast movers will stock out within 10 days`,
    ev: [`Days of cover < 10 vs forecast demand ×${Q.fcMult.toFixed(2)}`, `Top: ${so.sort((a, b) => b.s30 - a.s30).slice(0, 3).map(x => x.it.name).join(', ')}`, `Suggested reorder ${sh(sum(Q.st, x => x.need * x.it.rate))} at cost`],
    conf: 86, model: 'replenishment v1.4', impV: sum(so, x => x.need * x.it.mrp), act: 'Review AI reorder', actionKey: 'ai.reorder.execute', route: '/s/m09:transfer', roles: ['purchase', 'inventory', 'owner'] });

  const dead = Q.st.filter(x => x.it.dead && x.q > 0);
  if (dead.length) add({ id: 'I-MD', m: 'm05', sev: 'warn', t: `${sh(deadVal(Q))} in ${dead.length} non-moving styles`,
    ev: [`No sale for 90+ days (oldest ${Math.max(...dead.map(x => x.it.last))} d)`, '30% markdown in a festive week typically clears ~60% (elasticity −1.6)', 'Check margin floor before approving'],
    conf: 78, model: 'markdown-optimiser v0.9', impV: deadVal(Q) * 0.6, act: 'Propose markdown', actionKey: 'pricing.markdown', route: '/s/m09:ageing', roles: ['specialist', 'inventory', 'owner'] });

  if (Q.transfers.length) add({ id: 'I-TR', m: 'm09', sev: 'opp', t: `${Q.transfers.length} inter-branch transfers avoid fresh purchase`,
    ev: ['Destination ≤3 units with sales in last 30 days', 'Source holds the highest stock of the SKU', `Value ${sh(sum(Q.transfers, t => t.Qty * t.CostRate))} at cost`],
    conf: 79, model: 'transfer-balancer v1.1', impV: sum(Q.transfers, t => t.Qty * t.CostRate), act: 'Open transfer planner', route: '/s/m09:transfer', roles: ['inventory', 'branch', 'owner'] });

  for (const a of Q.anomalies.slice(0, 3)) { const b = Q.branches.find(x => x.BranchId === a.branchId);
    add({ id: `I-AN-${a.branchId}-${iso(a.date)}-${a.kind.replace(/\s/g, '')}`, m: 'm16', sev: 'risk', t: `${a.kind} at ${b ? b.Name : a.branchId} on ${fdate(a.date)}`,
      ev: [`Actual ${sh(a.actual)} vs expected ${sh(a.expected)}`, `z-score ${a.z.toFixed(1)} (threshold ±3.2)`, 'Expected = seasonal model with festival factors'],
      conf: 90, model: 'anomaly z-score r2', impV: Math.abs(a.actual - a.expected), act: 'Investigate', route: '/m/m02', roles: ['owner', 'branch'] }); }

  for (const r of Q.risk.filter(x => x.Severity === 'crit').slice(0, 2))
    add({ id: 'I-RK-' + r.EventType.replace(/\W+/g, ''), m: 'm17', sev: 'risk', t: r.EventType, ev: [`Exposure ${sh(+r.Exposure)}`, `Module ${r.ModuleKey}`, `Status ${r.Status}`],
      conf: 92, model: 'pos-anomaly z-score r2', impV: +r.Exposure, act: 'Investigate', route: '/s/m04:exceptions', roles: ['owner', 'branch'] });

  if ((+Q.party.IdleDebtors || 0) > 0) add({ id: 'I-AR', m: 'm12', sev: 'risk', t: `${Q.party.IdleDebtors} dealer accounts idle 90d+ with balance`,
    ev: [`Receivables ${sh(+Q.party.Receivables || 0)}`, `${Q.party.OverLimit || 0} customers above credit limit (${sh(+Q.party.OverLimitValue || 0)})`, 'Collections agent can draft reminders'],
    conf: 83, model: 'credit-risk rule c2', impV: +Q.party.OverLimitValue || 0, act: 'Open receivable ageing', route: '/s/m12:ledger', roles: ['owner', 'accounts'] });

  if ((+Q.cust.ChurnReachable || 0) > 0) add({ id: 'I-WB', m: 'm07', sev: 'opp', t: `Win back ${nf(+Q.cust.ChurnReachable)} lapsing members`,
    ev: ['Churn probability ≥ 0.75 with SMS/WhatsApp consent', `Avg CLV ${sh(+Q.cust.Clv || 0)}`, 'Past win-back campaigns recovered ~9% of targeted members'],
    conf: 74, model: 'churn v1.3', impV: (+Q.cust.ChurnReachable) * 1100 * 0.09, act: 'Plan WhatsApp campaign', actionKey: 'marketing.campaign', route: '/s/m08:planner', roles: ['crm', 'owner'] });

  const neg = Q.promos.filter(p => (p.ActualSales - p.BaselineSales) * p.MarginPct < p.PromoCost);
  if (neg.length) add({ id: 'I-PR', m: 'm06', sev: 'warn', t: `"${neg[0].Name}" earns negative incremental ROI`,
    ev: [`Lift ${pct(dpct(neg[0].ActualSales, neg[0].BaselineSales))}, margin ${pct(+neg[0].MarginPct)}`, `Promo cost ${sh(+neg[0].PromoCost)}`, 'Restrict to aged SKUs or cap discount'],
    conf: 71, model: 'promo-uplift DiD v1', impV: +neg[0].PromoCost * 0.4, act: 'Open promotions', route: '/s/m06:promo', roles: ['specialist', 'owner', 'crm'] });

  const atRisk = Q.emp.filter(e => e.risk > 0.45);
  if (atRisk.length) add({ id: 'I-LB', m: 'm14', sev: 'warn', t: `${atRisk.length} staff show attrition signals`,
    ev: ['Absences + late punches in last 30 days', 'Probation & low salary bands weighted', `${Q.exits} exits in last 90 days`], conf: 68, model: 'attrition rule h1', act: 'Open workforce', route: '/m/m14', roles: ['hr', 'owner', 'branch'] });

  if ((+Q.tax.ItcMismatch || 0) > 0) add({ id: 'I-TX', m: 'm13', sev: 'warn', t: `ITC mismatch ${sh(+Q.tax.ItcMismatch)} across ${Q.tax.ItcSuppliers} suppliers`,
    ev: ['Books vs GSTR-2B', 'Follow up suppliers that have not filed GSTR-1', `Next filing: ${Q.tax.NextFiling || '—'}`], conf: 95, model: 'gst-recon rule t4', impV: +Q.tax.ItcMismatch, act: 'Open tax reconciliation', route: '/s/m13:recon', roles: ['accounts', 'owner'] });

  if (Q.plat) {
    const full = Q.plat.tenants.filter(t => t.lic && t.used / t.lic >= 0.95);
    if (full.length) add({ id: 'I-UP', m: 'm00', sev: 'opp', t: `Upsell: ${full.length} tenants at seat limit`, ev: full.map(t => `${t.Name}: ${t.used}/${t.lic} seats`), conf: 85, model: 'adoption rule p1',
      impV: full.length * 48000, act: 'Propose plan upgrade', actionKey: 'platform.plan.upgrade', route: '/m/m00', roles: ['licensee'] });
    const risky = Q.plat.tenants.filter(t => t.health < 50);
    for (const t of risky.slice(0, 2)) add({ id: 'I-CH-' + t.TenantCode, m: 'm00', sev: 'risk', t: `Churn risk: ${t.Name} (health ${t.health})`,
      ev: [`${t.used}/${t.lic} seats used`, `${t.Logins30} logins in 30 days`, `AMC ${t.AmcStatus}, renewal in ${t.renewDays} d`], conf: 78, model: 'tenant-health v1', impV: +t.AnnualFee, act: 'Open tenant portfolio', route: '/m/m00', roles: ['licensee'] });
  }
  return L.filter(x => x.roles.includes(role));
}

/** Persist (upsert) generated insights so feedback/approval can reference them; returns list with feedback state. */
async function forUser(req, Q) {
  const list = generate(Q, req.user.role);
  if (!req.db || !list.length) return list;
  const scopeKey = `${req.user.role}|${Q.brs.join(',')}`;
  try {
    await db.query(req.db, `
      MERGE dash.DashboardInsight AS t
      USING (SELECT * FROM OPENJSON(@j) WITH (InsightId NVARCHAR(40) '$.id', ModuleKey NVARCHAR(10) '$.m', Severity NVARCHAR(10) '$.sev', Title NVARCHAR(300) '$.t',
             EvidenceJson NVARCHAR(MAX) '$.ev' AS JSON, Confidence INT '$.conf', ModelVersion NVARCHAR(60) '$.model', ImpactValue DECIMAL(18,2) '$.impV',
             ActionLabel NVARCHAR(100) '$.act', ActionKey NVARCHAR(80) '$.actionKey', RoleKeysCsv NVARCHAR(300) '$.rolesCsv', ExpiresAt DATETIME2(0) '$.expires')) AS s
      ON t.InsightId = s.InsightId AND t.ScopeKey = @scope
      WHEN MATCHED THEN UPDATE SET Title=s.Title, EvidenceJson=s.EvidenceJson, Confidence=s.Confidence, ImpactValue=s.ImpactValue, ExpiresAt=s.ExpiresAt
      WHEN NOT MATCHED THEN INSERT(InsightId,ScopeKey,ModuleKey,Severity,Title,EvidenceJson,Confidence,ModelVersion,ImpactValue,ActionLabel,ActionKey,RoleKeysCsv,ExpiresAt,Status)
        VALUES(s.InsightId,@scope,s.ModuleKey,s.Severity,s.Title,s.EvidenceJson,s.Confidence,s.ModelVersion,s.ImpactValue,s.ActionLabel,s.ActionKey,s.RoleKeysCsv,s.ExpiresAt,'Open');`,
    { j: JSON.stringify(list.map(x => ({ ...x, rolesCsv: x.roles.join(','), impV: x.impV ? Math.round(x.impV) : null }))), scope: scopeKey });
    const fb = await db.query(req.db, `SELECT InsightId, MAX(CAST(Useful AS INT)) AS Useful FROM dash.DashboardInsightFeedback WHERE UserId=@u AND CreatedAt >= DATEADD(DAY,-7,SYSUTCDATETIME()) GROUP BY InsightId`, { u: req.user.sub });
    const m = new Map(fb.map(f => [f.InsightId, f.Useful]));
    list.forEach(x => { x.feedback = m.has(x.id) ? (m.get(x.id) ? 'up' : 'down') : null; });
  } catch (e) { console.warn('[insights] persist failed:', e.message); } // eslint-disable-line no-console
  return list;
}

module.exports = { generate, forUser };
