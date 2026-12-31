import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.ts';
import { HttpError, requireRole, type User } from '../http.ts';
import { limit } from '../limits.ts';

export const RESOLUTION_DAYS = 15;

export const grievancesRouter = Router();

const deanId = async (q: typeof query) => {
  const [dean] = await q(`SELECT id FROM users WHERE role = 'dean' AND status = 'active' ORDER BY id LIMIT 1`);
  if (!dean) throw new HttpError(500, 'No dean account is set up');
  return dean.id as number;
};

/**
 * Move every overdue, unresolved grievance to the dean. Safe to run any number of times, and from several
 * servers at once: the row update only matches grievances not yet escalated. Runs every minute in the
 * background, and before any action on a grievance, so pages never wait on it.
 */
export async function escalateOverdue(onlyId?: number): Promise<number> {
  return tx(async (q) => {
    // Nothing to escalate to until the Dean account exists.
    if (!(await q(`SELECT 1 FROM users WHERE role = 'dean' AND status = 'active' LIMIT 1`)).length) return 0;
    const rows = await q(
      `WITH moved AS (
         UPDATE grievances SET escalated_at = now(), assigned_to = $1
         WHERE escalated_at IS NULL AND status IN ('open','in_progress') AND due_at < now() AND ($3::int IS NULL OR id = $3) RETURNING id)
       INSERT INTO grievance_events (grievance_id, kind, note) SELECT id, 'escalated', $2 FROM moved RETURNING grievance_id`,
      [await deanId(q), `Not resolved within ${RESOLUTION_DAYS} days. Sent to the Dean as urgent.`, onlyId ?? null]);
    return rows.length;
  });
}

// A grievance is private: only its student, the assigned person, the category handler and the dean see it.
const VISIBLE = `($1 = 'dean' OR g.student_id = $2 OR g.assigned_to = $2 OR c.handler_id = $2)`;
const SELECT = `
  SELECT g.id, g.title, g.body, g.status, g.created_at, g.due_at, g.escalated_at, g.student_id, g.assigned_to,
         c.name AS category, s.name AS student, s.enrollment_no, a.name AS assignee,
         ceil(extract(epoch FROM g.due_at - now()) / 86400)::int AS days_left
  FROM grievances g JOIN grievance_categories c ON c.id = g.category_id
  JOIN users s ON s.id = g.student_id JOIN users a ON a.id = g.assigned_to`;

grievancesRouter.get('/categories', async (_req, res) => {
  res.json(await query(
    `SELECT c.id, c.name, c.handler_id, u.name AS handler FROM grievance_categories c JOIN users u ON u.id = c.handler_id ORDER BY c.name`));
});

// The Dean decides who handles each category, so grievances reach the right faculty member.
const Handler = z.object({ name: z.string().trim().min(2).max(60), handlerId: z.number().int() });
const checkHandler = async (id: number) => {
  const [u] = await query(`SELECT 1 FROM users WHERE id = $1 AND role IN ('faculty','dean') AND status = 'active'`, [id]);
  if (!u) throw new HttpError(400, 'Choose an approved faculty member or the Dean');
};
grievancesRouter.post('/categories', requireRole('dean'), async (req, res) => {
  const c = Handler.parse(req.body);
  await checkHandler(c.handlerId);
  try {
    const [row] = await query('INSERT INTO grievance_categories (name, handler_id) VALUES ($1,$2) RETURNING id', [c.name, c.handlerId]);
    res.status(201).json(row);
  } catch (err: any) {
    if (err.code === '23505') throw new HttpError(409, 'That category already exists');
    throw err;
  }
});
grievancesRouter.put('/categories/:id', requireRole('dean'), async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const { handlerId } = Handler.pick({ handlerId: true }).parse(req.body);
  await checkHandler(handlerId);
  // New grievances go to the new handler; open ones still with the old handler move too.
  await tx(async (q) => {
    const [old] = await q('SELECT handler_id FROM grievance_categories WHERE id = $1 FOR UPDATE', [id]);
    if (!old) throw new HttpError(404, 'Category not found');
    await q('UPDATE grievance_categories SET handler_id = $2 WHERE id = $1', [id, handlerId]);
    await q(`UPDATE grievances SET assigned_to = $3 WHERE category_id = $1 AND assigned_to = $2
             AND escalated_at IS NULL AND status IN ('open','in_progress','resolved')`, [id, old.handler_id, handlerId]);
  });
  res.json({ ok: true });
});

// Everything still active, plus the most recent closed ones (ask for more with ?closed=).
grievancesRouter.get('/', async (req, res) => {
  const closed = z.coerce.number().int().min(0).max(1000).default(20).parse(req.query.closed);
  const rows = await query(
    `(${SELECT} WHERE ${VISIBLE} AND g.status <> 'closed')
     UNION ALL
     (${SELECT} WHERE ${VISIBLE} AND g.status = 'closed' ORDER BY g.id DESC LIMIT $3 + 1)`,
    [req.user.role, req.user.id, closed]);
  const closedRows = rows.filter((g) => g.status === 'closed');
  const more = closedRows.length > closed;
  const list = rows.filter((g) => g.status !== 'closed').concat(closedRows.slice(0, closed));
  list.sort((a, b) =>
    Number(Boolean(b.escalated_at) && b.status !== 'resolved' && b.status !== 'closed') - Number(Boolean(a.escalated_at) && a.status !== 'resolved' && a.status !== 'closed')
    || Number(a.status === 'resolved' || a.status === 'closed') - Number(b.status === 'resolved' || b.status === 'closed')
    || (a.status === 'closed' ? b.id - a.id : +new Date(a.due_at) - +new Date(b.due_at)));
  res.setHeader('X-More-Closed', String(more));
  res.json(list);
});

async function load(id: number, user: User) {
  const [g] = await query(`${SELECT} WHERE ${VISIBLE} AND g.id = $3`, [user.role, user.id, id]);
  if (!g) throw new HttpError(404, 'Grievance not found');
  return g;
}

grievancesRouter.get('/:id', async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  await escalateOverdue(id); // just this one, so the page is up to date without waiting for the sweep
  const g = await load(id, req.user);
  const events = await query(
    `SELECT e.id, e.kind, e.note, e.created_at, u.name AS actor FROM grievance_events e
     LEFT JOIN users u ON u.id = e.actor_id WHERE e.grievance_id = $1 ORDER BY e.id`, [g.id]);
  res.json({ ...g, events });
});

grievancesRouter.post('/', requireRole('student', 'cr'), async (req, res) => {
  const input = z.object({
    categoryId: z.number().int(),
    title: z.string().trim().min(5).max(150),
    body: z.string().trim().min(10).max(4000),
    toDean: z.boolean().default(false),
  }).parse(req.body);
  limit(`grievance:${req.user.id}`, 10, 24 * 3600_000, 'You can raise up to 10 grievances a day. Add to an existing one instead.');

  const id = await tx(async (q) => {
    const [cat] = await q('SELECT handler_id FROM grievance_categories WHERE id = $1', [input.categoryId]);
    if (!cat) throw new HttpError(400, 'Unknown category');
    const assignee = input.toDean ? await deanId(q) : cat.handler_id;
    const [g] = await q(
      `INSERT INTO grievances (student_id, category_id, title, body, assigned_to, due_at)
       VALUES ($1,$2,$3,$4,$5, now() + make_interval(days => $6)) RETURNING id`,
      [req.user.id, input.categoryId, input.title, input.body, assignee, RESOLUTION_DAYS]);
    await q(`INSERT INTO grievance_events (grievance_id, actor_id, kind) VALUES ($1,$2,'submitted')`, [g.id, req.user.id]);
    return g.id;
  });
  res.status(201).json({ id });
});

/**
 * reply   – anyone who can see it adds a note
 * start   – assignee marks it in progress
 * resolve – assignee (or dean) records the solution
 * accept  – student confirms the solution
 * reject  – student says it is not solved; a second rejection, or one past the deadline, goes to the dean
 * withdraw – student closes their own grievance that is no longer needed
 */
grievancesRouter.post('/:id/action', async (req, res) => {
  const { action, note } = z.object({
    action: z.enum(['reply', 'start', 'resolve', 'accept', 'reject', 'withdraw']),
    note: z.string().trim().max(2000).default(''),
  }).parse(req.body);
  const id = z.coerce.number().int().parse(req.params.id);
  await escalateOverdue(id);
  const g = await load(id, req.user);
  const me = req.user;
  const handles = g.assigned_to === me.id || me.role === 'dean';
  const owns = g.student_id === me.id;
  const active = g.status === 'open' || g.status === 'in_progress';

  const allowed = {
    reply: g.status !== 'closed',
    start: handles && g.status === 'open',
    resolve: handles && active,
    accept: owns && g.status === 'resolved',
    reject: owns && g.status === 'resolved',
    withdraw: owns && active,
  }[action];
  if (!allowed) throw new HttpError(403, 'That action is not available on this grievance');
  if (['reply', 'resolve', 'reject'].includes(action) && !note) throw new HttpError(400, 'Please write a short note');

  await tx(async (q) => {
    const log = (actor: number | null, kind: string, text: string) =>
      q('INSERT INTO grievance_events (grievance_id, actor_id, kind, note) VALUES ($1,$2,$3,$4)', [g.id, actor, kind, text]);
    // Guard on the status we authorised against, so two simultaneous actions cannot both apply.
    const move = async (set: string, params: unknown[] = []) => {
      const rows = await q(`UPDATE grievances SET ${set} WHERE id = $1 AND status = $2 RETURNING id`, [g.id, g.status, ...params]);
      if (!rows.length) throw new HttpError(409, 'This grievance just changed. Reload and try again.');
    };
    if (action === 'start') await move(`status = 'in_progress'`);
    if (action === 'resolve') await move(`status = 'resolved'`);
    if (action === 'accept' || action === 'withdraw') await move(`status = 'closed'`);
    if (action === 'reject') await move(`status = 'open', rejections = rejections + 1`);
    await log(me.id, action, note);

    if (action === 'reject') {
      const rows = await q(
        `UPDATE grievances SET escalated_at = now(), assigned_to = $2
         WHERE id = $1 AND escalated_at IS NULL AND (rejections >= 2 OR due_at < now()) RETURNING id`,
        [g.id, await deanId(q)]);
      if (rows.length) await log(null, 'escalated', 'Solution rejected. Sent to the Dean as urgent.');
    }
  });
  res.json({ ok: true });
});
