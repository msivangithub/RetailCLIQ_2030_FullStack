import { useEffect, useState } from 'react';
import { auth } from '../api/client';
import { useApp } from '../auth/AuthContext';

const COLORS = { licensee: '#7c4dff', owner: '#2f6fde', branch: '#0ea5a4', accounts: '#14915a', purchase: '#f7931e', inventory: '#8b5cf6', crm: '#c98a00', hr: '#e0457b', specialist: '#e8590c', cashier: '#475569' };
const initials = n => String(n || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();

/** Tenant login: Company code + User ID + Password. "PLATFORM" signs in licensee users. */
export default function Login() {
  const { login } = useApp();
  const [f, setF] = useState({ tenantCode: localStorage.getItem('rcq_last_tenant') || 'MSD', loginName: '', password: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [demo, setDemo] = useState(null);
  useEffect(() => { auth.demoLogins().then(setDemo).catch(() => setDemo(null)); }, []);
  const submit = async e => {
    e && e.preventDefault(); setErr(''); setBusy(true);
    try { await login(f.tenantCode.trim(), f.loginName.trim(), f.password); localStorage.setItem('rcq_last_tenant', f.tenantCode.trim()); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const quick = async u => { setErr(''); setBusy(true); try { await login(u.tenantCode, u.loginName, demo.password); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  const pick = u => setF({ tenantCode: u.tenantCode, loginName: u.loginName, password: demo?.password || '' });
  return (
    <div className="login-wrap">
      <div className="lg-left">
        <div className="row" style={{ gap: 12 }}><div className="logo" style={{ width: 40, height: 40, fontSize: 18 }}>R</div><div><b style={{ fontSize: 16 }}>RetailCLIQ 2030</b><div style={{ color: '#8fa0bf', fontSize: 12 }}>Intelligence Hub · multi-tenant</div></div></div>
        <h1>Every stakeholder, <span>one governed truth</span>.</h1>
        <p>Role-based dashboards from licensee to billing counter. KPIs are computed on the server from your ERP data, filtered by your company, role, branch and counter — the browser never sees data you are not allowed to see.</p>
        <div className="lg-hier">
          {[['L0', 'Licensee · tenant portfolio'], ['L1', 'Owner / MD / CFO · company cockpit'], ['L2', 'Branch, accounts, purchase, inventory, CRM, HR, category managers'], ['L3', 'Cashier · own counter & shift']].map(([a, b]) => <div key={a}><i>{a}</i>{b}</div>)}
        </div>
        <div className="lg-feat">
          <div><b>131 governed KPIs</b>Formula, unit, refresh and thresholds in one registry.</div>
          <div><b>Explainable AI</b>Forecasts, anomalies and recommendations with evidence.</div>
          <div><b>Maker ≠ checker</b>Every action previewed, approved, executed and audited.</div>
          <div><b>Classic MyAccounts</b>All legacy screens with every tab, rebuilt.</div>
        </div>
      </div>
      <div className="lg-right">
        <h2>Sign in</h2>
        <div className="note">Company code identifies your tenant. Licensee staff use <b>PLATFORM</b>.</div>
        <form className="lg-form" onSubmit={submit} style={{ gridTemplateColumns: '120px 1fr 1fr auto' }}>
          <label className="fld">Company code<input className="ctl" value={f.tenantCode} onChange={e => setF({ ...f, tenantCode: e.target.value.toUpperCase() })} autoComplete="organization" /></label>
          <label className="fld">User ID<input className="ctl" value={f.loginName} onChange={e => setF({ ...f, loginName: e.target.value })} autoComplete="username" autoFocus /></label>
          <label className="fld">Password<input className="ctl" type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="current-password" /></label>
          <button className="btn pri" disabled={busy || !f.loginName || !f.password}>{busy ? <span className="spin" /> : 'Sign in →'}</button>
        </form>
        {err && <div className="err" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
        {demo?.enabled && <>
          <div className="row" style={{ margin: '8px 0' }}><b>Demo users</b><span className="note">password <code>{demo.password}</code> · click to fill · double-click to sign in (development only)</span></div>
          <div className="lg-roles">
            {demo.users.map(u => (
              <button type="button" key={u.tenantCode + u.loginName} className={`role-card ${f.loginName === u.loginName ? 'sel' : ''}`} onClick={() => pick(u)} onDoubleClick={() => quick(u)}>
                <div className="av" style={{ background: COLORS[u.roleKey] || '#64748b' }}>{initials(u.name)}</div>
                <div><span className="lvl">{u.lvl} · {u.tenantCode}</span><b>{u.name}</b><small>{u.title || u.family}</small><small><code>{u.loginName}</code></small></div>
              </button>))}
          </div>
        </>}
      </div>
    </div>
  );
}
