import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../auth/AuthContext';
import { api } from '../api/client';
import Modal from '../components/Modal';
import KpiCard from '../components/KpiCard';

const PERIOD_ORDER = ['today', 'yday', 'week', 'month', 'quarter', 'fy', 'l30', 'custom'];
const initials = n => String(n || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();

/* ---------------- sidebar (server-filtered navigation) ---------------- */
function Sidebar({ open, onNavigate }) {
  const { boot, user } = useApp(); const loc = useLocation(); const nav = useNavigate();
  const [q, setQ] = useState(''); const [exp, setExp] = useState(() => new Set());
  const go = r => { nav(r); onNavigate && onNavigate(); };
  const match = t => !q || t.toLowerCase().includes(q.toLowerCase());
  const active = r => loc.pathname === r || (r !== '/' && loc.pathname.startsWith(r));
  useEffect(() => { const m = loc.pathname.match(/^\/(?:m\/(m\d\d)|s\/(m\d\d))/); const k = m && (m[1] || m[2]); if (k) setExp(s => new Set([...s, k])); }, [loc.pathname]);
  const toggle = k => setExp(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  return (
    <aside className={`side ${open ? 'open' : ''}`} aria-label="Main navigation">
      <div className="brandbar"><div className="logo">R</div><div><b>RetailCLIQ 2030</b><small>Intelligence Hub</small></div></div>
      <div className="ctx"><b>{user.tname}</b>{user.fam} · {user.lvl}<br /><span style={{ color: '#8fa0bf' }}>{user.scope?.branches ? `Scope: ${user.scope.branches.join(', ')}${user.scope.counter ? ' · ' + user.scope.counter : ''}` : 'Scope: all branches'}</span></div>
      <input className="navsearch" placeholder="Search menu…  (modules, screens)" value={q} onChange={e => setQ(e.target.value)} aria-label="Search menu" />
      <nav className="nav">
        {boot.nav.map(g => {
          if (g.items) {
            const items = g.items.filter(i => match(i.title)); if (!items.length) return null;
            return <div key={g.group}><h6>{g.group}</h6>{items.map(i => <button key={i.id} className={active(i.route) ? 'on' : ''} onClick={() => go(i.route)}>{i.title}</button>)}</div>;
          }
          const mods = g.modules.map(m => ({ ...m, screens: m.screens.filter(s => match(s.title) || match(m.name)) })).filter(m => match(m.name) || m.screens.length);
          if (!mods.length) return null;
          return <div key={g.group}><h6>{g.group}</h6>{mods.map(m => {
            const open = exp.has(m.key) || !!q;
            return <div key={m.key}>
              <button className={`tw-btn ${active(m.route) ? 'on' : ''} ${open ? 'open' : ''}`} onClick={() => { go(m.route); toggle(m.key); }} aria-expanded={open}>
                <span className="mid-s">{m.key.slice(1)}</span><span>{m.name}</span><span className="car">▸</span></button>
              <div className={`sub ${open ? '' : 'closed'}`}>{m.screens.map(s => <button key={s.id} className={`scr ${active('/s/' + s.id) ? 'on' : ''}`} onClick={() => go('/s/' + s.id)}>{s.title}{s.classic && <span className="tag">classic</span>}</button>)}</div>
            </div>;
          })}</div>;
        })}
      </nav>
      <div className="side-foot">Data scope enforced by the API · {user.roles?.join(', ')}</div>
    </aside>
  );
}

/* ---------------- Ask CLIQ AI ---------------- */
function AskModal({ onClose }) {
  const [q, setQ] = useState(''); const [hist, setHist] = useState([]); const [busy, setBusy] = useState(false);
  const ask = async (text) => {
    const t = (text || q).trim(); if (!t) return; setBusy(true);
    try { const r = await api('/dashboard/ask', { method: 'POST', body: { q: t } }); setHist(h => [{ q: t, ...r }, ...h]); setQ(''); }
    catch (e) { setHist(h => [{ q: t, answer: e.message, kpis: [] }, ...h]); } finally { setBusy(false); }
  };
  const chips = ['How are net sales vs last year?', 'What is my gross margin?', 'How many stock-outs?', 'Receivables and DSO', 'Attendance compliance', 'Forecast next 30 days'];
  return (
    <Modal onClose={onClose} title={<input autoFocus placeholder="Ask CLIQ AI about your KPIs…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && ask()} />} actions={<button className="btn ai sm" onClick={() => ask()} disabled={busy}>{busy ? <span className="spin" /> : 'Ask'}</button>}>
      <div className="ai-chips" style={{ marginTop: 0, marginBottom: 10 }}>{chips.map(c => <button key={c} onClick={() => ask(c)}>{c}</button>)}</div>
      {hist.map((h, i) => <div className="ask-a" key={i}><div className="q">{h.q}</div><div style={{ whiteSpace: 'pre-wrap' }}>{h.answer}</div>
        {h.kpis?.length > 0 && <div className="kgrid" style={{ marginTop: 10 }}>{h.kpis.map(k => <KpiCard key={k.key} k={k} />)}</div>}
        {h.note && <div className="note" style={{ marginTop: 6 }}>{h.note}</div>}</div>)}
      {!hist.length && <div className="empty">Answers are grounded in governed KPI definitions and your data scope.</div>}
    </Modal>
  );
}

/* ---------------- top bar ---------------- */
function Topbar({ onBurger, onAsk }) {
  const { boot, user, filters, setFilter, logout } = useApp(); const loc = useLocation(); const nav = useNavigate();
  const [custom, setCustom] = useState({ from: filters.from || '', to: filters.to || '' });
  const [notif, setNotif] = useState(0);
  useEffect(() => { if (!boot.tenant) return; api('/approvals', { query: { status: 'Open' } }).then(r => setNotif(r.approvals.length)).catch(() => setNotif(0)); }, [boot.tenant, filters]);
  const title = useMemo(() => {
    if (loc.pathname === '/') return 'My dashboard';
    for (const g of boot.nav) { for (const i of g.items || []) if (loc.pathname === i.route) return i.title; for (const m of g.modules || []) { if (loc.pathname === m.route) return m.name; for (const s of m.screens) if (loc.pathname === '/s/' + s.id) return `${m.name} › ${s.title}`; } }
    return '';
  }, [loc.pathname, boot.nav]);
  const theme = () => { const d = document.documentElement; const next = d.dataset.theme === 'dark' ? 'light' : 'dark'; d.dataset.theme = next; api('/dashboard/layout', { method: 'PUT', body: { theme: next } }).catch(() => {}); };
  return (
    <header className="top">
      <button className="burger" onClick={onBurger} aria-label="Open menu"><svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2" /></svg></button>
      <div className="crumb">{title}<small>{boot.tenant ? `${boot.tenant.name}${boot.platformView ? ' · licensee view (audited)' : ''}` : 'Platform'}</small></div>
      {!user.tid && boot.tenants?.length > 0 && (
        <select className="ctl" value={filters.tenantCode || ''} onChange={e => setFilter({ tenantCode: e.target.value || null })} aria-label="Open tenant">
          <option value="">Portfolio (no tenant)</option>
          {boot.tenants.map(t => <option key={t.TenantCode} value={t.TenantCode} disabled={!t.Provisioned}>{t.Name}{t.Provisioned ? '' : ' (not provisioned)'}</option>)}
        </select>)}
      {boot.tenant && <>
        <select className="ctl" value={filters.period} onChange={e => setFilter({ period: e.target.value })} aria-label="Period">
          {PERIOD_ORDER.filter(k => boot.periods[k]).map(k => <option key={k} value={k}>{boot.periods[k]}</option>)}
        </select>
        {filters.period === 'custom' && <>
          <input type="date" className="ctl" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} aria-label="From" />
          <input type="date" className="ctl" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} aria-label="To" />
          <button className="btn sm" onClick={() => setFilter({ from: custom.from, to: custom.to })} disabled={!custom.from || !custom.to}>Apply</button></>}
        <select className="ctl" value={filters.branch} onChange={e => setFilter({ branch: e.target.value })} disabled={boot.branches.length < 2} aria-label="Branch scope">
          {(!boot.branchLocked || boot.branches.length > 1) && <option value="ALL">{boot.branchLocked ? 'All my branches' : 'All branches'}</option>}
          {boot.branches.map(b => <option key={b.code} value={b.code}>{b.name} · {b.area}</option>)}
        </select></>}
      <button className="btn ai" onClick={onAsk}>✦ Ask CLIQ AI</button>
      {boot.tenant && user.role !== 'cashier' && <button className="btn" onClick={() => nav('/s/ws:approvals')} aria-label="Approvals">🔔 {notif > 0 && <span className="notif-dot">{notif}</span>}</button>}
      <button className="btn" onClick={theme} aria-label="Toggle theme">◐</button>
      <div className="row" style={{ gap: 6 }}><div className="av" style={{ width: 30, height: 30, fontSize: 11, background: 'var(--navy)' }} title={`${user.name} · ${user.title || user.fam}`}>{initials(user.name)}</div>
        <button className="btn sm" onClick={logout}>Sign out</button></div>
    </header>
  );
}

export default function Shell({ children }) {
  const { toast } = useApp(); const [open, setOpen] = useState(false); const [ask, setAsk] = useState(false);
  useEffect(() => { const h = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setAsk(true); } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  return (
    <div className="shell">
      <Sidebar open={open} onNavigate={() => setOpen(false)} />
      <div className="main">
        <Topbar onBurger={() => setOpen(o => !o)} onAsk={() => setAsk(true)} />
        <main className="content">{children}</main>
      </div>
      {ask && <AskModal onClose={() => setAsk(false)} />}
      {toast && <div id="toast" style={{ display: 'block', background: toast.kind === 'error' ? 'var(--neg)' : toast.kind === 'ok' ? 'var(--pos)' : 'var(--navy)' }} role="status">{toast.msg}</div>}
    </div>
  );
}
