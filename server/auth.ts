import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { query } from './db.ts';
import { HttpError, type User } from './http.ts';

/** Only addresses at the college's domain can sign up. */
export const EMAIL_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN ?? 'igdtuw.ac.in').toLowerCase();

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const readToken = (req: Request) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
const cookie = (value: string, maxAge: number) =>
  `sid=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}` +
  (process.env.NODE_ENV === 'production' ? '; Secure' : '');

/** Per-key counter: at most `max` tries per 15 minutes. */
const attempts = new Map<string, { count: number; reset: number }>();
function limit(key: string, max: number) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.reset > now && a.count >= max) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  attempts.set(key, a && a.reset > now ? { ...a, count: a.count + 1 } : { count: 1, reset: now + 15 * 60_000 });
}

async function startSession(res: Response, userId: number) {
  const token = randomBytes(32).toString('hex');
  await query(`INSERT INTO sessions VALUES ($1, $2, now() + interval '7 days')`, [sha(token), userId]);
  await query(`DELETE FROM sessions WHERE expires_at < now()`);
  res.setHeader('Set-Cookie', cookie(token, 7 * 86400));
}

const Password = z.string().min(8, 'Use at least 8 characters').max(200);

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const key = `${req.ip}:${email.toLowerCase()}`;
  limit(key, 10);
  const [row] = await query('SELECT * FROM users WHERE email = lower($1)', [email]);
  if (!row || !verifyPassword(password, row.password_hash)) throw new HttpError(401, 'Wrong email or password');
  if (row.status === 'rejected') throw new HttpError(403, 'This account was not approved. Contact your CR or the Dean.');
  attempts.delete(key);
  await startSession(res, row.id);
  res.json({ ok: true });
});

// Public list of sections for the sign-up form.
authRouter.get('/sections', async (_req, res) => {
  res.json({ domain: EMAIL_DOMAIN, sections: await query('SELECT id, name FROM sections ORDER BY name') });
});

/** Students sign up with their college email; the account waits until their CR or the Dean approves it. */
authRouter.post('/signup', async (req, res) => {
  limit(`signup:${req.ip}`, 5);
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email(),
    enrollmentNo: z.string().trim().min(3).max(30),
    sectionId: z.number().int(),
    password: Password,
  }).parse(req.body);
  if (!input.email.endsWith(`@${EMAIL_DOMAIN}`)) throw new HttpError(400, `Use your college email (@${EMAIL_DOMAIN})`);
  try {
    const [user] = await query(
      `INSERT INTO users (name, email, password_hash, role, section_id, enrollment_no, status)
       VALUES ($1,$2,$3,'student',$4,$5,'pending') RETURNING id`,
      [input.name, input.email, hashPassword(input.password), input.sectionId, input.enrollmentNo]);
    await startSession(res, user.id);
  } catch (err: any) {
    if (err.code === '23505') throw new HttpError(409, 'An account with this email or enrollment number already exists');
    throw err;
  }
  res.status(201).json({ ok: true });
});

authRouter.post('/logout', async (req, res) => {
  const token = readToken(req);
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  res.setHeader('Set-Cookie', cookie('', 0));
  res.json({ ok: true });
});

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  const [user] = token
    ? await query<User>(
        `SELECT u.id, u.name, u.email, u.role, u.section_id, u.status FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [sha(token)])
    : [];
  if (!user) throw new HttpError(401, 'Please sign in');
  req.user = user;
  next();
}

/** Everything except /me, logout and password change needs an approved account. */
export function requireActive(req: Request, _res: Response, next: NextFunction) {
  if (req.user.status !== 'active') throw new HttpError(403, 'Your account is waiting for approval by your CR or the Dean');
  next();
}

export const accountRouter = Router();

accountRouter.post('/password', async (req, res) => {
  const { current, next } = z.object({ current: z.string().min(1), next: Password }).parse(req.body);
  limit(`pw:${req.user.id}`, 10);
  const [row] = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!verifyPassword(current, row.password_hash)) throw new HttpError(400, 'Current password is wrong');
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, hashPassword(next)]);
  // Sign out other devices.
  const token = readToken(req)!;
  await query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, sha(token)]);
  res.json({ ok: true });
});
