'use strict';
/* Datasets computed from the governed snapshot — identical numbers to the KPI cards. */
const { D } = require('./index');
const { sum, avg } = require('../../services/snapshot');
const { addDays, iso, diffDays } = require('../../services/period');
const { cashForecast, evaluate, KPI, ORDER } = require('../kpiRegistry');

const dpct = (a, b) => (b ? a / b - 1 : null);
const fd = d => iso(d);

/* ---------- executive ---------- */
D('sales.forecast', { title: 'Sales vs forecast vs last year', mod: 'm01',
  cols: 'd:Date:date|actual:Actual:cur|forecast:AI forecast:cur|lo:Low (90%):cur|hi:High (90%):cur|ly:Last year:cur|target:Target (LY+15%):cur',
  compute: ({ Q }) => {
    const n = Q.totals.length; const back = 45; const out = [];
    for (let i = n - back; i < n; i++) { const d = Q.F.dates[i]; const ly = Q.totals[i - 364] || 0; out.push({ d: fd(d), actual: Q.totals[i], forecast: null, lo: null, hi: null, ly, target: ly * 1.15 }); }
    if (Q.live && out.length) { const last = out[out.length - 1]; last.forecast = Q.fc.expected ?? null; }
    for (const x of Q.fc.out.slice(1)) { const i = diffDays(Q.F.d0, x.d); const ly = Q.totals[i - 364] || 0; out.push({ d: fd(x.d), actual: null, forecast: x.m, lo: x.lo, hi: x.hi, ly, target: ly * 1.15 }); }
    return out;
  } });
D('pl.summary', { title: 'P&L summary vs last year', mod: 'm01', cols: 'k:Line|v:Current:cur|p:% of sales:pct2|ly:Last year:cur|lyp:LY % sales:pct2|chg:Change:pct',
  compute: ({ Q }) => Q.pl.map((x, i) => ({ k: x.k, v: x.v, p: x.p, ly: Q.plL[i].v, lyp: Q.plL[i].p, chg: dpct(x.v, Q.plL[i].v) })) });
D('pl.budget', { title: 'P&L vs budget & LY', mod: 'm01', cols: 'k:Line|v:Actual:cur|bud:Budget:cur|varB:vs budget:pct|ly:Last year:cur|varL:vs LY:pct',
  compute: ({ Q }) => { const f = Q.tgt && Q.c.net ? Q.tgt / Q.c.net : 1.12; return Q.pl.map((x, i) => { const bud = Q.plL[i].v * 1.12; return { k: x.k, v: x.v, bud, varB: dpct(x.v, bud), ly: Q.plL[i].v, varL: dpct(x.v, Q.plL[i].v), f }; }); } });
D('cash.forecast', { title: '13-week cash forecast', mod: 'm12', cols: 'w:Week:num|inflow:Receipts:cur|out:Payments:cur|bal:Closing balance:cur',
  compute: ({ Q }) => cashForecast(Q) });
D('branch.stats', { title: 'Branch performance', mod: 'm02',
  cols: 'code:Code:code|name:Branch|comparable:Comparable:bool|net:Net sales:cur|ly:LY:cur|g:Growth:pct|tgt:Target:cur|ach:Achievement:pct|psf:Sales / sq.ft:cur0|gm:GM %:pct|contrib:Contribution:cur|conv:Conversion:pct|abv:ABV:cur0|ret:Return %:pct2|shr:Shrinkage %:pct2',
  compute: ({ Q }) => Q.branchStats().map(b => ({ code: b.code, name: b.name, comparable: b.comparable, net: b.c.net, ly: b.l.net, g: b.g, tgt: b.tgt, ach: b.ach, psf: b.psf, gm: b.gm, contrib: b.contrib, conv: b.conv, abv: b.abv, ret: b.ret, shr: b.shr })) });
D('branch.pl', { title: 'Branch P&L (classic)', mod: 'm02',
  compute: ({ Q, req }) => {
    const { aggFacts, plFrom } = require('../../services/snapshot');
    const per = Q.branches.map(b => ({ b, pl: plFrom(aggFacts(Q.F, Q.P.from, Q.P.to, [b.BranchId])) }));
    const cols = ['k:Particulars', ...per.map(x => `b${x.b.BranchId}:${x.b.Name}:cur`), 'tot:Total:cur', 'pct:% sales:pct2'].join('|');
    const rows = Q.pl.map((line, i) => { const r = { k: line.k, tot: line.v, pct: line.p }; per.forEach(x => { r['b' + x.b.BranchId] = x.pl[i].v; }); return r; });
    return { cols, rows };
  } });
D('branch.daily', { title: 'Daily sales by branch', mod: 'm02',
  compute: ({ Q }) => {
    const { seriesOf } = require('../../services/snapshot');
    const days = Math.min(Q.days, 60); const from = addDays(Q.P.to, -(days - 1));
    const per = Q.branches.map(b => ({ b, s: seriesOf(Q.F, [b.BranchId], from, Q.P.to) }));
    const cols = ['d:Date:date', ...per.map(x => `b${x.b.BranchId}:${x.b.Name}:cur`)].join('|');
    return { cols, rows: Array.from({ length: days }, (_, i) => { const r = { d: fd(addDays(from, i)) }; per.forEach(x => { r['b' + x.b.BranchId] = x.s[i]; }); return r; }) };
  } });
D('sales.daily', { title: 'Daily trading summary', mod: 'm03',
  cols: 'd:Date:date|s:Gross sales:cur|r:Returns:cur|net:Net sales:cur|n:Bills:num|abv:ABV:cur0|u:Units:num|f:Footfall:num|conv:Conversion:pct|ly:Net LY:cur',
  compute: ({ Q }) => {
    const { aggFacts } = require('../../services/snapshot'); const out = [];
    for (let d = new Date(Q.P.from); d <= Q.P.to; d = addDays(d, 1)) {
      const c = aggFacts(Q.F, d, d, Q.brs), l = aggFacts(Q.F, addDays(d, -364), addDays(d, -364), Q.brs);
      out.push({ d: fd(d), s: c.s, r: c.r, net: c.net, n: c.n, abv: c.n ? c.s / c.n : null, u: c.u, f: c.f || null, conv: c.f ? c.nf / c.f : null, ly: l.net });
    }
    return out.reverse();
  } });
D('channel.mix', { title: 'Channel mix', mod: 'm03', cols: 'n:Channel|v:Net sales:cur|lv:Net LY:cur|g:Growth:pct|orders:Orders:num|cancelled:Cancelled:num|comm:Commission %:pct|fee:Fee %:pct|settled:Settled:cur',
  compute: ({ Q }) => Q.ch.map(c => ({ ...c, g: dpct(c.v, c.lv) })) });

/* ---------- store ops ---------- */
D('cashier.perf', { title: 'Cashier performance', mod: 'm04',
  cols: 'branch:Branch|ctr:Counter:code|name:Cashier|bills:Bills:num|sales:Sales:cur|atv:ATV:cur0|upt:Units/bill:dec|attach:Add-on %:pct|chk:Checkout (s):num|queue:Queue (s):num|voids:Voids:num|refunds:Refunds:num|ovr:Overrides:num|cashVarAbs:Cash variance:cur0|ach:vs target:pct',
  compute: ({ Q }) => Q.cash.map(c => ({ ...c, branch: (Q.branches.find(b => b.BranchId === c.br) || {}).Name, atv: c.bills ? c.sales / c.bills : null, upt: c.bills ? c.units / c.bills : null, attach: c.bills ? c.addOn / c.bills : null, ach: c.target ? c.sales / c.target : null }))
    .sort((a, b) => b.sales - a.sales) });

/* ---------- merchandising / inventory ---------- */
const itemRow = x => ({ id: x.it.id, code: x.it.code, name: x.it.name, brand: x.it.brand, div: x.it.div, mrp: x.it.mrp, rate: x.it.rate, q: x.q, reserved: x.reserved, s30: x.s30,
  st: x.s30 + x.q ? x.s30 / (x.s30 + x.q) : null, doc: x.doc >= 999 ? null : x.doc, val: x.val, mval: x.mval, age: x.it.age, last: x.it.last, dead: x.it.dead, need: x.need, reorderVal: x.need * x.it.rate });
D('stock.items', { title: 'Item analysis', mod: 'm05',
  cols: 'code:Item code:code|name:Item|brand:Brand|div:Division|mrp:MRP:cur0|rate:Cost:cur0|q:On hand:num|s30:Sold 30d:num|st:Sell-through:pct|doc:Days cover:num|val:Value @cost:cur|age:Age (d):num|last:Days since sale:num|dead:Dead:bool',
  compute: ({ Q, q }) => Q.st.map(itemRow).filter(r => !q.f1 || r.div === q.f1).sort((a, b) => b.s30 * b.mrp - a.s30 * a.mrp) });
D('stock.reorder', { title: 'AI reorder suggestion', mod: 'm10',
  cols: 'code:Item code:code|name:Item|div:Division|q:On hand:num|s30:Sold 30d:num|doc:Days cover:num|need:Suggested qty:num|rate:Cost:cur0|reorderVal:Value:cur',
  compute: ({ Q }) => Q.st.map(itemRow).filter(r => r.need > 0).sort((a, b) => b.reorderVal - a.reorderVal) });
D('stock.stockouts', { title: 'Stock-out SKUs', mod: 'm09', cols: 'code:Item code:code|name:Item|div:Division|q:On hand:num|s30:Sold 30d:num|doc:Days cover:num|need:Suggested qty:num',
  compute: ({ Q }) => Q.st.filter(x => x.q <= 2 && x.s30 > 0).map(itemRow) });
D('stock.dead', { title: 'Dead stock (90d+)', mod: 'm09', cols: 'code:Item code:code|name:Item|div:Division|q:On hand:num|val:Value @cost:cur|mval:Value @MRP:cur|last:Days since sale:num|age:Age (d):num',
  compute: ({ Q }) => Q.st.filter(x => x.it.dead && x.q > 0).map(itemRow).sort((a, b) => b.val - a.val) });
D('division.perf', { title: 'Category performance', mod: 'm05',
  cols: 'div:Division|skus:SKUs:num|s30:Units 30d:num|sales30:Sales 30d @MRP:cur|q:On hand:num|val:Stock @cost:cur|st:Sell-through:pct|doc:Days cover:num|dead:Dead SKUs:num',
  compute: ({ Q }) => { const m = new Map(); for (const x of Q.st) { const k = x.it.div; const o = m.get(k) || { div: k, skus: 0, s30: 0, sales30: 0, q: 0, val: 0, dpd: 0, dead: 0 };
    o.skus++; o.s30 += x.s30; o.sales30 += x.s30 * x.it.mrp; o.q += x.q; o.val += x.val; o.dpd += x.dpd * x.it.rate; o.dead += x.it.dead ? 1 : 0; m.set(k, o); }
    return [...m.values()].map(o => ({ ...o, st: o.s30 + o.q ? o.s30 / (o.s30 + o.q) : null, doc: o.dpd ? o.val / o.dpd : null })).sort((a, b) => b.sales30 - a.sales30); } });
D('stock.ageing', { title: 'Stock ageing', mod: 'm09', cols: 'div:Division|a0:0–30 d:cur|a1:31–60 d:cur|a2:61–90 d:cur|a3:91–180 d:cur|a4:180+ d:cur|tot:Total:cur|nomove:No movement 90d:cur',
  compute: ({ Q }) => { const m = new Map(); for (const x of Q.st) { const o = m.get(x.it.div) || { div: x.it.div, a0: 0, a1: 0, a2: 0, a3: 0, a4: 0, tot: 0, nomove: 0 };
    const a = x.it.age; o[a <= 30 ? 'a0' : a <= 60 ? 'a1' : a <= 90 ? 'a2' : a <= 180 ? 'a3' : 'a4'] += x.val; o.tot += x.val; if (x.it.last > 90) o.nomove += x.val; m.set(x.it.div, o); }
    return [...m.values()]; } });
D('stock.abc', { title: 'ABC (Pareto) classes', mod: 'm05', cols: 'cls:Class|skus:SKUs:num|share:Sales share:pct|val:Stock @cost:cur',
  compute: ({ Q }) => { const L = Q.st.map(x => ({ v: x.s30 * x.it.mrp, val: x.val })).sort((a, b) => b.v - a.v); const t = sum(L, x => x.v) || 1; let c = 0; const g = { A: { skus: 0, v: 0, val: 0 }, B: { skus: 0, v: 0, val: 0 }, C: { skus: 0, v: 0, val: 0 } };
    for (const x of L) { const cls = c / t < 0.8 ? 'A' : c / t < 0.95 ? 'B' : 'C'; c += x.v; g[cls].skus++; g[cls].v += x.v; g[cls].val += x.val; }
    return Object.entries(g).map(([cls, o]) => ({ cls, skus: o.skus, share: o.v / t, val: o.val })); } });
D('stock.priceband', { title: 'Price-band × division coverage', mod: 'm05',
  compute: ({ Q }) => { const bands = [[0, 499], [500, 999], [1000, 1999], [2000, 3999], [4000, 1e9]]; const lbl = b => b[1] > 1e8 ? `₹${b[0]}+` : `₹${b[0]}–${b[1]}`;
    const divs = [...new Set(Q.st.map(x => x.it.div))];
    return { cols: ['band:Price band', ...divs.map((d, i) => `d${i}:${d}:num`)].join('|'),
      rows: bands.map(b => { const r = { band: lbl(b) }; divs.forEach((d, i) => { r['d' + i] = Q.st.filter(x => x.it.div === d && x.it.mrp >= b[0] && x.it.mrp <= b[1] && x.q > 0).length; }); return r; }) }; } });
D('stock.transfers', { title: 'AI transfer candidates', mod: 'm09',
  cols: 'ItemCode:Item code:code|ItemName:Item|from:From|FromQty:From qty:num|to:To|ToQty:To qty:num|ToSold30:To sold 30d:num|Qty:Transfer qty:num|DestCoverDays:Dest. cover (d):dec|value:Value:cur',
  compute: ({ Q }) => { const nm = id => (Q.branches.find(b => b.BranchId === id) || { Name: id }).Name;
    return Q.transfers.map(t => ({ ...t, from: nm(t.FromBranchId), to: nm(t.ToBranchId), value: t.Qty * t.CostRate })); } });

/* ---------- people ---------- */
D('emp.list', { title: 'Employees', mod: 'm14',
  cols: 'code:Emp code:code|name:Name|branch:Branch|dept:Department|desig:Designation|type:Type|sal:Monthly salary:cur0:pay|present:Present (30d):num|late:Late:num|abs:Absent:num|today:Today:st|ot:OT last month:cur0:pay|risk:Attrition risk:pct',
  compute: ({ Q }) => Q.emp.map(e => ({ ...e, branch: (Q.branches.find(b => b.BranchId === e.br) || { Name: 'Head Office' }).Name, today: { P: 'Present', L: 'Late', A: 'Absent', W: 'Week off' }[e.today] || '—' })) });

/* ---------- AI ---------- */
D('ai.insights', { title: 'AI insights', mod: 'm16', cols: 'sev:Severity:st|m:Module:code|t:Insight|conf:Confidence %:num|model:Model|impV:Impact:cur|expires:Expires:date|act:Next action',
  compute: ({ Q }) => (Q.insights || []).map(x => ({ ...x, evidence: x.ev })) });
D('ai.anomalies', { title: 'Statistical anomalies (45 days)', mod: 'm16', cols: 'branch:Branch|date:Date:date|kind:Type|z:z-score:dec|actual:Actual:cur|expected:Expected:cur',
  compute: ({ Q }) => Q.anomalies.map(a => ({ ...a, date: fd(a.date), branch: (Q.branches.find(b => b.BranchId === a.branchId) || {}).Name })) });
D('ai.forecast', { title: 'Forecast explorer (91 days)', mod: 'm16', cols: 'd:Date:date|m:Forecast:cur|lo:Low:cur|hi:High:cur|ly:Last year:cur|fest:Festival',
  compute: ({ Q }) => Q.fc91.out.map(x => { const i = diffDays(Q.F.d0, x.d); const f = Q.festival.find(z => Math.abs(diffDays(z.d, x.d)) <= z.w); return { d: fd(x.d), m: x.m, lo: x.lo, hi: x.hi, ly: Q.totals[i - 364] || 0, fest: f ? f.n : '' }; }),
  extra: true });
D('ai.factors', { title: 'Model factors', mod: 'm16', cols: 'k:Factor|v:Multiplier:dec',
  compute: ({ Q }) => [...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => ({ k: 'Weekday · ' + d, v: Q.fc.WDF[i] })), ...['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => ({ k: 'Month · ' + m, v: Q.fc.MONF[i] }))] });

/* ---------- KPI dictionary (admin) ---------- */
D('adm.kpis', { title: 'KPI dictionary', mod: 'adm',
  cols: 'key:KPI key:code|mod:Module:code|n:Name|u:Unit|f:Formula|r:Refresh|dir:Direction:num|on:On-track:dec|cr:Critical:dec|v:Current value:dec|status:Status:st',
  compute: async ({ Q, req }) => { const { thresholds, allowedKey } = require('../../services/kpiService'); const thr = await thresholds(req);
    return ORDER.map(k => { const d = KPI[k]; const t = thr[k] || {}; const th = t.th || d.th || []; let r = {}; try { r = allowedKey(req, k) ? evaluate(k, Q, thr[k]) : {}; } catch { r = {}; }
      return { key: k, mod: d.mod, n: d.n, u: d.u, f: d.f, r: d.r, dir: t.dir ?? d.dir ?? 0, on: th[0] ?? null, cr: th[1] ?? null, v: r.v ?? null, status: r.status || 'na' }; }); } });

/* ---------- my shift (cashier) ---------- */
D('my.shift', { title: 'My shift', mod: 'shift', cols: 'k:Measure|v:Value',
  compute: ({ Q }) => { const m = Q.my; if (!m) return [];
    return [['Counter', m.CounterCode], ['Opened', new Date(m.OpenedAt).toLocaleTimeString('en-IN')], ['Bills', m.Bills], ['Sales', m.Sales], ['Units', m.Units], ['Voids', m.Voids], ['Refunds', m.Refunds],
      ['Expected cash', m.ExpectedCash], ['Declared cash', m.DeclaredCash ?? 'Not declared'], ['UPI reconciled', m.UpiReconciled ? 'Yes' : 'No'], ['Card batch settled', m.CardBatchSettled ? 'Yes' : 'No']].map(([k, v]) => ({ k, v })); } });

module.exports = {};
