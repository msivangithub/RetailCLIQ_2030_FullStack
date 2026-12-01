import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, auth, setToken, setContext, getContext, onSessionEnd } from '../api/client';

/**
 * Session + app context.
 *  user     : JWT claims returned by the API (role, modules, permissions, scope, tenant)
 *  boot     : /dashboard/bootstrap (server-filtered navigation, branches, layout)
 *  period / branch / tenantCode (licensee) are global filters attached to every API call.
 */
const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [boot, setBoot] = useState(null);
  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState(getContext());
  const [rev, setRev] = useState(0);          // bump to reload data after an action
  const [toast, setToast] = useState(null);

  const loadBoot = useCallback(async () => { const b = await api('/dashboard/bootstrap'); setBoot(b); return b; }, []);

  const signedIn = useCallback(async (j) => {
    setToken(j.accessToken); setUser(j.user);
    const tenantCode = j.user.tid ? null : (sessionStorage.getItem('rcq_tenant') || null);
    setContext({ tenantCode }); setFilters(getContext());
    const b = await loadBoot();
    if (b.layout?.period) { setContext({ period: b.layout.period }); setFilters(getContext()); }
    if (b.layout?.theme) document.documentElement.dataset.theme = b.layout.theme;
  }, [loadBoot]);

  useEffect(() => {
    onSessionEnd(() => { setToken(null); setUser(null); setBoot(null); });
    auth.refresh().then(signedIn).catch(() => {}).finally(() => setReady(true));
  }, [signedIn]);

  const login = async (tenantCode, loginName, password) => { const j = await auth.login({ tenantCode, loginName, password }); await signedIn(j); };
  const logout = async () => { await auth.logout(); setToken(null); setUser(null); setBoot(null); sessionStorage.removeItem('rcq_tenant'); setContext({ tenantCode: null, branch: 'ALL' }); };

  const setFilter = async (patch) => {
    setContext(patch); setFilters(getContext());
    if ('tenantCode' in patch) { if (patch.tenantCode) sessionStorage.setItem('rcq_tenant', patch.tenantCode); else sessionStorage.removeItem('rcq_tenant'); setContext({ branch: 'ALL' }); setFilters(getContext()); await loadBoot(); }
    setRev(r => r + 1);
  };
  const notify = (msg, kind = 'info') => { setToast({ msg, kind, at: Date.now() }); setTimeout(() => setToast(t => (t && Date.now() - t.at >= 3500 ? null : t)), 3600); };
  const can = p => !!user && (user.perms || []).includes(p);
  const reload = () => setRev(r => r + 1);

  const value = useMemo(() => ({ user, boot, ready, filters, rev, login, logout, setFilter, notify, toast, can, reload, loadBoot }), [user, boot, ready, filters, rev, toast]); // eslint-disable-line
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
