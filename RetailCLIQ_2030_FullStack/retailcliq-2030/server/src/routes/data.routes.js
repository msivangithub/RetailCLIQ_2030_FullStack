'use strict';
/**
 * GET  /data                list datasets visible to the user (metadata)
 * GET  /data/:key           rows for a grid / chart (scope, period, PII rules applied server-side)
 * GET  /data/:key/export    CSV export — requires dashboard.export, audited, PII masked unless permitted
 */
const express = require('express');
const { asyncH, HttpError, can } = require('../middleware/core'); // eslint-disable-line no-unused-vars
const datasets = require('../catalog/datasets');
const kpiService = require('../services/kpiService');
const { audit } = require('../services/audit');

const router = express.Router();
const getQ = req => () => kpiService.snapshotFor(req);

router.get('/', asyncH(async (req, res) => {
  res.json({ datasets: datasets.list().filter(d => datasets.canReadDataset(req, datasets.REG[d.key])) });
}));

router.get('/:key', asyncH(async (req, res) => {
  res.json(await datasets.run(req, req.params.key, { getQ: getQ(req) }));
}));

const csvCell = v => { if (v == null) return ''; const s = v instanceof Date ? v.toISOString() : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
router.get('/:key/export', asyncH(async (req, res) => {
  if (!can(req, 'dashboard.export')) throw new HttpError(403, 'Missing permission dashboard.export', 'FORBIDDEN');
  const out = await datasets.run(req, req.params.key, { getQ: getQ(req) });
  const cols = out.columns;
  const csv = [cols.map(c => csvCell(c.h)).join(','), ...out.rows.map(r => cols.map(c => csvCell(r[c.k])).join(','))].join('\r\n');
  await audit(req, { event: 'DATA_EXPORT', widget: req.params.key, entity: `${out.rows.length} rows`, result: out.masked ? 'PII masked' : 'PII visible' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.key.replace(/[^\w.-]/g, '_')}.csv"`);
  res.send('﻿' + csv);
}));

module.exports = router;
