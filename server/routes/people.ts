import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.ts';
import { eraseUser } from '../auth.ts';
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

const COLUMNS = `u.id, u.name, u.email, u.role, u.enrollment_no, u.status, u.created_at, u.section_id, s.name AS section,
  u.decided_at, d.name AS decided_by
  FROM users u LEFT JOIN sections s ON s.id = u.section_id LEFT JOIN users d ON d.id = u.decided_by`;

/** canApprove() as SQL, so the database does the filtering and paging. $1 role, $2 id, $3 section. */
const SCOPE = `u.id <> $2 AND ($1 = 'dean' OR ($1 = 'faculty' AND u.role IN ('cr','student'))
  OR ($1 = 'cr' AND u.role = 'student' AND u.section_id = $3))`;

export const peopleRouter = Router();
peopleRouter.use(requireRole('cr', 'faculty', 'dean'));

// ?status=, ?q= (name, email or enrollment no.), ?offset=; 50 at a time.
peopleRouter.get('/', async (req, res) => {
  const { status, q, offset } = z.object({
    status: z.enum(['pending', 'active', 'rejected']).default('pending'),
    q: z.string().trim().max(100).default(''),
    offset: z.coerce.number().int().min(0).default(0),
  }).parse(req.query);
  const rows = await query(
    `SELECT ${COLUMNS} WHERE ${SCOPE} AND u.status = $4 AND u.email NOT LIKE 'deleted-%@invalid'
       AND ($5 = '' OR u.name ILIKE '%' || $5 || '%' OR u.email ILIKE '%' || $5 || '%' OR u.enrollment_no ILIKE '%' || $5 || '%')
     ORDER BY u.created_at DESC, u.id DESC LIMIT 51 OFFSET $6`,
    [req.user.role, req.user.id, req.user.section_id, status, q.replace(/[%_\\]/g, '\\$&'), offset]);
  res.json({ people: rows.slice(0, 50), more: rows.length > 50 });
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
  await query(`UPDATE users SET status = $2, role = $3, approve_token = NULL, decided_by = $4, decided_at = now() WHERE id = $1`,
    [id, input.action === 'approve' ? 'active' : 'rejected', role, req.user.id]);
  if (input.action === 'reject') await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  res.json({ ok: true });
});

// The Dean erases a person's details on request (DPDP). Their records stay, without their name.
peopleRouter.delete('/:id', requireRole('dean'), async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'Delete your own account from the Account page');
  const [target] = await query('SELECT role FROM users WHERE id = $1', [id]);
  if (!target) throw new HttpError(404, 'Person not found');
  await eraseUser(id);
  res.json({ ok: true });
});
