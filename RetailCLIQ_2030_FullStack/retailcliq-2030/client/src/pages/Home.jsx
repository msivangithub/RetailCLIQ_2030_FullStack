import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { api } from '../api/client';
import KpiCard from '../components/KpiCard';
import { KpiDetail } from '../components/KpiGrid';
import Insights from '../components/Insights';
import Approvals from '../components/Approvals';
import DataTable from '../components/DataTable';
import { BlockList, Card } from '../blocks/BlockRenderer';
import { fmt, fdt, sh, pct, STATUS, BASIS } from '../utils/format';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

/** Role home: the same page for every login — content is decided by the server from role, modules and scope. */
export default function Home() {
  const { user, boot } = useApp(); const nav = useNavigate();
  const { data, loading, error } = useApi('/dashboard/home');
  const [mode, setMode] = useState(null); const [open, setOpen] = useState(null);
  const [modDef, setModDef] = useState(null);
  useEffect(() => { if (data && !mode) setMode(data.layout?.mode || 'cards'); }, [data, mode]);
  const firstMod = boot.nav.flatMap(g => g.modules || [])[0];
  useEffect(() => { if (mode === 'analytics' && firstMod && !modDef) api(`/dashboard/modules/${firstMod.key}`).then(setModDef).catch(() => {}); }, [mode, firstMod, modDef]);
  if (loading && !data) return <div className="grid g12"><div className="skel c12" style={{ height: 80 }} /><div className="skel c12" style={{ height: 300 }} /></div>;
  if (error) return <div className="err">{error.message}</div>;
  const crit = data.kpis.filter(k => k.status === 'crit'); const risks = data.insights.filter(x => x.sev === 'risk');
  return (
    <div className="grid g12">
      <section className="c12 mh" style={{ gridColumn: 'span 12' }}>
        <div className="mid">{user.lvl}</div>
        <div style={{ flex: 1 }}><h2>{greet()}, {user.name.split(' ')[0]}</h2><p>{user.title || user.fam} · {boot.tenant ? boot.tenant.name : 'Platform portfolio'} · {data.period?.label} · {data.scope?.all ? 'all branches' : data.scope?.branches.map(b => b.name).join(', ')}</p></div>
        <div className="vm" role="tablist">{[['cards', '▦ Cards'], ['grid', '☰ Grid'], ['analytics', '◔ Analytics']].map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
        <button className="btn sm" onClick={() => nav('/s/ws:settings')}>Customize</button>
      </section>

      <section className="c12 ai-brief" style={{ gridColumn: 'span 12' }}>
        <div className="orb">AI</div>
        <div><h3>Today's brief</h3><p>
          {data.kpis.length} KPIs in your view: {data.kpis.filter(k => k.status === 'ok').length} on track, {data.kpis.filter(k => k.status === 'warn').length} to watch, {crit.length} critical{crit.length ? ` (${crit.slice(0, 3).map(k => k.name).join(', ')})` : ''}.
          {risks.length ? ` ${risks.length} AI risk signal${risks.length > 1 ? 's' : ''} — top: “${risks[0].t}”.` : ' No AI risk signals in your scope.'}
          {data.approvals.length ? ` ${data.approvals.length} decision${data.approvals.length > 1 ? 's' : ''} waiting for you.` : ''}
        </p></div>
      </section>

      {data.myWork.length > 0 && <section className="c12 work" style={{ gridColumn: 'span 12' }}>
        {data.myWork.map((w, i) => <div key={i} className="wk" role="button" tabIndex={0} onClick={() => nav(w.route)} onKeyDown={e => e.key === 'Enter' && nav(w.route)}>
          <div className="ic" style={{ background: w.sev === 'crit' ? 'var(--negBg)' : 'var(--warnBg)', color: w.sev === 'crit' ? 'var(--neg)' : 'var(--warn)' }}>{w.sev === 'crit' ? '!' : '•'}</div>
          <div><b>{w.t}</b><small>{w.sub}</small></div></div>)}
      </section>}

      {mode === 'cards' && <>
        <section className="c12" style={{ gridColumn: 'span 12' }}><div className="kgrid">{data.kpis.map(k => <KpiCard key={k.key} k={k} onOpen={setOpen} />)}</div></section>
        {data.platform && <Card title="Tenant portfolio" span={12}><DataTable ds={{ columns: [{ k: 'name', h: 'Tenant' }, { k: 'health', h: 'Health', t: 'num' }, { k: 'used', h: 'Seats used', t: 'num' }, { k: 'lic', h: 'Seats', t: 'num' }, { k: 'fee', h: 'ARR', t: 'cur0' }, { k: 'g', h: 'GMV growth', t: 'pct' }, { k: 'renewDays', h: 'Days to renewal', t: 'num' }, { k: 'amc', h: 'AMC', t: 'st' }], rows: data.platform.tenants }} pageSize={10} /></Card>}
        <Card title="AI risks & opportunities" span={7} act={<span className="pill p-ai">AI</span>}><Insights items={data.insights} /></Card>
        {boot.tenant && user.role !== 'cashier' && <Card title="Decisions awaiting you" span={5} act={<button className="btn sm ghost" onClick={() => nav('/s/ws:approvals')}>All →</button>}><Approvals compact /></Card>}
        {data.exceptions.length > 0 && <Card title="Exceptions" span={6}><div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{data.exceptions.slice(0, 8).map((x, i) => <div key={i} className="row" style={{ padding: '6px 10px', border: '1px solid var(--line)', borderRadius: 8, cursor: 'pointer' }} onClick={() => nav(x.route)}><span className={`st ${x.sev}`}>{x.sev === 'crit' ? '✕' : x.sev === 'warn' ? '▲' : '●'}</span><span style={{ flex: 1 }}>{x.t}</span><span className="pill p-mut">{x.m}</span></div>)}</div></Card>}
        {data.activity.length > 0 && <Card title="Recent activity (audit)" span={data.exceptions.length ? 6 : 12}><div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{data.activity.map((a, i) => <div key={i} className="row note"><b style={{ color: 'var(--ink)' }}>{a.EventType}</b><span>{a.UserName}</span><span className="ell">{a.EntityRef}</span><span className="sp" /><span>{fdt(a.CreatedAt)}</span></div>)}</div></Card>}
        {user.role === 'cashier' && <section className="c12" style={{ gridColumn: 'span 12' }}><BlockList blocks={[{ type: 'table', title: 'My shift', dataset: 'my.shift', span: 12 }]} /></section>}
        <Card title="Quick access" span={12}><div className="row">{boot.nav.flatMap(g => g.modules || []).map(m => <button key={m.key} className="btn" onClick={() => nav(m.route)}>{m.icon} {m.name}</button>)}</div></Card>
      </>}

      {mode === 'grid' && <Card title="My KPIs — grid" span={12}>
        <DataTable ds={{ columns: [{ k: 'key', h: 'KPI key', t: 'code' }, { k: 'name', h: 'KPI' }, { k: 'value', h: 'Value' }, { k: 'cmpv', h: 'Comparison' }, { k: 'chg', h: 'Change' }, { k: 'basisT', h: 'Basis' }, { k: 'tgtv', h: 'Target' }, { k: 'statusT', h: 'Status', t: 'st' }, { k: 'formula', h: 'Formula' }, { k: 'refresh', h: 'Refresh' }],
          rows: data.kpis.map(k => ({ ...k, value: fmt(k.unit, k.v), cmpv: k.cmp == null ? '—' : fmt(k.unit, k.cmp), chg: k.cmp && typeof k.v === 'number' ? pct(k.v / k.cmp - 1) : '—', basisT: k.cmp != null ? BASIS[k.basis || 'ly'] : '', tgtv: k.tgt ? fmt(k.unit, k.tgt) : '—', statusT: (STATUS[k.status] || STATUS.na)[1] })) }}
          onRow={r => setOpen(r.key)} pageSize={30} /></Card>}

      {mode === 'analytics' && (modDef ? <section className="c12" style={{ gridColumn: 'span 12' }}><div className="note" style={{ marginBottom: 8 }}>Analytics from {modDef.name} — open any module for its full analytics view.</div><BlockList blocks={[...modDef.cards.filter(b => b.type === 'chart'), ...modDef.analytics]} /></section>
        : <Card span={12}>{firstMod ? <div className="skel" /> : <div className="empty">Analytics are available in your shift view.</div>}</Card>)}
      {data.trend?.length > 0 && mode !== 'analytics' && <Card title="Gross sales · last 14 days" span={12} sub={sh(data.trend.reduce((s, x) => s + x.v, 0))}><MiniBars data={data.trend} /></Card>}
      {open && <KpiDetail k={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
function MiniBars({ data }) { const mx = Math.max(...data.map(d => d.v)) || 1; return <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 70 }}>{data.map((d, i) => <div key={i} title={sh(d.v)} style={{ flex: 1, height: `${(d.v / mx) * 100}%`, background: i === data.length - 1 ? 'var(--brand)' : 'var(--s1)', borderRadius: '3px 3px 0 0', opacity: 0.85 }} />)}</div>; }
