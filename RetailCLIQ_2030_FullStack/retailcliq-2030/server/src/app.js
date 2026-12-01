'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const env = require('./config/env');
const { requireAuth, resolveTenant, resolveScope, errorHandler } = require('./middleware/core');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: env.corsOrigin, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => { req.correlationId = crypto.randomBytes(6).toString('hex'); res.setHeader('X-Correlation-Id', req.correlationId); next(); });

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/v1/auth', require('./routes/auth.routes'));

  // every route below: authenticated → tenant resolved from token → branch scope + period resolved
  const secured = express.Router();
  secured.use(requireAuth, resolveTenant, resolveScope);
  secured.use('/dashboard', require('./routes/dashboard.routes'));
  secured.use('/data', require('./routes/data.routes'));
  secured.use('/', require('./routes/actions.routes'));
  secured.use('/', require('./routes/admin.routes'));
  app.use('/api/v1', secured);

  // serve the built React app (client/dist) when present — single deployable
  const dist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }));
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
