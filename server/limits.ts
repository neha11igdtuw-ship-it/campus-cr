import { HttpError } from './http.ts';

/** Per-key counters in memory: at most `max` hits per window. Old keys are swept so the map cannot grow forever. */
const hits = new Map<string, { count: number; reset: number }>();

export function limit(key: string, max: number, windowMs = 15 * 60_000, message = 'Too many attempts. Try again in a few minutes.') {
  const now = Date.now();
  const a = hits.get(key);
  if (a && a.reset > now && a.count >= max) throw new HttpError(429, message);
  hits.set(key, a && a.reset > now ? { ...a, count: a.count + 1 } : { count: 1, reset: now + windowMs });
}

export const clearLimit = (key: string) => { hits.delete(key); };

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
}, 60_000).unref();
