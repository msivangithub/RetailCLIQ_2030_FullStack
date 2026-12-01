'use strict';
/**
 * Explainable demand forecast (model id: forecast-seasonal-fest v2.1)
 *  expected(d) = base × weekday(d) × month(d) × festival(d) × (1+g)^(h/365)
 *  - weekday factors learned from the last 12 weeks
 *  - month factors learned from the last 2 years
 *  - festival lift from the tenant festival calendar (core.FestivalCalendar)
 *  - base = 28-day de-seasonalised mean; g = YoY growth of that base
 *  - prediction band = ±1.65 σ of residuals (≈ 90 %), widening with horizon
 */
const { addDays } = require('./period');

function festFactor(d, fest) {
  let f = 1;
  for (const x of fest) {
    const z = (d - addDays(x.d, -2)) / 86400000 / x.w;
    if (Math.abs(z) < 6) f += x.l * Math.exp(-z * z / 2);
  }
  return f;
}

function learnFactors(dates, totals, fest) {
  const n = totals.length;
  const wd = Array(7).fill(0), wc = Array(7).fill(0);
  for (let i = Math.max(3, n - 85); i < n - 4; i++) {
    const win = totals.slice(i - 3, i + 4); const m = win.reduce((a, b) => a + b, 0) / 7;
    if (m > 0) { const k = dates[i].getDay(); wd[k] += totals[i] / festFactor(dates[i], fest) / (m / festFactor(dates[i], fest)); wc[k]++; }
  }
  let WDF = wd.map((v, i) => (wc[i] ? v / wc[i] : 1));
  const wavg = WDF.reduce((a, b) => a + b, 0) / 7; WDF = WDF.map(v => v / wavg);
  const ms = Array(12).fill(0), mc = Array(12).fill(0);
  for (let i = 0; i < n - 1; i++) { const d = dates[i]; const v = totals[i] / WDF[d.getDay()] / festFactor(d, fest); if (v > 0) { ms[d.getMonth()] += v; mc[d.getMonth()]++; } }
  let MONF = ms.map((v, i) => (mc[i] ? v / mc[i] : 0));
  const known = MONF.filter(v => v > 0); const mavg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  MONF = MONF.map(v => (v > 0 ? v / mavg : 1));
  return { WDF, MONF };
}

/**
 * @param {Date[]} dates  ascending, last element = today
 * @param {number[]} totals daily totals (today is partial)
 * @param {{d:Date,l:number,w:number}[]} fest
 * @param {number} H horizon days
 * @param {number} todayFrac share of today's trading elapsed
 */
function forecast(dates, totals, fest, H = 30, todayFrac = 1) {
  const n = totals.length;
  if (n < 120) return { base: 0, g: 0, sd: 0.2, acc: 0, out: [], model: 'forecast-seasonal-fest v2.1', insufficient: true };
  const { WDF, MONF } = learnFactors(dates, totals, fest);
  const exp = i => WDF[dates[i].getDay()] * MONF[dates[i].getMonth()] * festFactor(dates[i], fest);
  const end = n - 2; // yesterday = last complete day
  const des = []; for (let i = end - 27; i <= end; i++) des.push(totals[i] / exp(i));
  const base = des.reduce((a, b) => a + b, 0) / des.length;
  let lyA = 0, lyN = 0;
  for (let i = end - 27 - 364; i <= end - 364; i++) if (i >= 0 && totals[i] > 0) { lyA += totals[i] / exp(i); lyN++; }
  const g = lyN ? base / (lyA / lyN) - 1 : 0;
  const res = []; for (let i = end - 55; i <= end; i++) if (i >= 0) res.push(totals[i] / (base * exp(i)) - 1);
  const sd = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / Math.max(1, res.length));
  const out = [];
  for (let h = 0; h < H; h++) {
    const d = addDays(dates[n - 1], h);
    const e = WDF[d.getDay()] * MONF[d.getMonth()] * festFactor(d, fest);
    let m = base * e * Math.pow(1 + g, h / 365);
    if (h === 0) m = Math.max(m * todayFrac, totals[n - 1]);   // today: at least what is already sold
    const w = 1.65 * sd * Math.sqrt(1 + h / 20);
    out.push({ d, m, lo: Math.max(0, m * (1 - w)), hi: m * (1 + w) });
  }
  return { base, g, sd, acc: Math.max(0, Math.round((1 - sd) * 100)), out, WDF, MONF, model: 'forecast-seasonal-fest v2.1', expected: exp };
}

/** z-score anomalies of de-seasonalised sales / return ratio over the last `win` days. */
function anomalies(dates, perBranch, fest, factors, win = 45) {
  const out = [];
  const n = dates.length;
  for (const [branchId, rows] of perBranch) {
    const ratios = [];
    for (let i = Math.max(0, n - 1 - win - 60); i < n - 1; i++) {
      const d = dates[i]; const r = rows[i]; if (!r || !r.s) continue;
      const e = factors.WDF[d.getDay()] * factors.MONF[d.getMonth()] * festFactor(d, fest);
      ratios.push({ i, v: r.s / e, rr: r.r / r.s, s: r.s, ret: r.r });
    }
    const hist = ratios.slice(0, Math.max(10, ratios.length - win));
    const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    const m = mean(hist.map(x => x.v)); const sd = Math.sqrt(mean(hist.map(x => (x.v - m) ** 2)));
    const mr = mean(ratios.map(x => x.rr)); const sdr = Math.sqrt(mean(ratios.map(x => (x.rr - mr) ** 2)));
    for (const x of ratios.slice(-win)) {
      const z = sd ? (x.v - m) / sd : 0, zr = sdr ? (x.rr - mr) / sdr : 0;
      if (z < -3.2) out.push({ branchId, date: dates[x.i], kind: 'Sales drop', z, actual: x.s, expected: m * (x.s / x.v) });
      if (zr > 3) out.push({ branchId, date: dates[x.i], kind: 'Returns spike', z: zr, actual: x.ret, expected: mr * x.s });
    }
  }
  return out.sort((a, b) => b.date - a.date);
}

module.exports = { forecast, anomalies, festFactor, learnFactors };
