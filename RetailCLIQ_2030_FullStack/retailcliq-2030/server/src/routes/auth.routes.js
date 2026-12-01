'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const env = require('../config/env');
const auth = require('../services/authService');
const { asyncH, requireAuth, HttpError } = require('../middleware/core');

const router = express.Router();
const COOKIE = 'rcq_rt';
const cookieOpts = () => ({ httpOnly: true, secure: env.cookieSecure, sameSite: 'strict', path: '/api/v1/auth', maxAge: env.refreshTtlDays * 86400000 });

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: { code: 'RATE_LIMIT', message: 'Too many login attempts, try again later' } } });

const LoginBody = z.object({ tenantCode: z.string().trim().max(30).optional().default('PLATFORM'), loginName: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

router.post('/login', loginLimiter, asyncH(async (req, res) => {
  const parsed = LoginBody.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(400, 'Invalid login request');
  const out = await auth.login({ ...parsed.data, ip: req.ip, ua: req.headers['user-agent'] });
  res.cookie(COOKIE, out.refresh, cookieOpts());
  res.json({ accessToken: out.accessToken, user: out.user });
}));

router.post('/refresh', asyncH(async (req, res) => {
  const out = await auth.refresh(req.cookies[COOKIE], req.ip);
  res.cookie(COOKIE, out.refresh, cookieOpts());
  res.json({ accessToken: out.accessToken, user: out.user });
}));

router.post('/logout', asyncH(async (req, res) => {
  await auth.logout(req.cookies[COOKIE]);
  res.clearCookie(COOKIE, { path: '/api/v1/auth' });
  res.json({ ok: true });
}));

router.get('/me', requireAuth, (req, res) => { const { permSet, ...u } = req.user; res.json({ user: u }); });

/* Development helper: list demo users of the demo tenant (never enabled in production). */
router.get('/demo-logins', asyncH(async (_req, res) => {
  if (!env.demo.exposeLogins) return res.json({ enabled: false, users: [] });
  res.json({ enabled: true, password: env.demo.password, users: await auth.demoLogins() });
}));

module.exports = router;
