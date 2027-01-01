import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { query } from './db.ts';
import { HttpError, type User } from './http.ts';
import { clearLimit, limit } from './limits.ts';

/** If ALLOWED_EMAIL_DOMAIN is set (e.g. igdtuw.ac.in), only addresses there can sign up. Unset: any email. */
export const emailDomain = () => (process.env.ALLOWED_EMAIL_DOMAIN ?? '').trim().toLowerCase().replace(/^@/, '');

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

async function startSession(res: Response, userId: number) {
  const token = randomBytes(32).toString('hex');
  await query(`INSERT INTO sessions VALUES ($1, $2, now() + interval '7 days')`, [sha(token), userId]);
  res.setHeader('Set-Cookie', cookie(token, 7 * 86400));
}

const Password = z.string().min(8, 'Use at least 8 characters').max(200);

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const key = `${req.ip}:${email.toLowerCase()}`;
  limit(key, 10, undefined, 'Too many attempts. Try again in 15 minutes.');
  const [row] = await query('SELECT * FROM users WHERE email = lower($1)', [email]);
  if (!row || !verifyPassword(password, row.password_hash)) throw new HttpError(401, 'Wrong email or password');
  if (row.status === 'rejected') throw new HttpError(403, 'This account was not approved. Contact your CR or the Dean.');
  clearLimit(key);
  await startSession(res, row.id);
  res.json({ ok: true });
});

// Public list of sections for the sign-up form.
authRouter.get('/sections', async (_req, res) => {
  res.json({ domain: emailDomain() || null, sections: await query('SELECT id, name FROM sections ORDER BY name') });
});

/**
 * Anyone with a college email signs up as a student, CR or faculty member. The account waits until
 * someone one level up approves it: a CR of the same section for students, faculty for CRs, the Dean for faculty.
 */
authRouter.post('/signup', async (req, res) => {
  // Generous: a whole class may sign up at once from the campus network, which shares one IP.
  limit(`signup:${req.ip}`, 100);
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email(),
    role: z.enum(['student', 'cr', 'faculty']).default('student'),
    enrollmentNo: z.string().trim().max(30).optional(),
    sectionId: z.number().int().optional(),
    password: Password,
  }).parse(req.body);
  const domain = emailDomain();
  if (domain && !input.email.endsWith(`@${domain}`)) throw new HttpError(400, `Use your college email (@${domain})`);
  const isStudent = input.role !== 'faculty';
  if (isStudent && !input.sectionId) throw new HttpError(400, 'Choose your section');
  if (isStudent && (input.enrollmentNo ?? '').length < 3) throw new HttpError(400, 'Enter your enrollment number');
  try {
    const [user] = await query(
      `INSERT INTO users (name, email, password_hash, role, section_id, enrollment_no, status, approve_token)
       VALUES ($1,$2,$3,$4,$5,$6,'pending',$7) RETURNING id`,
      [input.name, input.email, hashPassword(input.password), input.role,
       isStudent ? input.sectionId : null, isStudent ? input.enrollmentNo : null, randomBytes(16).toString('hex')]);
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

/** DPDP: a person can erase their own account. Personal details are wiped; grievances keep an anonymous author. */
accountRouter.post('/delete', async (req, res) => {
  const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
  limit(`pw:${req.user.id}`, 10);
  if (req.user.role === 'dean') {
    const [{ n }] = await query(`SELECT count(*)::int AS n FROM users WHERE role = 'dean' AND status = 'active'`);
    if (n <= 1) throw new HttpError(400, 'You are the only Dean. Make someone else Dean before deleting this account.');
  }
  const [row] = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!verifyPassword(password, row.password_hash)) throw new HttpError(400, 'Password is wrong');
  await eraseUser(req.user.id);
  res.setHeader('Set-Cookie', cookie('', 0));
  res.json({ ok: true });
});

/** Replace a person's details with placeholders and sign them out everywhere. Records that point at them stay valid. */
export async function eraseUser(id: number) {
  await query(
    `UPDATE users SET name = 'Deleted user', email = 'deleted-' || id || '@invalid', enrollment_no = NULL,
            password_hash = $2, status = 'rejected', approve_token = NULL, section_id = NULL
     WHERE id = $1`, [id, hashPassword(randomBytes(32).toString('hex'))]);
  await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  await query('DELETE FROM exam_seats WHERE student_id = $1', [id]);
  await query('UPDATE timetable_teachers SET faculty_id = NULL WHERE faculty_id = $1', [id]);
  // Work they handled goes to the Dean so nothing is left with nobody.
  const dean = `(SELECT id FROM users WHERE role = 'dean' AND status = 'active' AND id <> $1 ORDER BY id LIMIT 1)`;
  await query(`UPDATE grievance_categories SET handler_id = ${dean} WHERE handler_id = $1 AND ${dean} IS NOT NULL`, [id]);
  await query(`UPDATE grievances SET assigned_to = ${dean}
               WHERE assigned_to = $1 AND status IN ('open','in_progress','resolved') AND ${dean} IS NOT NULL`, [id]);
}
