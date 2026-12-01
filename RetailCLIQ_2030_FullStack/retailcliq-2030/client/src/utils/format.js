/* Indian-locale number formatting shared by cards, tables and charts. */
const inrF = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const nf = (v, d = 0) => (v == null || Number.isNaN(+v) ? '—' : (+v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const inr = v => (v == null || Number.isNaN(+v) ? '—' : `₹${inrF.format(Math.round(+v))}`);
export function sh(v) {
  if (v == null || Number.isNaN(+v)) return '—';
  const a = Math.abs(v); const s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)} K`;
  return `${s}₹${Math.round(a)}`;
}
export const pct = (v, d = 1) => (v == null || Number.isNaN(+v) ? '—' : `${(v * 100).toFixed(d)}%`);
export const fdate = v => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(+d) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
export const fdt = v => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(+d) ? String(v) : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };

/** Format a value by column/KPI unit type. */
export function fmt(t, v) {
  if (v == null || v === '') return '—';
  switch (t) {
    case 'cur': return sh(v);
    case 'cur0': return inr(v);
    case 'num': return nf(v);
    case 'dec': return nf(v, 2);
    case 'pct': return pct(v);
    case 'pct2': return pct(v, 2);
    case 'x': return `${nf(v, 2)}×`;
    case 'days': return `${nf(v, v < 10 ? 1 : 0)} d`;
    case 'sec': return `${nf(v)} s`;
    case 'score': return `${nf(v)}/100`;
    case 'csat': return `${nf(v, 1)} / 5`;
    case 'date': return fdate(v);
    case 'dt': return fdt(v);
    case 'bool': return v ? '✓' : '—';
    default: return typeof v === 'number' ? nf(v, Number.isInteger(v) ? 0 : 2) : String(v);
  }
}
export const isNumType = t => ['cur', 'cur0', 'num', 'dec', 'pct', 'pct2', 'x', 'days', 'sec', 'score', 'csat'].includes(t);

export const STATUS = { ok: ['ok', '✓ On track'], warn: ['warn', '▲ Watch'], crit: ['crit', '✕ Critical'], info: ['info', '● Monitor'], na: ['na', '○ No data'] };
export const BASIS = { ly: 'vs LY (same elapsed time)', pp: 'vs prior period', tgt: 'vs target', bm: 'vs benchmark', lm: 'vs last month' };
export const SERIES = ['#2f6fde', '#f7931e', '#14915a', '#8b5cf6', '#e0457b', '#0ea5a4', '#64748b', '#c98a00', '#d23f3f', '#7c4dff'];

/** Status pill colour for free-text status values in grids. */
export function stClass(v) {
  const s = String(v || '').toLowerCase();
  if (/(crit|fail|overdue|breach|absent|expired|lapsed|high|variance|rto|cancel|reject|exception|off$)/.test(s)) return 'p-neg';
  if (/(warn|due|late|pending|open|partial|medium|watch|expiring|idle|processing|in progress|under)/.test(s)) return 'p-warn';
  if (/(ok|done|closed|delivered|matched|present|active|executed|approved|resolved|generated|used|low|sent|logged|posted|completed|on track)/.test(s)) return 'p-pos';
  return 'p-mut';
}
