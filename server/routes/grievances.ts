import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.ts';
import { HttpError, requireRole, type User } from '../http.ts';

export const RESOLUTION_DAYS = 15;

export const grievancesRouter = Router();

const deanId = async (q: typeof query) => {
  const [dean] = await q(`SELECT id FROM users WHERE role = 'dean' AND status = 'active' ORDER BY id LIMIT 1`);
  if (!dean) throw new HttpError(500, 'No dean account is set up');
  return dean.id as number;
};

/** Move every overdue, unresolved grievance to the dean. Safe to run any number of times. */
export async function escalateOverdue(): Promise<number> {
  return tx(async (q) => {
    // Nothing to escalate to until the Dean account exists.
    if (!(await q(`SELECT 1 FROM users WHERE role = 'dean' AND status = 'active' LIMIT 1`)).length) return 0;
    const rows = await q(
      `UPDATE grievances SET escalated_at = now(), assigned_to = $1
       WHERE escalated_at IS NULL AND status IN ('open','in_progress') AND due_at < now() RETURNING id`,
      [await deanId(q)]);
    for (const { id } of rows) {
      await q(`INSERT INTO grievance_events (grievance_id, kind, note) VALUES ($1, 'escalated', $2)`,
        [id, `Not resolved within ${RESOLUTION_DAYS} days. Sent to the Dean as urgent.`]);
    }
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
    `SELECT c.id, c.name, u.name AS handler FROM grievance_categories c JOIN users u ON u.id = c.handler_id ORDER BY c.name`));
});

grievancesRouter.get('/', async (req, res) => {
  await escalateOverdue();
  res.json(await query(
    `${SELECT} WHERE ${VISIBLE}
     ORDER BY (g.escalated_at IS NOT NULL AND g.status IN ('open','in_progress')) DESC,
              (g.status IN ('resolved','closed')), g.due_at`,
    [req.user.role, req.user.id]));
});

async function load(id: number, user: User) {
  const [g] = await query(`${SELECT} WHERE ${VISIBLE} AND g.id = $3`, [user.role, user.id, id]);
  if (!g) throw new HttpError(404, 'Grievance not found');
  return g;
}

grievancesRouter.get('/:id', async (req, res) => {
  await escalateOverdue();
  const g = await load(z.coerce.number().int().parse(req.params.id), req.user);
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
 */
grievancesRouter.post('/:id/action', async (req, res) => {
  const { action, note } = z.object({
    action: z.enum(['reply', 'start', 'resolve', 'accept', 'reject']),
    note: z.string().trim().max(2000).default(''),
  }).parse(req.body);
  await escalateOverdue();
  const g = await load(z.coerce.number().int().parse(req.params.id), req.user);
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
    if (action === 'accept') await move(`status = 'closed'`);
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
