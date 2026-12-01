'use strict';
const crypto = require('crypto');
const db = require('../db/pool');

/** Write to the tenant audit log (dash.DashboardAuditLog). Never throws. */
async function audit(req, { event, entity = null, result = null, widget = null, action = null, before = null, after = null }) {
  if (!req.db) return null;
  const correlationId = req.correlationId || crypto.randomBytes(6).toString('hex');
  try {
    await db.query(req.db, `INSERT dash.DashboardAuditLog(UserId,UserName,EventType,WidgetKey,ActionKey,EntityRef,Result,BeforeJson,AfterJson,CorrelationId,Ip)
      VALUES(@uid,@un,@ev,@w,@a,@e,@r,@b,@af,@c,@ip)`, {
      uid: req.user ? req.user.sub : null, un: req.user ? (req.platformImpersonation ? `${req.user.name} (licensee)` : req.user.name) : 'system',
      ev: event, w: widget, a: action, e: entity ? String(entity).slice(0, 300) : null, r: result,
      b: before ? JSON.stringify(before) : null, af: after ? JSON.stringify(after) : null, c: correlationId, ip: req.ip
    });
  } catch (e) { console.error('[audit] failed', e.message); } // eslint-disable-line no-console
  return correlationId;
}

/** Platform-level security events (login, lockout, tenant switch). */
async function authEvent({ tenantId = null, userId = null, login = null, type, ip = null, ua = null, detail = null }) {
  try {
    await db.query(db.platformPool(), `INSERT plat.AuthEvent(TenantId,UserId,LoginName,EventType,Ip,UserAgent,Detail) VALUES(@t,@u,@l,@e,@ip,@ua,@d)`,
      { t: tenantId, u: userId, l: login, e: type, ip, ua: ua ? String(ua).slice(0, 300) : null, d: detail });
  } catch (e) { console.error('[authEvent] failed', e.message); } // eslint-disable-line no-console
}

module.exports = { audit, authEvent };
