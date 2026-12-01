import { useState } from 'react';
import { api } from '../api/client';
import { useApp } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { inr, fdt, stClass } from '../utils/format';
import Modal from './Modal';

/** Approval inbox: SLA, risk, checks; approve / reject → server executes in one transaction (idempotent). */
export default function Approvals({ status = 'Open', compact, actions }) {
  const { notify, reload, user } = useApp();
  const { data, loading, error } = useApi('/approvals', { status });
  const [open, setOpen] = useState(null); const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (loading) return <div className="skel" />;
  if (error) return <div className="err">{error.message}</div>;
  let L = data.approvals; if (actions) L = L.filter(a => actions.includes(a.ActionKey));
  if (!L.length) return <div className="empty">Nothing waiting for you 🎉</div>;
  const decide = async (decision) => {
    setBusy(true); setErr('');
    try { const r = await api(`/approvals/${open.ApprovalNo}/decide`, { method: 'POST', body: { decision, comment, idempotencyKey: `${open.ApprovalNo}-${user.sub}-${decision}` } }); notify(`${open.ApprovalNo}: ${r.status} — ${r.result}`, 'ok'); setOpen(null); setComment(''); reload(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return <>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {L.slice(0, compact ? 6 : 200).map(a => { const left = a.SlaHours - a.AgeHours; return (
        <div key={a.ApprovalNo} className="row" style={{ padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8, cursor: 'pointer' }} onClick={() => setOpen(a)}>
          <code style={{ fontSize: 11 }}>{a.ApprovalNo}</code><div style={{ flex: 1, minWidth: 160 }}><b>{a.Title}</b><div className="note">{a.Reference} · by {a.RequestedBy}</div></div>
          <b className="num">{inr(a.Amount)}</b>
          {a.Status === 'Open' ? <span className={`pill ${left <= 2 ? 'p-neg' : left <= 6 ? 'p-warn' : 'p-mut'}`}>{left > 0 ? `${left} h left` : 'SLA breached'}</span> : <span className={`pill ${stClass(a.Status)}`}>{a.Status}</span>}
          <span className={`pill ${a.Risk === 'High' ? 'p-neg' : a.Risk === 'Medium' ? 'p-warn' : 'p-pos'}`}>{a.Risk}</span>
        </div>); })}
    </div>
    {open && <Modal title={`${open.ApprovalNo} · ${open.Title}`} onClose={() => setOpen(null)}>
      <div className="info" style={{ marginBottom: 10 }}>
        <div><span>Reference</span><b>{open.Reference}</b></div><div><span>Amount</span><b>{inr(open.Amount)}</b></div>
        <div><span>Requested by</span><b>{open.RequestedBy}</b></div><div><span>Requested</span><b>{fdt(open.RequestedAt)}</b></div>
        <div><span>Action</span><code>{open.ActionKey}</code></div><div><span>Needs</span><code>{open.PermissionKey}</code></div>
      </div>
      <b>Checks</b>{open.checks.map((c, i) => <div className="check" key={i}><span className="up">✓</span>{c}</div>)}
      {open.Status !== 'Open' ? <div className="okmsg" style={{ marginTop: 10 }}>{open.Status} by {open.DecidedBy} · {open.ExecutionResult}</div> : <>
        <label className="fld" style={{ marginTop: 10 }}>Comment<textarea className="ctl" rows={2} value={comment} onChange={e => setComment(e.target.value)} /></label>
        {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
        <div className="row" style={{ marginTop: 10 }}><span className="note">Approve executes the action in one transaction and writes the audit trail.</span><span className="sp" />
          <button className="btn" disabled={busy} onClick={() => decide('reject')}>Reject</button><button className="btn pri" disabled={busy} onClick={() => decide('approve')}>{busy ? <span className="spin" /> : 'Approve & execute'}</button></div></>}
    </Modal>}
  </>;
}
