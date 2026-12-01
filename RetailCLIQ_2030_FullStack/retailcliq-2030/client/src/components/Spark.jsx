/** Tiny inline sparkline (SVG, no chart library) for KPI cards. */
export default function Spark({ data, color = 'var(--s1)', w = 84, h = 24 }) {
  const v = (data || []).filter(x => x != null && isFinite(x)); if (v.length < 3) return null;
  const mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - 2 - ((x - mn) / r) * (h - 4)}`).join(' ');
  return <svg className="spk" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" /></svg>;
}
