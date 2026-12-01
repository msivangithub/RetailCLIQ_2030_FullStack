import { useMemo, useState } from 'react';
import { fmt, isNumType, stClass } from '../utils/format';
import { download } from '../api/client';
import { useApp } from '../auth/AuthContext';

/** Sortable, filterable, paged grid with totals, heat colouring, pivot, CSV export (audited server-side). */
export default function DataTable({ ds, datasetKey, params, pageSize = 25, onRow, compact, heat, pivot, select, groupBy, maxHeight }) {
  const { can } = useApp();
  const [sort, setSort] = useState({ k: null, d: -1 }); const [q, setQ] = useState(''); const [page, setPage] = useState(0); const [sel, setSel] = useState(new Set());
  let columns = ds.columns || []; let rows = ds.rows || [];
  if (pivot) { // long → wide
    const cols = [...new Set(rows.map(r => r[pivot.col]))]; const m = new Map();
    rows.forEach(r => { const k = String(r[pivot.row]); if (!m.has(k)) m.set(k, { [pivot.row]: r[pivot.row] }); m.get(k)['c_' + r[pivot.col]] = r[pivot.val]; });
    const rc = columns.find(c => c.k === pivot.row) || { k: pivot.row, h: pivot.row, t: 'txt' }; const vc = columns.find(c => c.k === pivot.val) || { t: 'num' };
    columns = [rc, ...cols.map(c => ({ k: 'c_' + c, h: String(c), t: vc.t }))]; rows = [...m.values()];
  }
  if (compact) columns = columns.filter(c => compact.includes(c.k));
  const filtered = useMemo(() => {
    let r = rows; if (q) { const s = q.toLowerCase(); r = r.filter(x => columns.some(c => String(x[c.k] ?? '').toLowerCase().includes(s))); }
    if (sort.k) r = [...r].sort((a, b) => { const x = a[sort.k], y = b[sort.k]; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.d; });
    return r;
  }, [rows, q, sort, columns]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)); const pg = Math.min(page, pages - 1);
  const view = filtered.slice(pg * pageSize, pg * pageSize + pageSize);
  const numCols = columns.filter(c => isNumType(c.t) && !['pct', 'pct2', 'dec'].includes(c.t) && !/rate|pct|score|health|days|age|abv|atv|aov|cover|chk|queue|checkout|lead|visits|z$|^(mrp|rate|costrate|avgrate|w|dir|on|cr|v|lineno|monthno)$/i.test(c.k));
  const heatRange = useMemo(() => { if (!heat) return null; const v = rows.flatMap(r => columns.slice(1).map(c => r[c.k])).filter(x => typeof x === 'number'); return [Math.min(...v), Math.max(...v)]; }, [heat, rows, columns]);
  const cell = (c, r) => {
    const v = r[c.k];
    if (heat && heatRange && typeof v === 'number' && c !== columns[0]) { const t = (v - heatRange[0]) / ((heatRange[1] - heatRange[0]) || 1); return <span className="hm" style={{ background: `rgba(47,111,222,${0.08 + t * 0.6})`, color: t > 0.6 ? '#fff' : undefined }}>{fmt(c.t, v)}</span>; }
    if (heat && typeof v === 'string' && ['Used', 'Idle', 'Off'].includes(v)) return <span className={`pill ${v === 'Used' ? 'p-pos' : v === 'Idle' ? 'p-warn' : 'p-mut'}`}>{v}</span>;
    if (c.t === 'st') return <span className={`pill ${stClass(v)}`}>{v ?? '—'}</span>;
    if (c.t === 'code') return <code style={{ fontSize: 11.5 }}>{v ?? '—'}</code>;
    if (c.t === 'bool') return v ? <span className="up">✓</span> : <span className="note">—</span>;
    return fmt(c.t, v);
  };
  const toggleSel = i => setSel(s => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const groups = groupBy ? [...new Set(view.map(r => r[groupBy]))] : [null];
  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        <input className="ctl" style={{ flex: 1, maxWidth: 280 }} placeholder={`Filter ${filtered.length} rows…`} value={q} onChange={e => { setQ(e.target.value); setPage(0); }} aria-label="Filter rows" />
        <span className="sp" />
        {ds.masked && columns.some(c => c.pii) && <span className="pill p-mut" title="customer.pii.view required">🔒 PII masked</span>}
        {ds.truncated && <span className="pill p-warn">showing first {rows.length} of {ds.total}</span>}
        {select && sel.size > 0 && <button className="btn sm pri" onClick={() => select.onSubmit([...sel].map(i => filtered[i]))}>{select.label} ({sel.size})</button>}
        {datasetKey && (can('dashboard.export') ? <button className="btn sm" onClick={() => download(`/data/${datasetKey}/export${params ? '?' + new URLSearchParams(params) : ''}`, `${datasetKey}.csv`)}>⤓ CSV</button> : <span className="pill p-mut" title="dashboard.export required">🔒 export</span>)}
      </div>
      <div className="tw" style={maxHeight ? { maxHeight } : undefined}>
        <table className={`t ${heat ? 'heat-t' : ''}`}>
          <thead><tr>{select && <th style={{ width: 28 }} />}{columns.map(c => <th key={c.k} className={isNumType(c.t) ? 'r' : ''} onClick={() => setSort(s => ({ k: c.k, d: s.k === c.k ? -s.d : -1 }))} aria-sort={sort.k === c.k ? (sort.d > 0 ? 'ascending' : 'descending') : 'none'}>{c.h}{sort.k === c.k ? (sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>)}</tr></thead>
          <tbody>
            {!view.length && <tr><td colSpan={columns.length + 1} className="empty">No rows for this scope and period</td></tr>}
            {groups.map(g => <FragmentRows key={String(g)} g={g} groupBy={groupBy} cols={columns.length + (select ? 1 : 0)}>
              {view.filter(r => !groupBy || r[groupBy] === g).map(r => { const i = filtered.indexOf(r); return (
                <tr key={i} className={sel.has(i) ? 'sel' : ''} style={onRow ? { cursor: 'pointer' } : undefined} onClick={() => onRow && onRow(r)}>
                  {select && <td onClick={e => { e.stopPropagation(); toggleSel(i); }}><input type="checkbox" checked={sel.has(i)} readOnly aria-label="Select row" /></td>}
                  {columns.map(c => <td key={c.k} className={`${isNumType(c.t) ? 'r num' : ''} ${c.t === 'txt' ? 'ell' : ''}`} title={c.t === 'txt' ? String(r[c.k] ?? '') : undefined}>{cell(c, r)}</td>)}
                </tr>); })}
            </FragmentRows>)}
          </tbody>
          {numCols.length > 0 && filtered.length > 1 && !heat && <tfoot><tr>{select && <td />}{columns.map((c, i) => <td key={c.k} className={isNumType(c.t) ? 'r num' : ''}>{i === 0 ? `Total (${filtered.length})` : numCols.includes(c) ? fmt(c.t, filtered.reduce((s, r) => s + (+r[c.k] || 0), 0)) : ''}</td>)}</tr></tfoot>}
        </table>
      </div>
      {pages > 1 && <div className="pager"><button className="btn sm" disabled={pg === 0} onClick={() => setPage(pg - 1)}>‹</button>Page {pg + 1} / {pages}<button className="btn sm" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>›</button></div>}
    </div>
  );
}
function FragmentRows({ g, groupBy, cols, children }) {
  return <>{groupBy && <tr><td colSpan={cols} style={{ background: 'var(--panel2)', fontWeight: 700 }}>{String(g)}</td></tr>}{children}</>;
}
