import { useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { BlockList } from '../blocks/BlockRenderer';

/** Drill-down / classic / admin screen rendered from its server definition. */
export default function ScreenPage() {
  const { id } = useParams(); const nav = useNavigate();
  const { data: s, loading, error } = useApi(`/dashboard/screens/${encodeURIComponent(id)}`);
  if (loading && !s) return <div className="skel" style={{ height: 300 }} />;
  if (error) return <div className="err">{error.status === 403 ? `🔒 ${error.message}` : error.message}</div>;
  return (
    <div>
      <div className="crumbs">{s.module ? <><a onClick={() => nav(`/m/${s.module.key}`)}>{s.module.name}</a> › </> : null}{s.title}</div>
      <div className="mh"><div className="mid">{s.mod === 'adm' ? '⚙' : s.mod === 'ws' ? '★' : s.mod.slice(1)}</div><div style={{ flex: 1 }}><h2>{s.title}</h2><p>{s.desc}</p></div>{s.classic && <span className="pill p-info">Classic MyAccounts</span>}</div>
      {s.siblings.length > 1 && <div className="subnav">{s.siblings.map(x => <button key={x.id} className={x.id === s.id ? 'on' : ''} onClick={() => nav(`/s/${x.id}`)}>{x.title}</button>)}</div>}
      <BlockList key={s.id} blocks={s.blocks} />
    </div>
  );
}
