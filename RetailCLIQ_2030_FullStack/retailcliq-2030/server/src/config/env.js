'use strict';
require('dotenv').config();

const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes)$/i.test(String(v)));
const int = (v, d) => (v == null || v === '' || Number.isNaN(+v) ? d : +v);

const env = {
  port: int(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: (process.env.NODE_ENV || '') === 'production',
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim()),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshTtlDays: int(process.env.REFRESH_TTL_DAYS, 7),
  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  db: {
    server: process.env.DB_SERVER || 'localhost',
    port: int(process.env.DB_PORT, 1433),
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || '',
    encrypt: bool(process.env.DB_ENCRYPT, false),
    trustServerCertificate: bool(process.env.DB_TRUST_CERT, true),
    platformDb: process.env.PLATFORM_DB || 'RCQ_Platform'
  },
  demo: {
    tenantCode: process.env.DEMO_TENANT_CODE || 'MSD',
    tenantDb: process.env.DEMO_TENANT_DB || 'RCQ_T_MSD',
    password: process.env.DEMO_PASSWORD || 'Demo@1234',
    exposeLogins: bool(process.env.EXPOSE_DEMO_LOGINS, false) && (process.env.NODE_ENV || '') !== 'production'
  },
  security: {
    maxFailedLogins: int(process.env.MAX_FAILED_LOGINS, 5),
    lockMinutes: int(process.env.LOCK_MINUTES, 15)
  }
};

if (!env.jwtSecret || env.jwtSecret.length < 32) {
  if (env.isProd) throw new Error('JWT_SECRET must be set (>= 32 chars) in production');
  // eslint-disable-next-line no-console
  console.warn('[config] JWT_SECRET is missing/short — using an insecure development secret');
  env.jwtSecret = env.jwtSecret || 'dev-only-insecure-secret-change-me-0123456789abcdef';
}

module.exports = env;
