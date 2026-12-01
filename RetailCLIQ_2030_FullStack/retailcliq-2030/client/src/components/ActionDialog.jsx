import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useApp } from '../auth/AuthContext';
import Modal from './Modal';
import { inr } from '../utils/format';

/** Plan → preview (server validation, impact, checks) → submit for approval (maker). Execution happens only after a checker approves. */
export default function ActionDialog({ actionKey, payload, title, onClose, onDone }) {
  const { notify, reload } = useApp(); const [pv, setPv] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/actions/${actionKey}/preview`, { method: 'POST', body: { payload } }).then(setPv).catch(e => setErr(e.message)); }, [actionKey]); // eslint-disable-line
  const submit = async () => { setBusy(true); try { const r = await api(`/actions/${actionKey}/submit`, { method: 'POST', body: { payload, title: (title || '').slice(0, 100) || undefined } }); notify(`Submitted for approval · ${r.approvalNo}`, 'ok'); reload(); onDone && onDone(r); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title={`Preview · ${pv?.label || actionKey}`} onClose={onClose}>
      {err && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}
      {!pv && !err && <div className="empty"><span className="spin" /> Validating on the server…</div>}
      {pv && <>
        <div className="info" style={{ marginBottom: 10 }}>
          <div><span>Reference</span><b>{pv.reference}</b></div><div><span>Amount</span><b>{inr(pv.amount)}</b></div>
          <div><span>Approver roles</span><b>{pv.approverRoles.join(', ')}</b></div><div><span>Permission</span><code>{pv.permission}</code></div>
        </div>
        {pv.overLimit && <div className="err" style={{ marginBottom: 8 }}>Amount is above the role approval limit — routed to owner.</div>}
        <b>Validation checks</b>
        {(pv.checks || []).map((c, i) => <div className="check" key={i}><span className={c.startsWith('⚠') ? 'dn' : 'up'}>{c.startsWith('⚠') ? '▲' : '✓'}</span>{c.replace(/^⚠\s*/, '')}</div>)}
        {pv.lines?.length > 0 && <div className="note" style={{ margin: '8px 0' }}>{pv.lines.length} lines included (first: {pv.lines[0].item || pv.lines[0].Name || pv.lines[0].itemId})</div>}
        <div className="hr" />
        <div className="row"><span className="note">Nothing is changed until an approver (maker ≠ checker) approves. Every step is audited.</span><span className="sp" />
          <button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={busy} onClick={submit}>{busy ? <span className="spin" /> : 'Submit for approval'}</button></div>
      </>}
    </Modal>
  );
}
