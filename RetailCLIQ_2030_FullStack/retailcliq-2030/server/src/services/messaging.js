'use strict';
/**
 * Message centre (classic MyAccounts "SMS configuration / Send SMS / Mail" screens).
 * SMS: HTTP GET to the active gateway, built from its attribute/value columns
 *      (core.SmsGateway: Url?UserAttr=UserValue&PasswordAttr=…&MobileAttr=<n>&MessageAttr=<text>).
 * Mail: SMTP via nodemailer using core.MailConfig (default row).
 * SEND_MODE=log (default outside production) records to core.SmsLog without calling the provider.
 */
const nodemailer = require('nodemailer');
const db = require('../db/pool');
const { HttpError } = require('../middleware/core');
const { audit } = require('./audit');

const MODE = process.env.SEND_MODE || (process.env.NODE_ENV === 'production' ? 'live' : 'log');
const cleanMobile = m => String(m || '').replace(/\D/g, '').slice(-10);

function buildSmsUrl(g, mobile, text) {
  const u = new URL(g.Url);
  const set = (k, v) => { if (k) u.searchParams.set(k, v); };
  set(g.UserAttr, g.UserValue); set(g.PasswordAttr, g.PasswordValue); set(g.SenderAttr, g.SenderValue);
  set(g.ApiAttr, g.ApiValue); set(g.CountryCodeAttr, g.CountryCodeValue);
  set(g.MobileAttr, (g.PrefixCountryCode ? (g.CountryCodeValue || '91') : '') + mobile); set(g.MessageAttr, text);
  return u.toString();
}

async function sendSms(req, { mobiles, text, templateName }) {
  if (!text || !Array.isArray(mobiles) || !mobiles.length) throw new HttpError(400, 'mobiles[] and text are required');
  if (mobiles.length > 500) throw new HttpError(400, 'Max 500 recipients per request');
  const [g] = await db.query(req.db, `SELECT TOP 1 * FROM core.SmsGateway WHERE IsActive=1 ORDER BY GatewayId`);
  if (!g) throw new HttpError(400, 'No active SMS gateway configured');
  // consent + DND: skip numbers of members who have not opted in to SMS
  const optedOut = new Set((await db.query(req.db, `SELECT Mobile FROM dash.vw_Customer WHERE SmsConsent=0 AND Mobile IS NOT NULL`)).map(r => cleanMobile(r.Mobile)));
  const results = [];
  for (const m of mobiles.map(cleanMobile)) {
    if (m.length !== 10) { results.push({ mobile: m, status: 'Invalid' }); continue; }
    if (optedOut.has(m)) { results.push({ mobile: m, status: 'Skipped (no consent)' }); continue; }
    let status = 'Logged', ref = null;
    if (MODE === 'live') {
      try { const r = await fetch(buildSmsUrl(g, m, text), { method: 'GET' }); ref = (await r.text()).slice(0, 80); status = r.ok ? 'Sent' : 'Failed'; }
      catch (e) { status = 'Failed'; ref = e.message.slice(0, 80); }
    }
    await db.query(req.db, `INSERT core.SmsLog(Mobile,RecipientName,SentAt,GatewayName,TemplateName,Body,Status,ProviderRef,Responded,SentBy) VALUES(@m,NULL,SYSDATETIME(),@g,@t,@b,@s,@r,0,@u)`,
      { m, g: g.Name, t: templateName || null, b: text.slice(0, 1000), s: status, r: ref, u: req.user.name });
    results.push({ mobile: m, status });
  }
  await audit(req, { event: 'SMS_SEND', entity: templateName || 'adhoc', result: `${results.filter(r => /Sent|Logged/.test(r.status)).length}/${results.length}` });
  return { mode: MODE, results };
}

async function sendMail(req, { to, subject, html }) {
  if (!to || !subject) throw new HttpError(400, 'to and subject are required');
  const [c] = await db.query(req.db, `SELECT TOP 1 * FROM core.MailConfig ORDER BY IsDefault DESC, MailConfigId`);
  if (!c) throw new HttpError(400, 'No mail configuration');
  let info = { messageId: 'logged' };
  if (MODE === 'live') {
    const t = nodemailer.createTransport({ host: c.Host, port: c.Port, secure: c.Port === 465, auth: { user: c.UserName, pass: process.env.SMTP_PASSWORD || '' } });
    info = await t.sendMail({ from: c.FromAddress, to, subject, html });
  }
  await audit(req, { event: 'MAIL_SEND', entity: subject.slice(0, 80), result: info.messageId });
  return { mode: MODE, messageId: info.messageId };
}

module.exports = { sendSms, sendMail, buildSmsUrl };
