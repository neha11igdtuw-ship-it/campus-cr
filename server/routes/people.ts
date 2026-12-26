import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.ts';
import { HttpError, requireRole, type User } from '../http.ts';

/**
 * Approval chain: a CR approves students of their own section, faculty approve CRs (and students),
 * the Dean approves anyone. Only the Dean changes roles.
 */
type Target = { id: number; role: string; section_id: number | null };
export function canApprove(approver: User, target: Target) {
  if (approver.id === target.id) return false;
  if (approver.role === 'dean') return true;
  if (approver.role === 'faculty') return target.role === 'cr' || target.role === 'student';
  if (approver.role === 'cr') return target.role === 'student' && target.section_id === approver.section_id;
  return false;
}

/** Who to ask, in words, for a pending account of this role. */
export const approverFor = (role: string) =>
  role === 'student' ? 'your CR (or any faculty member or the Dean)' : role === 'cr' ? 'any faculty member or the Dean' : 'the Dean';

const COLUMNS = `u.id, u.name, u.email, u.role, u.enrollment_no, u.status, u.created_at, u.section_id, s.name AS section
  FROM users u LEFT JOIN sections s ON s.id = u.section_id`;

export const peopleRouter = Router();
peopleRouter.use(requireRole('cr', 'faculty', 'dean'));

peopleRouter.get('/', async (req, res) => {
  const { status } = z.object({ status: z.enum(['pending', 'active', 'rejected']).default('pending') }).parse(req.query);
  const rows = await query<Target & Record<string, unknown>>(
    `SELECT ${COLUMNS} WHERE u.status = $1 ORDER BY u.created_at DESC LIMIT 1000`, [status]);
  res.json(rows.filter((p) => canApprove(req.user, p)));
});

// Opened from the link a pending person shares.
peopleRouter.get('/request/:token', async (req, res) => {
  const token = z.string().regex(/^[a-f0-9]{32}$/).parse(req.params.token);
  const [person] = await query<Target & Record<string, unknown>>(`SELECT ${COLUMNS} WHERE u.approve_token = $1`, [token]);
  if (!person) throw new HttpError(404, 'This request link is not valid. It may already have been handled.');
  const allowed = canApprove(req.user, person);
  res.json({
    ...person,
    email: allowed ? person.email : undefined,
    enrollment_no: allowed ? person.enrollment_no : undefined,
    canApprove: allowed,
    needs: approverFor(person.role as string),
  });
});

peopleRouter.post('/:id', async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const input = z.object({
    action: z.enum(['approve', 'reject']),
    role: z.enum(['student', 'cr', 'faculty', 'dean']).optional(),
  }).parse(req.body);
  if (id === req.user.id) throw new HttpError(400, 'You cannot change your own account');
  const [target] = await query<Target>('SELECT id, role, section_id FROM users WHERE id = $1', [id]);
  if (!target) throw new HttpError(404, 'Person not found');
  if (!canApprove(req.user, target)) throw new HttpError(403, `Only ${approverFor(target.role)} can approve this account`);
  if (input.role && input.role !== target.role && req.user.role !== 'dean') throw new HttpError(403, 'Only the Dean can change roles');

  const role = req.user.role === 'dean' ? input.role ?? target.role : target.role;
  await query(`UPDATE users SET status = $2, role = $3, approve_token = NULL WHERE id = $1`,
    [id, input.action === 'approve' ? 'active' : 'rejected', role]);
  if (input.action === 'reject') await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  res.json({ ok: true });
});
