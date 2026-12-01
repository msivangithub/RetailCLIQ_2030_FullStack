import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useApp } from '../auth/AuthContext';
import { useApi, useDataset } from '../hooks/useApi';
import DataTable from '../components/DataTable';
import Chart from '../components/Chart';
import KpiGrid from '../components/KpiGrid';
import Insights from '../components/Insights';
import Approvals from '../components/Approvals';
import ActionDialog from '../components/ActionDialog';
import Modal from '../components/Modal';
import { fmt, sh, pct, STATUS, stClass } from '../utils/format';

/* ---------- layout helpers ---------- */
export const Card = ({ title, span = 12, sub, act, children }) => (
  <section className={`card c${span}`}>{(title || act) && <div className="card-h"><h3>{title}</h3>{sub && <small>{sub}</small>}<span className="sp" />{act}</div>}<div className="card-b">{children}</div></section>
);
const Loading = () => <div className="skel" />;
const Err = ({ e }) => <div className={e.status === 400 && /tenant/i.test(e.message) ? 'note' : 'err'}>{e.status === 403 ? `🔒 ${e.message}` : e.message}</div>;

/* ---------- dataset-backed blocks ---------- */
function TableBlock({ b, params, onTab }) {
  const nav = useNavigate(); const { data, loading, error } = useDataset(b.dataset, params);
  const [drill, setDrill] = useState(null); const [act, setAct] = useState(null);
  const onRow = b.rowLink ? r => {
    const v = r[b.rowLink.param]; if (v == null) return;
    if (b.rowLink.screen) nav(`/s/${b.rowLink.screen}?id=${encodeURIComponent(v)}`);
    else if (b.rowLink.tab) onTab && onTab(b.rowLink.tab, { id: v });
    else if (b.rowLink.drill) setDrill({ key: b.rowLink.drill, id: v });
  } : undefined;
  const select = b.select ? { label: b.select.label, onSubmit: rows => setAct({ key: b.select.action, payload: { lines: rows.map(r => Object.fromEntries(Object.entries(b.select.map).map(([k, f]) => [k, r[f]]))) } }) } : null;
  return <Card title={b.title || data?.title} span={b.span} act={b.action && <button className="btn sm pri" onClick={() => setAct({ key: b.action.key, payload: {} })}>{b.action.label}</button>}>
    {loading && !data ? <Loading /> : error ? <Err e={error} /> : <DataTable ds={data} datasetKey={b.dataset} params={params} pageSize={b.pageSize || (b.span < 8 ? 8 : 25)} onRow={onRow} compact={b.compact} heat={b.heat} pivot={b.pivot} select={select} groupBy={b.groupBy} maxHeight={b.span < 8 ? 340 : undefined} />}
    {drill && <DrillDrawer k={drill.key} id={drill.id} onClose={() => setDrill(null)} />}
    {act && <ActionDialog actionKey={act.key} payload={act.payload} onClose={() => setAct(null)} />}
  </Card>;
}
function DrillDrawer({ k, id, onClose }) {
  const { data, loading, error } = useDataset(k, { id });
  return <Modal drawer title={`${data?.title || k} · ${id}`} onClose={onClose}>{loading ? <Loading /> : error ? <Err e={error} /> : <DataTable ds={data} datasetKey={k} params={{ id }} />}</Modal>;
}
function ChartBlock({ b, params }) {
  const { data, loading, error } = useDataset(b.dataset, params);
  return <Card title={b.title} span={b.span} sub={data?.period?.label}>{loading && !data ? <Loading /> : error ? <Err e={error} /> : <Chart ds={data} kind={b.kind} x={b.x} y={b.y} band={b.band} label={b.label} top={b.top} reverse={b.reverse} groupBy={b.groupBy} />}</Card>;
}
function TilesBlock({ b, params }) {
  const { data, loading, error } = useDataset(b.dataset, params);
  if (loading && !data) return <Card span={b.span}><Loading /></Card>; if (error) return <Card span={b.span}><Err e={error} /></Card>;
  const col = k => data.columns.find(c => c.k === k) || { t: 'num', h: k };
  return <Card span={b.span} title="Branch tiles"><div className="tiles">{data.rows.map((r, i) => <div className="tile" key={i}><b>{r[b.title]}</b><div className="v num">{fmt(col(b.value).t, r[b.value])}</div>
    {b.sub.map(s => <div key={s} className="row note"><span>{col(s).h}</span><span className="sp" /><b className={s === 'g' ? (r[s] >= 0 ? 'up' : 'dn') : ''}>{fmt(col(s).t, r[s])}</b></div>)}</div>)}</div></Card>;
}
function KanbanBlock({ b }) {
  const { data, loading, error } = useDataset(b.dataset);
  if (loading && !data) return <Card span={b.span}><Loading /></Card>; if (error) return <Card span={b.span}><Err e={error} /></Card>;
  const groups = [...new Set(data.rows.map(r => r[b.groupBy]))];
  return <Card span={b.span} title="Task board"><div className="kanban">{groups.map(g => { const L = data.rows.filter(r => r[b.groupBy] === g); return <div className="col" key={g}>
    <h4>{g}<span className="pill p-mut">{L.length}</span></h4>{L.map((r, i) => <div key={i} className={`it ${r[b.flag] ? 'br' : ''}`}><b>{r[b.title]}</b><div className="note">{b.sub.map(s => `${s}: ${r[s] ?? '—'}`).join(' · ')}</div></div>)}</div>; })}</div></Card>;
}

/* ---------- workflow blocks ---------- */
function FormBlock({ b }) {
  const init = Object.fromEntries(b.fields.map(f => [f.name, f.default ?? '']));
  const [v, setV] = useState(init); const [open, setOpen] = useState(false);
  const payload = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '').map(([k, x]) => { const f = b.fields.find(y => y.name === k); return [k, f.type === 'number' ? +x : x]; }));
  const ok = b.fields.every(f => !f.required || String(v[f.name] ?? '') !== '');
  return <Card title={b.title} span={b.span} sub="governed action · preview → approval → execute">
    <form className="formgrid" onSubmit={e => { e.preventDefault(); ok && setOpen(true); }}>
      {b.fields.map(f => <label className="fld" key={f.name}>{f.label}{f.required ? ' *' : ''}
        {f.options ? <select className="ctl" value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })}><option value="">—</option>{f.options.map(o => { const [a, c] = Array.isArray(o) ? o : [o, o]; return <option key={a} value={a}>{c}</option>; })}</select>
          : <input className="ctl" type={f.type || 'text'} value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })} />}</label>)}
      <button className="btn pri" disabled={!ok}>Preview →</button>
    </form>
    {open && <ActionDialog actionKey={b.action} payload={payload} title={payload.name || payload.reference || b.title} onClose={() => setOpen(false)} onDone={() => setV(init)} />}
  </Card>;
}
function ActionButton({ b }) { const [o, setO] = useState(false); return <Card span={b.span}><div className="row"><span className="note">Governed action — preview, then submit for approval.</span><span className="sp" /><button className="btn pri" onClick={() => setO(true)}>{b.label}</button></div>{o && <ActionDialog actionKey={b.action} payload={{}} title={b.label} onClose={() => setO(false)} />}</Card>; }
function Exceptions({ b }) {
  const nav = useNavigate(); const { data, loading, error } = useApi('/dashboard/exceptions');
  return <Card title={b.title || 'Exceptions'} span={b.span}>{loading && !data ? <Loading /> : error ? <Err e={error} /> : !data.exceptions.length ? <div className="empty">No exceptions</div> :
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{data.exceptions.map((x, i) => <div key={i} className="row" style={{ padding: '7px 10px', border: '1px solid var(--line)', borderRadius: 8, cursor: 'pointer' }} onClick={() => nav(x.route)}>
      <span className={`st ${x.sev}`}>{x.sev === 'crit' ? '✕' : x.sev === 'warn' ? '▲' : '●'}</span><span style={{ flex: 1 }}>{x.t}</span><span className="pill p-mut">{x.m}</span></div>)}</div>}</Card>;
}
function InsightsBlock({ b }) { const { data, loading, error } = useApi('/dashboard/insights', b.module ? { module: b.module } : undefined);
  return <Card title={b.title || 'AI risks & opportunities'} span={b.span} act={<span className="pill p-ai">AI</span>}>{loading && !data ? <Loading /> : error ? <Err e={error} /> : <Insights items={data.insights} max={b.full ? 50 : 4} />}</Card>; }

/* ---------- message centre ---------- */
function SmsBlock({ b }) {
  const { notify } = useApp(); const tpl = useDataset('msg.templates', { f1: 'SMS' });
  const [to, setTo] = useState(''); const [text, setText] = useState(''); const [res, setRes] = useState(null); const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { const r = await api('/messages/sms', { method: 'POST', body: { mobiles: to.split(/[\s,;]+/).filter(Boolean), text } }); setRes(r); notify('SMS processed', 'ok'); } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); } };
  return <Card title="Send SMS" span={b.span} sub="consent & DND enforced on the server">
    <div className="form2"><label>Template</label><select className="ctl" onChange={e => setText(e.target.value)}><option value="">— free text —</option>{tpl.data?.rows.map(t => <option key={t.TemplateId} value={t.Body}>{t.Name}</option>)}</select>
      <label>Mobile numbers</label><textarea className="ctl" rows={3} value={to} onChange={e => setTo(e.target.value)} placeholder="9876543210, 9123456780" />
      <label>Message</label><textarea className="ctl" rows={4} value={text} onChange={e => setText(e.target.value)} maxLength={1000} />
      <span /><div className="row"><span className="note">{text.length} chars · {Math.ceil(text.length / 160) || 0} SMS</span><span className="sp" /><button className="btn pri" disabled={busy || !to || !text} onClick={send}>Send</button></div></div>
    {res && <><div className="note" style={{ margin: '8px 0' }}>Mode: <b>{res.mode}</b> {res.mode === 'log' && '(SEND_MODE=log — recorded in SMS report, provider not called)'}</div>
      <div className="tw"><table className="t"><tbody>{res.results.map((r, i) => <tr key={i}><td>{r.mobile}</td><td><span className={`pill ${stClass(r.status)}`}>{r.status}</span></td></tr>)}</tbody></table></div></>}
  </Card>;
}
function MailBlock({ b }) {
  const { notify } = useApp(); const [m, setM] = useState({ to: '', subject: '', html: '' }); const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { const r = await api('/messages/mail', { method: 'POST', body: m }); notify(`Mail ${r.mode === 'log' ? 'logged' : 'sent'} · ${r.messageId}`, 'ok'); setM({ to: '', subject: '', html: '' }); } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); } };
  return <Card title="Send mail" span={b.span}><div className="form2"><label>To</label><input className="ctl" type="email" value={m.to} onChange={e => setM({ ...m, to: e.target.value })} />
    <label>Subject</label><input className="ctl" value={m.subject} onChange={e => setM({ ...m, subject: e.target.value })} /><label>Body</label><textarea className="ctl" rows={6} value={m.html} onChange={e => setM({ ...m, html: e.target.value })} />
    <span /><div><button className="btn pri" disabled={busy || !m.to || !m.subject} onClick={send}>Send</button></div></div></Card>;
}
function AddressForm({ b }) {
  const { notify, reload } = useApp(); const blank = { addressType: 'Customer', title: '', firstName: '', lastName: '', company: '', jobTitle: '', email: '', officePhone: '', mobile: '', address: '', city: '', state: '', country: 'India', dateOfBirth: '' };
  const [v, setV] = useState(blank);
  const save = async () => { try { await api('/addressbook', { method: 'POST', body: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '')) }); notify('Contact saved', 'ok'); setV(blank); reload(); } catch (e) { notify(e.message, 'error'); } };
  const F = (k, l, t = 'text') => <label className="fld" key={k}>{l}<input className="ctl" type={t} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>;
  return <Card title="Add address" span={b.span}><div className="formgrid">
    <label className="fld">Type<select className="ctl" value={v.addressType} onChange={e => setV({ ...v, addressType: e.target.value })}>{['Customer', 'Supplier', 'Staff', 'Other'].map(x => <option key={x}>{x}</option>)}</select></label>
    {F('title', 'Title')}{F('firstName', 'First name *')}{F('lastName', 'Last name')}{F('company', 'Company')}{F('jobTitle', 'Job title')}{F('email', 'E-mail', 'email')}{F('officePhone', 'Office phone')}{F('mobile', 'Mobile')}
    {F('address', 'Address')}{F('city', 'City')}{F('state', 'State')}{F('country', 'Country')}{F('dateOfBirth', 'Birthday', 'date')}
    <button className="btn pri" disabled={!v.firstName} onClick={save}>Save contact</button></div></Card>;
}
function ImportBlock({ b }) {
  const { notify, reload } = useApp(); const [rows, setRows] = useState([]);
  const parse = async file => { const text = await file.text(); const [head, ...lines] = text.replace(/\r/g, '').split('\n').filter(Boolean); const h = head.split(',').map(s => s.trim());
    setRows(lines.map(l => { const c = l.split(','); return Object.fromEntries(h.map((k, i) => [k, (c[i] || '').trim()])); })); };
  const go = async () => { try { const r = await api('/addressbook/import', { method: 'POST', body: { rows } }); notify(`${r.imported} contacts imported`, 'ok'); setRows([]); reload(); } catch (e) { notify(e.message, 'error'); } };
  return <Card title="Import from Excel (CSV)" span={b.span} sub="columns: firstName,lastName,mobile,email,company,city,addressType">
    <div className="row"><input type="file" accept=".csv,text/csv" onChange={e => e.target.files[0] && parse(e.target.files[0])} /><span className="sp" />{rows.length > 0 && <button className="btn pri" onClick={go}>Import {rows.length} rows</button>}</div>
    {rows.length > 0 && <DataTable ds={{ columns: Object.keys(rows[0]).map(k => ({ k, h: k, t: 'txt' })), rows }} pageSize={10} />}
    <div className="note" style={{ marginTop: 6 }}>Save your Excel sheet as CSV (UTF-8). Rows are validated on the server.</div></Card>;
}

/* ---------- CRM segment builder ---------- */
function SegmentBlock({ b }) {
  const [f, setF] = useState({ minValue: 0, maxRecency: 365, minVisits: 1, channel: 'Any', segment: '' }); const [q, setQ] = useState(f); const [act, setAct] = useState(false);
  const { data, loading, error } = useDataset('mkt.audience', q);
  return <><Card title="Audience rules" span={b.span} sub="consent-aware — only members with an opted-in channel">
    <div className="formgrid">
      <label className="fld">Min value 12m (₹)<input className="ctl" type="number" value={f.minValue} onChange={e => setF({ ...f, minValue: e.target.value })} /></label>
      <label className="fld">Last purchase within (days)<input className="ctl" type="number" value={f.maxRecency} onChange={e => setF({ ...f, maxRecency: e.target.value })} /></label>
      <label className="fld">Min visits 12m<input className="ctl" type="number" value={f.minVisits} onChange={e => setF({ ...f, minVisits: e.target.value })} /></label>
      <label className="fld">Channel<select className="ctl" value={f.channel} onChange={e => setF({ ...f, channel: e.target.value })}>{['Any', 'SMS', 'WhatsApp', 'E-mail'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label className="fld">Segment<select className="ctl" value={f.segment} onChange={e => setF({ ...f, segment: e.target.value })}><option value="">Any</option>{['Champions', 'Loyal', 'New / Promising', 'Need Attention', 'At Risk (high value)', 'Hibernating'].map(x => <option key={x}>{x}</option>)}</select></label>
      <button className="btn pri" onClick={() => setQ(f)}>Build audience</button>
    </div></Card>
    <Card title={`Audience${data ? ` · ${data.total.toLocaleString('en-IN')} members` : ''}`} span={12} act={data?.total > 0 && <button className="btn sm pri" onClick={() => setAct(true)}>Plan campaign on this audience →</button>}>
      {loading && !data ? <Loading /> : error ? <Err e={error} /> : <DataTable ds={data} datasetKey="mkt.audience" params={q} />}</Card>
    {act && <ActionDialog actionKey="marketing.campaign" payload={{ name: `Segment campaign ${new Date().toLocaleDateString('en-IN')}`, channel: q.channel === 'Any' ? 'WhatsApp' : q.channel, audience: `${data.total} members · ${q.segment || 'all segments'} · value ≥ ${q.minValue}`, budget: Math.round(data.total * 0.9) }} title="Segment campaign" onClose={() => setAct(false)} />}
  </>;
}

/* ---------- AI what-if ---------- */
function WhatIf({ b }) {
  const { data, loading, error } = useDataset(b.dataset);
  const [k, setK] = useState({ price: 0, promo: 0, footfall: 0 });
  const rows = useMemo(() => { if (!data) return []; const m = (1 + k.footfall / 100) * (1 + k.promo / 100 * 0.6) * (1 - k.price / 100 * 1.4);
    return data.rows.map(r => ({ ...r, scenario: r.m * m })); }, [data, k]);
  if (loading && !data) return <Card span={b.span}><Loading /></Card>; if (error) return <Card span={b.span}><Err e={error} /></Card>;
  const base = rows.reduce((s, r) => s + r.m, 0), sc = rows.reduce((s, r) => s + r.scenario, 0);
  const S = (key, l, min, max) => <label className="fld" style={{ minWidth: 200 }}>{l}: <b>{k[key] > 0 ? '+' : ''}{k[key]}%</b><input type="range" min={min} max={max} value={k[key]} onChange={e => setK({ ...k, [key]: +e.target.value })} /></label>;
  return <Card title="Forecast explorer & what-if (91 days)" span={b.span} sub="elasticity −1.4 price · 0.6 promo pass-through">
    <div className="row" style={{ gap: 24, marginBottom: 10 }}>{S('price', 'Price change', -20, 20)}{S('promo', 'Promo depth', 0, 40)}{S('footfall', 'Footfall change', -20, 30)}
      <div><div className="note">Base</div><b className="num">{sh(base)}</b></div><div><div className="note">Scenario</div><b className={`num ${sc >= base ? 'up' : 'dn'}`}>{sh(sc)} ({pct(sc / base - 1)})</b></div></div>
    <Chart ds={{ columns: [...data.columns, { k: 'scenario', h: 'Scenario', t: 'cur' }], rows }} kind="line" x="d" y={['m', 'scenario', 'ly']} height={280} />
  </Card>;
}

/* ---------- governance ---------- */
function KpiAdmin({ b }) {
  const { can, notify, reload } = useApp(); const { data, loading, error } = useDataset('adm.kpis'); const [ed, setEd] = useState(null);
  const save = async () => { try { await api(`/admin/thresholds/${ed.key}`, { method: 'PUT', body: { onTrack: +ed.on, critical: +ed.cr, direction: +ed.dir } }); notify('Threshold saved (effective now, audited)', 'ok'); setEd(null); reload(); } catch (e) { notify(e.message, 'error'); } };
  return <Card title={`KPI dictionary${data ? ` · ${data.total} governed KPIs` : ''}`} span={b.span} sub={can('admin.config.manage') ? 'click a row to edit thresholds' : 'read-only (admin.config.manage required to edit)'}>
    {loading && !data ? <Loading /> : error ? <Err e={error} /> : <DataTable ds={data} datasetKey="adm.kpis" pageSize={30} onRow={can('admin.config.manage') ? r => setEd({ ...r }) : undefined} />}
    {ed && <Modal title={`Thresholds · ${ed.key}`} onClose={() => setEd(null)}><div className="note" style={{ marginBottom: 8 }}>{ed.f}</div>
      <div className="form2"><label>On-track value</label><input className="ctl" type="number" step="any" value={ed.on ?? ''} onChange={e => setEd({ ...ed, on: e.target.value })} />
        <label>Critical value</label><input className="ctl" type="number" step="any" value={ed.cr ?? ''} onChange={e => setEd({ ...ed, cr: e.target.value })} />
        <label>Direction</label><select className="ctl" value={ed.dir} onChange={e => setEd({ ...ed, dir: e.target.value })}><option value="1">Higher is better</option><option value="-1">Lower is better</option><option value="0">Neutral</option></select>
        <span /><div><button className="btn pri" onClick={save} disabled={ed.on === '' || ed.cr === ''}>Save new version</button></div></div></Modal>}
  </Card>;
}
function AlertAdmin({ b }) {
  const { can, notify, reload } = useApp(); const { data, loading, error } = useDataset('adm.alerts');
  const toggle = async r => { try { await api(`/admin/alerts/${r.AlertRuleId}`, { method: 'PUT', body: { isActive: !r.IsActive } }); notify(`${r.RuleKey} ${r.IsActive ? 'disabled' : 'enabled'}`, 'ok'); reload(); } catch (e) { notify(e.message, 'error'); } };
  return <Card title="Alert rules" span={b.span} sub={can('admin.config.manage') ? 'click a row to switch on/off' : 'read-only'}>{loading && !data ? <Loading /> : error ? <Err e={error} /> : <DataTable ds={data} datasetKey="adm.alerts" onRow={can('admin.config.manage') ? toggle : undefined} />}</Card>;
}
function ApiDoc({ b }) { const { data, loading, error } = useApi('/admin/api');
  return <Card title="API contract · /api/v1" span={b.span}>{loading && !data ? <Loading /> : error ? <Err e={error} /> : <>
    <div className="info" style={{ marginBottom: 10 }}><div><span>Auth</span><b style={{ whiteSpace: 'normal' }}>{data.auth}</b></div><div><span>Catalogue</span><b>{data.counts.kpis} KPIs · {data.counts.modules} modules · {data.counts.screens} screens · {data.counts.datasets} datasets</b></div></div>
    <DataTable ds={{ columns: [{ k: 'method', h: 'Method', t: 'code' }, { k: 'path', h: 'Path', t: 'code' }, { k: 'purpose', h: 'Purpose' }], rows: data.routes }} pageSize={40} />
    <h4>KPI response contract</h4><pre className="tw" style={{ padding: 10, maxHeight: 260 }}>{JSON.stringify(data.kpiContract, null, 2)}</pre></>}</Card>; }
function SelfTest({ b }) {
  const [r, setR] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const run = async () => { setBusy(true); setErr(''); try { setR(await api('/admin/self-test')); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <Card title="Acceptance checks" span={b.span} act={<button className="btn pri sm" onClick={run} disabled={busy}>{busy ? <span className="spin" /> : 'Run checks'}</button>}>
    {err && <div className="err">{err}</div>}{!r && !err && <div className="empty">Runs live checks against this tenant database and the API catalogue.</div>}
    {r && <><div className={r.passed === r.total ? 'okmsg' : 'err'} style={{ marginBottom: 8 }}>{r.passed} / {r.total} passed</div>
      {r.checks.map((c, i) => <div className="check" key={i}><span className={c.ok ? 'up' : 'dn'}>{c.ok ? '✓' : '✕'}</span><b style={{ minWidth: 280 }}>{c.name}</b><span className="note">{c.detail} · {c.ms} ms</span></div>)}</>}
  </Card>;
}
function LayoutSettings({ b }) {
  const { user, notify, loadBoot, reload } = useApp(); const { data } = useApi('/dashboard/kpis');
  const [cards, setCards] = useState(null); const [mode, setMode] = useState('cards');
  useEffect(() => { api('/dashboard/layout').then(r => { setCards(r.layout?.cards || r.defaults); setMode(r.layout?.mode || 'cards'); }).catch(() => setCards(user.cards)); }, []); // eslint-disable-line
  const save = async (reset) => { try { await api('/dashboard/layout', { method: 'PUT', body: reset ? { reset: true } : { cards, mode } }); notify(reset ? 'Reset to role default' : 'Layout saved', 'ok'); await loadBoot(); reload(); if (reset) setCards(user.cards); } catch (e) { notify(e.message, 'error'); } };
  if (!data || !cards) return <Card span={b.span}><Loading /></Card>;
  const toggle = k => setCards(c => (c.includes(k) ? c.filter(x => x !== k) : [...c, k].slice(0, 24)));
  return <Card title="My dashboard cards" span={b.span} sub={`${cards.length} selected · only KPIs from your modules are offered`} act={<><button className="btn sm" onClick={() => save(true)}>Reset to role default</button><button className="btn sm pri" onClick={() => save(false)}>Save</button></>}>
    <div className="row" style={{ marginBottom: 10 }}><span className="note">Default view</span><div className="seg">{['cards', 'grid', 'analytics'].map(m => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>)}</div></div>
    <div className="kgrid">{data.kpis.map(k => <label key={k.key} className="check" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 8 }}><input type="checkbox" checked={cards.includes(k.key)} onChange={() => toggle(k.key)} /><span><b>{k.name}</b><div className="note">{k.mod} · {fmt(k.unit, k.v)}</div></span></label>)}</div>
  </Card>;
}

/* ---------- detail (master id from URL) & tabs ---------- */
function Detail({ b, params }) {
  const [sp, setSp] = useSearchParams(); const id = sp.get('id') || ''; const [v, setV] = useState(id);
  return <><Card span={12}><div className="row"><label className="fld" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{b.label}<input className="ctl" value={v} onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Enter' && setSp(v ? { id: v } : {})} /></label>
    <button className="btn" onClick={() => setSp(v ? { id: v } : {})}>Open</button>{!id && !b.optional && <span className="note">Enter an id, or open one from its register.</span>}</div></Card>
    {(id || b.optional) && <BlockList blocks={b.blocks} params={{ ...params, id: id || undefined }} />}</>;
}
function Tabs({ b, params }) {
  const [sp, setSp] = useSearchParams(); const cur = sp.get('tab') || b.tabs[0].key; const [tp, setTp] = useState({});
  const t = b.tabs.find(x => x.key === cur) || b.tabs[0];
  const onTab = (key, p) => { setTp(p || {}); setSp({ tab: key }); };
  return <><div className="tabs c12" style={{ gridColumn: 'span 12' }} role="tablist">{b.tabs.map(x => <button key={x.key} role="tab" aria-selected={x.key === t.key} className={x.key === t.key ? 'on' : ''} onClick={() => onTab(x.key)}>{x.label}</button>)}</div>
    {tp.id && <div className="c12 row" style={{ gridColumn: 'span 12' }}><span className="pill p-info">Filtered: id {tp.id}</span><button className="btn sm ghost" onClick={() => setTp({})}>clear</button></div>}
    <BlockList key={t.key} blocks={t.blocks} params={{ ...params, ...tp }} onTab={onTab} /></>;
}

/* ---------- renderer ---------- */
export function Block({ b, params, onTab }) {
  const p = { ...(b.params || {}), ...params };
  switch (b.type) {
    case 'kpis': return <section className="c12" style={{ gridColumn: 'span 12' }}><KpiGrid keys={b.keys} /></section>;
    case 'table': return <TableBlock b={b} params={p} onTab={onTab} />;
    case 'chart': return <ChartBlock b={b} params={p} />;
    case 'tiles': return <TilesBlock b={b} params={p} />;
    case 'kanban': return <KanbanBlock b={b} />;
    case 'insights': return <InsightsBlock b={b} />;
    case 'approvals': return <Card title={b.title} span={b.span}><Approvals status={params.status || 'Open'} compact={!b.full} actions={b.actions} /></Card>;
    case 'exceptions': return <Exceptions b={b} />;
    case 'form': return <FormBlock b={b} />;
    case 'actionButton': return <ActionButton b={b} />;
    case 'sms': return <SmsBlock b={b} />;
    case 'mail': return <MailBlock b={b} />;
    case 'addressForm': return <AddressForm b={b} />;
    case 'import': return <ImportBlock b={b} />;
    case 'segment': return <SegmentBlock b={b} />;
    case 'whatif': return <WhatIf b={b} />;
    case 'kpiAdmin': return <KpiAdmin b={b} />;
    case 'alertAdmin': return <AlertAdmin b={b} />;
    case 'apiDoc': return <ApiDoc b={b} />;
    case 'selfTest': return <SelfTest b={b} />;
    case 'layoutSettings': return <LayoutSettings b={b} />;
    case 'markdown': return <Card span={12}><Markdown text={b.text} /></Card>;
    case 'detail': return <Detail b={b} params={p} />;
    case 'tabs': return <Tabs b={b} params={p} />;
    default: return <Card span={12}><div className="note">Unknown block “{b.type}”</div></Card>;
  }
}
/** Renders a list of blocks; a `filters` block sets params for every block after it. */
export function BlockList({ blocks, params = {}, onTab }) {
  const [f, setF] = useState({});
  const out = []; let p = { ...params };
  blocks.forEach((b, i) => {
    if (b.type === 'filters') {
      out.push(<section key={i} className="c12 row" style={{ gridColumn: 'span 12' }}>{b.fields.map(fl => <label key={fl.name} className="fld" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{fl.label}
        <select className="ctl" value={f[fl.name] || ''} onChange={e => setF({ ...f, [fl.name]: e.target.value || undefined })}><option value="">All</option>{fl.options.map(o => <option key={o} value={o}>{o}</option>)}</select></label>)}</section>);
      p = { ...p, ...f };
    } else out.push(<Block key={i} b={b} params={p} onTab={onTab} />);
  });
  return <div className="grid g12" style={{ gridColumn: "1 / -1" }}>{out}</div>;
}
export function Markdown({ text }) {
  const html = String(text).split('\n').map(l => {
    const e = l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
    if (/^### /.test(l)) return `<h3>${e.slice(4)}</h3>`; if (/^\d+\. /.test(l) || /^- /.test(l)) return `<li>${e.replace(/^(\d+\.|-)\s/, '')}</li>`; return e ? `<p>${e}</p>` : '';
  }).join('');
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}
export { STATUS };
