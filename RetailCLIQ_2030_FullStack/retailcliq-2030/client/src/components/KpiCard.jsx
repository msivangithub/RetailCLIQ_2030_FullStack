import { fmt, pct, STATUS, BASIS } from '../utils/format';
import Spark from './Spark';

/** Governed KPI card: value, comparison (same elapsed time), target bar, status, freshness and formula tooltip. */
export default function KpiCard({ k, onOpen }) {
  const [cls, label] = STATUS[k.status] || STATUS.na;
  const isPct = ['pct', 'pct2'].includes(k.unit) && !k.rel;
  const hasCmp = k.cmp != null && k.v != null && typeof k.v === 'number' && k.unit !== 'txt';
  const ch = hasCmp ? (isPct ? k.v - k.cmp : (k.cmp ? k.v / k.cmp - 1 : null)) : null;
  const good = ch == null ? null : ch * (k.dir || 1) >= 0;
  const chTxt = ch == null ? '' : isPct ? `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)} pts` : pct(Math.abs(ch));
  const tip = `${k.name} · ${k.key} v${k.ver}\n${k.formula}\nRefresh: ${k.refresh}`;
  return (
    <div className={`kc st-${cls}`} tabIndex={0} role="button" aria-label={`${k.name}: ${fmt(k.unit, k.v)}, ${label.slice(2)}`}
      onClick={() => onOpen && onOpen(k.key)} onKeyDown={e => e.key === 'Enter' && onOpen && onOpen(k.key)}>
      <div className="kc-h"><span>{k.name}</span>{k.ai && <span className="pill p-ai" style={{ padding: '0 6px' }}>AI</span>}<span className="sp" /><span className="kc-i" title={tip}>ⓘ</span></div>
      <div className="kc-v num">{k.v == null ? <span className="note" style={{ fontSize: 14 }}>Unavailable</span> : fmt(k.unit, k.v)}</div>
      <div className="kc-d">
        {ch != null && <><span className={good ? 'up' : 'dn'}>{ch >= 0 ? '▲' : '▼'} {chTxt}</span><span>{BASIS[k.basis || 'ly']}</span></>}
        {k.sub && <span>{k.sub}</span>}
        {k.na && <span className="stale">{k.na}</span>}
      </div>
      {k.tgt != null && k.v != null && <div className="kc-t"><div className="bar-in"><i style={{ width: `${Math.max(0, Math.min(1, k.v / k.tgt)) * 100}%`, background: cls === 'ok' ? 'var(--pos)' : cls === 'warn' ? 'var(--warn)' : 'var(--neg)' }} /></div>{pct(k.v / k.tgt, 0)} of {fmt(k.unit, k.tgt)} target</div>}
      {k.spark && <Spark data={k.spark} color={cls === 'crit' ? 'var(--neg)' : 'var(--s1)'} />}
      <div className="kc-f"><span className={`st ${cls}`}>{label}</span><span>{k.stale ? <span className="stale">{k.stale}</span> : k.refresh}</span></div>
    </div>
  );
}
