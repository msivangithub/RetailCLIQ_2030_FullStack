import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useApp } from '../auth/AuthContext';

/** GET with automatic reload when period / branch / tenant change (rev). */
export function useApi(path, query, deps = []) {
  const { rev } = useApp();
  const [state, set] = useState({ data: null, error: null, loading: true });
  const qk = JSON.stringify(query || {});
  useEffect(() => {
    if (!path) { set({ data: null, error: null, loading: false }); return undefined; }
    let live = true; set(s => ({ ...s, loading: true, error: null }));
    api(path, { query }).then(d => live && set({ data: d, error: null, loading: false })).catch(e => live && set({ data: null, error: e, loading: false }));
    return () => { live = false; };
  }, [path, qk, rev, ...deps]); // eslint-disable-line
  return state;
}
export const useDataset = (key, params) => useApi(key ? `/data/${key}` : null, params);
