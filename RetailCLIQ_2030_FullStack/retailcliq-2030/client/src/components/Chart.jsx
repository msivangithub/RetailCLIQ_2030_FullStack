import { ResponsiveContainer, LineChart, Line, BarChart, Bar, AreaChart, Area, ComposedChart, PieChart, Pie, Cell, ScatterChart, Scatter, XAxis, YAxis, ZAxis, Tooltip, Legend, CartesianGrid, LabelList } from 'recharts';
import { fmt, SERIES } from '../utils/format';

/**
 * Generic chart over a dataset: kinds line · bar · stacked · hbar · pie · scatter · combo · forecast.
 * y: array of field keys, or '*' = every numeric column except x.
 */
export default function Chart({ ds, kind = 'line', x, y, band, label, top, reverse, groupBy, height = 240 }) {
  const cols = ds.columns || []; let rows = [...(ds.rows || [])];
  if (reverse) rows.reverse();
  if (top) rows = rows.slice(0, top);
  const colOf = k => cols.find(c => c.k === k) || { k, h: k, t: 'num' };
  let ys = y === '*' ? cols.filter(c => c.k !== x && c.t !== 'txt' && c.t !== 'date').map(c => c.k) : (y || []);
  if (groupBy) { // long → wide by group
    const groups = [...new Set(rows.map(r => r[groupBy]))]; const m = new Map();
    rows.forEach(r => { const k = r[x]; if (!m.has(k)) m.set(k, { [x]: k }); m.get(k)[r[groupBy]] = r[ys[0]]; });
    rows = [...m.values()]; ys = groups;
  }
  const xt = colOf(x).t; const yt = ys.length ? colOf(ys[0]).t : 'num';
  const xFmt = v => (xt === 'date' ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : String(v).length > 14 ? String(v).slice(0, 13) + '…' : v);
  const yFmt = v => fmt(yt === 'cur0' ? 'cur' : yt, v);
  const tip = <Tooltip formatter={(v, n) => [fmt(colOf(n).t || yt, v), colOf(n).h || n]} labelFormatter={xFmt} contentStyle={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12 }} />;
  const grid = <CartesianGrid stroke="var(--line2)" vertical={false} />;
  const leg = ys.length > 1 ? <Legend formatter={n => colOf(n).h || n} wrapperStyle={{ fontSize: 11.5 }} /> : null;
  const ax = { tick: { fontSize: 11, fill: 'var(--muted)' }, stroke: 'var(--line)' };
  if (!rows.length) return <div className="empty">No data for this scope and period</div>;

  if (kind === 'pie') {
    const data = rows.map(r => ({ name: String(r[x]), value: Math.max(0, +r[ys[0]] || 0) })).filter(d => d.value > 0);
    return <ResponsiveContainer width="100%" height={height}><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="80%" paddingAngle={1}>
      {data.map((_, i) => <Cell key={i} fill={SERIES[i % SERIES.length]} />)}</Pie>{<Tooltip formatter={v => fmt(yt, v)} />}<Legend wrapperStyle={{ fontSize: 11.5 }} /></PieChart></ResponsiveContainer>;
  }
  if (kind === 'scatter') {
    const data = rows.map(r => ({ x: +r[x], y: +r[ys[0]], n: label ? r[label] : '' })).filter(d => isFinite(d.x) && isFinite(d.y));
    return <ResponsiveContainer width="100%" height={height + 40}><ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>{grid}
      <XAxis type="number" dataKey="x" name={colOf(x).h} tickFormatter={v => fmt(xt, v)} {...ax} /><YAxis type="number" dataKey="y" name={colOf(ys[0]).h} tickFormatter={yFmt} {...ax} width={64} /><ZAxis range={[80, 80]} />
      <Tooltip formatter={(v, n) => [n === colOf(x).h ? fmt(xt, v) : fmt(yt, v), n]} />
      <Scatter data={data} fill="var(--s1)"><LabelList dataKey="n" position="top" style={{ fontSize: 10, fill: 'var(--ink2)' }} /></Scatter></ScatterChart></ResponsiveContainer>;
  }
  if (kind === 'hbar') {
    const h = Math.max(height, rows.length * 26 + 30);
    return <ResponsiveContainer width="100%" height={h}><BarChart data={rows} layout="vertical" margin={{ left: 8, right: 30 }}>{grid}
      <XAxis type="number" tickFormatter={yFmt} {...ax} /><YAxis type="category" dataKey={x} width={150} tickFormatter={xFmt} {...ax} />{tip}{leg}
      {ys.map((k, i) => <Bar key={k} dataKey={k} fill={SERIES[i % SERIES.length]} radius={[0, 4, 4, 0]} />)}</BarChart></ResponsiveContainer>;
  }
  if (kind === 'forecast') {
    const data = rows.map(r => ({ ...r, band: band && r[band[0]] != null ? [r[band[0]], r[band[1]]] : null }));
    return <ResponsiveContainer width="100%" height={height + 30}><ComposedChart data={data}>{grid}
      <XAxis dataKey={x} tickFormatter={xFmt} {...ax} minTickGap={24} /><YAxis tickFormatter={yFmt} {...ax} width={64} />{tip}<Legend wrapperStyle={{ fontSize: 11.5 }} formatter={n => (n === 'band' ? '90% interval' : colOf(n).h || n)} />
      {band && <Area dataKey="band" stroke="none" fill="var(--ai)" fillOpacity={0.12} isAnimationActive={false} />}
      {ys.includes('actual') && <Area dataKey="actual" stroke="var(--s1)" fill="var(--s1)" fillOpacity={0.12} strokeWidth={2} dot={false} />}
      {ys.includes('forecast') && <Line dataKey="forecast" stroke="var(--ai)" strokeDasharray="5 4" strokeWidth={2} dot={false} />}
      {ys.includes('ly') && <Line dataKey="ly" stroke="var(--s7)" strokeWidth={1.2} dot={false} />}
      {ys.includes('target') && <Line dataKey="target" stroke="var(--s3)" strokeDasharray="3 3" strokeWidth={1} dot={false} />}
    </ComposedChart></ResponsiveContainer>;
  }
  if (kind === 'combo') {
    return <ResponsiveContainer width="100%" height={height}><ComposedChart data={rows}>{grid}<XAxis dataKey={x} tickFormatter={xFmt} {...ax} minTickGap={20} />
      <YAxis yAxisId="l" tickFormatter={v => fmt(colOf(ys[0]).t, v)} {...ax} width={60} /><YAxis yAxisId="r" orientation="right" tickFormatter={v => fmt(colOf(ys[1]).t, v)} {...ax} width={50} />{tip}{leg}
      <Bar yAxisId="l" dataKey={ys[0]} fill="var(--s1)" radius={[3, 3, 0, 0]} /><Line yAxisId="r" dataKey={ys[1]} stroke="var(--s2)" strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer>;
  }
  const Wrap = kind === 'line' ? LineChart : kind === 'area' ? AreaChart : BarChart;
  return <ResponsiveContainer width="100%" height={height}><Wrap data={rows}>{grid}<XAxis dataKey={x} tickFormatter={xFmt} {...ax} minTickGap={16} /><YAxis tickFormatter={yFmt} {...ax} width={64} />{tip}{leg}
    {ys.map((k, i) => kind === 'line' ? <Line key={k} dataKey={k} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={false} connectNulls />
      : kind === 'area' ? <Area key={k} dataKey={k} stroke={SERIES[i % SERIES.length]} fill={SERIES[i % SERIES.length]} fillOpacity={0.15} />
        : <Bar key={k} dataKey={k} stackId={kind === 'stacked' ? 's' : undefined} fill={SERIES[i % SERIES.length]} radius={kind === 'stacked' ? 0 : [3, 3, 0, 0]} />)}
  </Wrap></ResponsiveContainer>;
}
