import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = any>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      // Never leave a button spinning forever on bad campus Wi-Fi.
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new ApiError(0, (e as Error).name === 'TimeoutError' ? 'The server took too long. Check your connection and try again.' : 'Cannot reach the server. Check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/me' && !path.startsWith('/auth')) location.reload();
    throw new ApiError(res.status, data.error ?? 'Cannot reach the server');
  }
  return data as T;
}

/**
 * Load a GET endpoint, optionally refreshing while the page is open. Refreshing pauses while the tab is
 * hidden (saves phone data and battery) and catches up as soon as it is shown again.
 */
export function useLoad<T>(path: string, refreshMs?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    api<T>(path).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  }, [path]);
  useEffect(() => {
    setData(undefined);
    reload();
    if (!refreshMs) return;
    const id = setInterval(() => { if (!document.hidden) reload(); }, refreshMs);
    const onShow = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, [reload, refreshMs]);
  return { data, error, reload };
}

/** A value that settles after the user stops typing, so a search box does not fire a request per key. */
export function useDebounced<T>(value: T, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}
