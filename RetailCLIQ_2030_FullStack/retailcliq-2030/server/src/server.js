'use strict';
const env = require('./config/env');
const { createApp } = require('./app');
const db = require('./db/pool');

const app = createApp();
const server = app.listen(env.port, () => console.log(`[api] RetailCLIQ 2030 API on http://localhost:${env.port} (${env.nodeEnv})`)); // eslint-disable-line no-console
const shutdown = async sig => { console.log(`[api] ${sig} — closing`); server.close(); await db.closeAll(); process.exit(0); }; // eslint-disable-line no-console
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
