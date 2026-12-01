'use strict';
/**
 * Governed actions & approvals (blueprint §11):
 *   POST /actions/:key/preview      validate + show impact, no write
 *   POST /actions/:key/submit       create ApprovalRequest (maker)
 *   GET  /approvals?status=Open     requests routed to my role (and branch scope)
 *   POST /approvals/:no/decide      approve | reject (checker) → execute in one transaction → audit
 */
const express = require('express');
const { z } = require('zod');
const { asyncH, requireTenant } = require('../middleware/core');
const approvals = require('../services/approvals');

const router = express.Router();

const Payload = z.object({ payload: z.record(z.any()).default({}), title: z.string().max(100).optional(), slaHours: z.number().int().min(1).max(240).optional() });

router.post('/actions/:key/preview', requireTenant, asyncH(async (req, res) => { const b = Payload.parse(req.body || {}); res.json(await approvals.preview(req, req.params.key, b.payload)); }));
router.post('/actions/:key/submit', requireTenant, asyncH(async (req, res) => { const b = Payload.parse(req.body || {}); res.status(201).json(await approvals.submit(req, req.params.key, b.payload, b)); }));

router.get('/approvals', requireTenant, asyncH(async (req, res) => {
  const st = ['Open', 'Decided', 'All'].includes(req.query.status) ? req.query.status : 'Open';
  const rows = await approvals.list(req, st);
  res.json({ approvals: rows.map(r => ({ ...r, checks: r.ChecksJson ? JSON.parse(r.ChecksJson) : [] })) });
}));
router.post('/approvals/:no/decide', requireTenant, asyncH(async (req, res) => {
  const b = z.object({ decision: z.enum(['approve', 'reject']), comment: z.string().max(400).optional(), idempotencyKey: z.string().max(100).optional() }).parse(req.body);
  res.json(await approvals.decide(req, req.params.no, b.decision, b.comment, b.idempotencyKey));
}));

module.exports = router;
