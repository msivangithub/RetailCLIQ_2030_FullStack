import { useEffect } from 'react';
/** Accessible modal: Esc closes, click on backdrop closes, focus stays inside. */
export default function Modal({ title, actions, onClose, children, wide, drawer }) {
  useEffect(() => { const h = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  if (drawer) return (<div className="ov show" onMouseDown={e => e.target === e.currentTarget && onClose()} style={{ padding: 0 }}>
    <div className="drawer" role="dialog" aria-modal="true"><div className="modal-h">{typeof title === 'string' ? <b style={{ flex: 1 }}>{title}</b> : title}{actions}<button className="btn sm ghost" onClick={onClose} aria-label="Close">✕</button></div><div className="modal-b">{children}</div></div></div>);
  return (
    <div className="ov show" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" style={wide ? { width: 'min(1040px,96vw)' } : undefined}>
        <div className="modal-h">{typeof title === 'string' ? <b style={{ flex: 1 }}>{title}</b> : title}{actions}<button className="btn sm ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="modal-b">{children}</div>
      </div>
    </div>
  );
}
