import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { useApp } from '../auth/AuthContext';
import KpiGrid from '../components/KpiGrid';
import { BlockList } from '../blocks/BlockRenderer';

/** Module page — three views of the same governed data: Cards · Grid · Analytics (+ drill-down screens). */
export default function ModulePage() {
  const { boot } = useApp();
  const { key } = useParams(); const nav = useNavigate(); const [sp, setSp] = useSearchParams();
  const { data: m, loading, error } = useApi(`/dashboard/modules/${key}`);
  const view = sp.get('view') || 'cards'; const [grid, setGrid] = useState(0);
  useEffect(() => setGrid(0), [key]);
  if (loading && !m) return <div className="skel" style={{ height: 300 }} />;
  if (error) return <div className="err">{error.status === 403 ? `🔒 ${error.message}` : error.message}</div>;
  return (
    <div>
      <div className="mh"><div className="mid">{m.key.slice(1)}</div><div style={{ flex: 1 }}><h2>{m.icon} {m.name}</h2><p>{m.desc}</p></div>
        <div className="vm" role="tablist">{[['cards', '▦ Cards'], ['grid', '☰ Grid'], ['analytics', '◔ Analytics']].map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setSp({ view: k })}>{l}</button>)}</div></div>
      {!boot.tenant && m.key !== 'm00' && <div className="ai-brief" style={{ marginBottom: 12 }}><div className="orb">i</div><div><h3>Open a tenant</h3><p>This module shows tenant data. Choose a company in the top bar — licensee access to tenant data is audited.</p></div></div>}
      {m.screens.length > 0 && <div className="subnav">{m.screens.map(s => <button key={s.id} onClick={() => nav(`/s/${s.id}`)}>{s.title}{s.classic && <span className="tag">classic</span>}</button>)}</div>}
      {view === 'cards' && <><KpiGrid keys={m.kpis} /><div style={{ height: 14 }} /><BlockList blocks={m.cards} /></>}
      {view === 'grid' && <><div className="tabs">{m.grids.map((g, i) => <button key={g} className={grid === i ? 'on' : ''} onClick={() => setGrid(i)}>{g}</button>)}</div>
        <BlockList key={m.grids[grid]} blocks={[{ type: 'table', dataset: m.grids[grid], span: 12 }]} /></>}
      {view === 'analytics' && <BlockList blocks={m.analytics} />}
    </div>
  );
}
