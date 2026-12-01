import { useState } from 'react';
import KpiCard from './KpiCard';
import Modal from './Modal';
import { useApi } from '../hooks/useApi';
import { fmt, STATUS, BASIS } from '../utils/format';

/** KPI drill-down: definition, comparison basis, thresholds and branch breakdown (each branch evaluated on the server). */
export function KpiDetail({ k, onClose }) {
  const { data, loading, error } = useApi(`/dashboard/kpis/${k}`);
  const x = data?.kpi;
  return (
    <Modal title={x ? `${x.name} · ${x.key}` : k} onClose={onClose} wide>
      {loading && <div className="skel" />}{error && <div className="err">{error.message}</div>}
      {x && <>
        <div className="grid g12">
          <div className="c4"><KpiCard k={x} /></div>
          <div className="c8"><div className="info">
            <div><span>Formula (v{x.ver})</span><b style={{ whiteSpace: 'normal' }}>{x.formula}</b></div>
            <div><span>Unit</span><b>{x.unit}</b></div><div><span>Refresh</span><b>{x.refresh}</b></div>
            <div><span>Comparison</span><b>{BASIS[x.basis || 'ly']}</b></div><div><span>Direction</span><b>{x.dir > 0 ? 'Higher is better' : x.dir < 0 ? 'Lower is better' : 'Neutral'}</b></div>
            {x.th && <div><span>Thresholds</span><b>on-track {fmt(x.unit, x.th[0])} · critical {fmt(x.unit, x.th[1])}</b></div>}
            <div><span>Period</span><b>{data.period?.label}</b></div><div><span>Scope</span><b>{data.scope?.all ? 'All branches' : data.scope?.branches.map(b => b.name).join(', ')}</b></div>
          </div></div>
        </div>
        {data.branches.length > 0 && <><h4 style={{ margin: '14px 0 6px' }}>By branch</h4>
          <div className="tw"><table className="t"><thead><tr><th>Branch</th><th className="r">Value</th><th className="r">Comparison</th><th>Status</th><th style={{ width: '40%' }} /></tr></thead><tbody>
            {(() => { const mx = Math.max(...data.branches.map(b => Math.abs(+b.v || 0))) || 1; return data.branches.map(b => { const s = STATUS[b.status] || STATUS.na; return (
              <tr key={b.code}><td>{b.branch}</td><td className="r num">{fmt(x.unit, b.v)}</td><td className="r num">{fmt(x.unit, b.cmp)}</td><td><span className={`st ${s[0]}`}>{s[1]}</span></td>
                <td><div className="bar-in"><i style={{ width: `${Math.abs(+b.v || 0) / mx * 100}%`, background: s[0] === 'crit' ? 'var(--neg)' : s[0] === 'warn' ? 'var(--warn)' : 'var(--s1)' }} /></div></td></tr>); }); })()}
          </tbody></table></div></>}
      </>}
    </Modal>
  );
}

export default function KpiGrid({ keys }) {
  const { data, loading, error } = useApi('/dashboard/kpis', keys ? { keys: keys.join(',') } : undefined);
  const [open, setOpen] = useState(null);
  if (loading && !data) return <div className="kgrid">{(keys || [1, 2, 3, 4]).slice(0, 8).map((_, i) => <div className="skel" key={i} />)}</div>;
  if (error) return <div className="err">{error.message}</div>;
  return <><div className="kgrid">{data.kpis.map(k => <KpiCard key={k.key} k={k} onOpen={setOpen} />)}</div>{open && <KpiDetail k={open} onClose={() => setOpen(null)} />}</>;
}
export { KpiCard };
