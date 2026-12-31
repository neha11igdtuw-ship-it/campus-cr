import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { accountRouter, authenticate, authRouter, requireActive } from './auth.ts';
import { query } from './db.ts';
import { HttpError } from './http.ts';
import { limit } from './limits.ts';
import { examsRouter } from './routes/exams.ts';
import { grievancesRouter } from './routes/grievances.ts';
import { onlineRouter } from './routes/online.ts';
import { roomsRouter } from './routes/rooms.ts';
import { timetableRouter } from './routes/timetable.ts';
import { usageRouter } from './routes/usage.ts';
import { peopleRouter } from './routes/people.ts';

export const app = express();
// Behind the host's proxy: use the real client IP for rate limits.
app.set('trust proxy', 1);
app.disable('x-powered-by');
const production = process.env.NODE_ENV === 'production';

// One JSON line per request; slow ones are flagged so they are easy to find in the host's logs.
app.use((req, res, next) => {
  const start = performance.now();
  res.on('finish', () => {
    if (req.path === '/healthz') return;
    const ms = Math.round(performance.now() - start);
    const level = res.statusCode >= 500 ? 'error' : ms > 1000 ? 'warn' : 'info';
    if (level === 'info' && !req.path.startsWith('/api')) return;
    console.log(JSON.stringify({ level, method: req.method, path: req.path, status: res.statusCode, ms, user: req.user?.id }));
  });
  next();
});

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
// Health check for the host: also checks the database, so a deploy that cannot reach it never goes live.
app.get('/healthz', async (_req, res) => {
  try { await query('SELECT 1'); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
});
app.use(compression());
app.use(express.json({ limit: '1mb' }));

// CSRF guard: a cross-site HTML form cannot send application/json.
app.use('/api', (req, _res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) throw new HttpError(415, 'Send JSON');
  next();
});

app.use('/api/auth', authRouter);
app.use('/api', authenticate);
app.get('/api/me', async (req, res) => {
  if (req.user.status !== 'pending') return void res.json(req.user);
  // A pending account gets the link to send to whoever can approve it.
  const [row] = await query(
    `SELECT u.approve_token, s.name AS section FROM users u LEFT JOIN sections s ON s.id = u.section_id WHERE u.id = $1`, [req.user.id]);
  res.json({ ...req.user, approveToken: row.approve_token, section: row.section });
});
app.use('/api/account', accountRouter);
app.use('/api', requireActive);
// Writes per person: generous for real use, stops scripts flooding reports or forms.
app.use('/api', (req, _res, next) => {
  if (req.method !== 'GET') limit(`write:${req.user.id}`, 60, 60_000, 'You are doing that too fast. Wait a minute and try again.');
  next();
});
app.get('/api/meta', async (_req, res) => {
  res.json({
    sections: await query('SELECT id, name FROM sections ORDER BY name'),
    rooms: await query('SELECT id, name FROM rooms ORDER BY name'),
    faculty: await query(`SELECT id, name FROM users WHERE role = 'faculty' AND status = 'active' ORDER BY name`),
  });
});
app.use('/api/rooms', roomsRouter);
app.use('/api/timetable', timetableRouter);
app.use('/api/grievances', grievancesRouter);
app.use('/api/online', onlineRouter);
app.use('/api/exams', examsRouter);
app.use('/api/usage', usageRouter);
app.use('/api/people', peopleRouter);
app.use('/api', () => { throw new HttpError(404, 'Not found'); });

const dist = fileURLToPath(new URL('../web/dist', import.meta.url));
if (production && existsSync(dist)) {
  // Built files have content hashes in their names, so they can be cached for a year.
  app.use('/assets', express.static(`${dist}/assets`, { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => { res.sendFile(`${dist}/index.html`); });
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) {
    const i = err.issues[0];
    return res.status(400).json({ error: `${i.path.join('.') || 'input'}: ${i.message}` });
  }
  if (err.code === '23P01') return res.status(409).json({ error: 'That time slot is already taken' });
  if (err.code === '23503') return res.status(400).json({ error: 'Unknown room, section or person' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(JSON.stringify({ level: 'error', msg: err.message, code: err.code, stack: err.stack }));
  if (err.code === '57014') return res.status(503).json({ error: 'The server is busy. Try again in a moment.' });
  res.status(500).json({ error: 'Something went wrong' });
});
