/**
 * API client
 *  - access token kept in memory only (never localStorage)
 *  - refresh token is an httpOnly cookie; on 401 we call /auth/refresh once and retry
 *  - global query (period, branch) and the licensee's selected tenant are attached automatically
 */
let accessToken = null;
let refreshing = null;
let ctx = { period: 'l30', from: null, to: null, branch: 'ALL', tenantCode: null };
let onLogout = () => {};

export const setToken = t => { accessToken = t; };
export const setContext = c => { ctx = { ...ctx, ...c }; };
export const getContext = () => ctx;
export const onSessionEnd = fn => { onLogout = fn; };

export class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

function qs(extra = {}, withCtx = true) {
  const p = new URLSearchParams();
  if (withCtx) {
    p.set('period', ctx.period);
    if (ctx.period === 'custom' && ctx.from && ctx.to) { p.set('from', ctx.from); p.set('to', ctx.to); }
    if (ctx.branch && ctx.branch !== 'ALL') p.set('branch', ctx.branch);
  }
  Object.entries(extra).forEach(([k, v]) => { if (v != null && v !== '') p.set(k, v); });
  const s = p.toString(); return s ? `?${s}` : '';
}

async function refresh() {
  if (!refreshing) {
    refreshing = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      .then(async r => { if (!r.ok) throw new ApiError(401, 'SESSION', 'Session expired'); const j = await r.json(); accessToken = j.accessToken; return j; })
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}

export async function api(path, { method = 'GET', body, query, raw = false, noCtx = false, retry = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (ctx.tenantCode) headers['X-Tenant-Code'] = ctx.tenantCode;
  const url = `/api/v1${path}${qs(query, !noCtx && !path.startsWith('/auth/'))}`;
  const r = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && retry && !path.startsWith('/auth/')) {
    try { await refresh(); } catch { onLogout(); throw new ApiError(401, 'SESSION', 'Session expired — please sign in again'); }
    return api(path, { method, body, query, raw, noCtx, retry: false });
  }
  if (raw) { if (!r.ok) throw new ApiError(r.status, 'HTTP', `Request failed (${r.status})`); return r; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.error?.code || 'HTTP', j.error?.message || `Request failed (${r.status})`);
  return j;
}

export const auth = {
  login: b => api('/auth/login', { method: 'POST', body: b, retry: false }),
  refresh,
  logout: () => api('/auth/logout', { method: 'POST', body: {}, retry: false }).catch(() => {}),
  demoLogins: () => api('/auth/demo-logins', { noCtx: true, retry: false })
};

export async function download(path, filename) {
  const r = await api(path, { raw: true });
  const blob = await r.blob(); const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
