'use strict';
/**
 * Period handling. All comparisons use the SAME ELAPSED TIME:
 *  - prior period  = same number of days immediately before
 *  - last year     = same dates shifted 364 days (keeps weekdays aligned)
 *  - when the period ends today (live), today's comparison day is pro-rated
 *    by the share of the trading day elapsed (10:00–21:00).
 */
const DAY = 86400000;
const PERIODS = { today: 'Today', yday: 'Yesterday', week: 'This Week', month: 'This Month', quarter: 'This Quarter', fy: 'This FY', l30: 'Last 30 Days', custom: 'Custom' };

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseIso = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const diffDays = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);

function tradingFraction(now = new Date()) {
  const min = now.getHours() * 60 + now.getMinutes();
  if (min < 600) return 0.05;
  if (min > 1260) return 1;
  return (min - 600) / 660;
}

function parsePeriod(q = {}, fyStartMonth = 4, now = new Date()) {
  const today = startOfDay(now);
  const key = PERIODS[q.period] ? q.period : 'l30';
  let from = today, to = today;
  if (key === 'yday') from = to = addDays(today, -1);
  else if (key === 'week') from = addDays(today, -((today.getDay() + 6) % 7));
  else if (key === 'month') from = new Date(today.getFullYear(), today.getMonth(), 1);
  else if (key === 'quarter') {
    const m0 = fyStartMonth - 1;
    const rel = (today.getMonth() - m0 + 12) % 12;
    from = new Date(today.getFullYear(), today.getMonth() - (rel % 3), 1);
  } else if (key === 'fy') {
    const y = today.getMonth() + 1 >= fyStartMonth ? today.getFullYear() : today.getFullYear() - 1;
    from = new Date(y, fyStartMonth - 1, 1);
  } else if (key === 'l30') from = addDays(today, -29);
  else if (key === 'custom') {
    from = q.from ? parseIso(q.from) : addDays(today, -29);
    to = q.to ? parseIso(q.to) : today;
    if (to > today) to = today;
    if (from > to) from = to;
    const minFrom = addDays(today, -365);            // history cap: comparisons need LY data
    if (from < minFrom) from = minFrom;
  }
  const days = diffDays(from, to) + 1;
  const live = diffDays(to, today) === 0;
  return { key, label: PERIODS[key], from, to, days, live, today, fraction: tradingFraction(now),
    prev: { from: addDays(from, -days), to: addDays(to, -days) },
    ly: { from: addDays(from, -364), to: addDays(to, -364) } };
}

module.exports = { parsePeriod, PERIODS, addDays, iso, parseIso, diffDays, startOfDay, tradingFraction, DAY };
