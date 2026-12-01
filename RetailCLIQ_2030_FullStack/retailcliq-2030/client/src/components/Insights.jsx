import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useApp } from '../auth/AuthContext';
import { sh, fdate } from '../utils/format';
import ActionDialog from './ActionDialog';

const SEV = { opp: ['p-pos', 'Opportunity'], risk: ['p-neg', 'Risk'], warn: ['p-warn', 'Watch'], info: ['p-info', 'Info'] };

/** Explainable AI insight cards: evidence, confidence, model, data date, expiry, action and feedback. */
export default function Insights({ items, max = 4 }) {
  const nav = useNavigate(); const { notify } = useApp(); const [fb, setFb] = useState({}); const [act, setAct] = useState(null);
  if (!items?.length) return <div className="empty">No AI signals in your scope right now</div>;
  const rate = async (id, useful) => { try { await api(`/dashboard/insights/${encodeURIComponent(id)}/feedback`, { method: 'POST', body: { useful } }); setFb(f => ({ ...f, [id]: useful ? 'up' : 'down' })); notify('Feedback saved for model tuning', 'ok'); } catch (e) { notify(e.message, 'error'); } };
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    {items.slice(0, max).map(x => { const s = SEV[x.sev] || SEV.info; const f = fb[x.id] || x.feedback; return (
      <div className="aic" key={x.id}>
        <div className="t"><span className={`pill ${s[0]}`}>{s[1]}</span><span style={{ flex: 1 }}>{x.t}</span>{x.impV ? <b className="num">{sh(Math.abs(x.impV))}</b> : null}</div>
        <ul className="evid">{(x.ev || []).map((e, i) => <li key={i}>{e}</li>)}</ul>
        <div className="m"><span>Confidence {x.conf}%</span><span>Model {x.model}</span><span>Expires {fdate(x.expires)}</span></div>
        <div className="row" style={{ marginTop: 4 }}>
          {x.act && <button className={`btn sm ${x.actionKey ? 'pri' : ''}`} onClick={() => (x.actionKey ? setAct(x) : nav(x.route))}>{x.act} →</button>}
          <span className="sp" />
          {f ? <span className="note">Thanks — feedback recorded</span> : <><span className="note">Useful?</span><button className="btn sm ghost" aria-label="Useful" onClick={() => rate(x.id, true)}>👍</button><button className="btn sm ghost" aria-label="Not useful" onClick={() => rate(x.id, false)}>👎</button></>}
        </div>
      </div>); })}
    {act && <ActionDialog actionKey={act.actionKey} payload={{}} title={act.t} onClose={() => setAct(null)} />}
  </div>;
}
