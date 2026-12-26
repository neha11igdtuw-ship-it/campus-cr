import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const peopleRouter = Router();
peopleRouter.use(requireRole('cr', 'dean'));

// The Dean sees everyone; a CR sees students of their own section.
peopleRouter.get('/', async (req, res) => {
  const { status } = z.object({ status: z.enum(['pending', 'active', 'rejected']).default('pending') }).parse(req.query);
  res.json(await query(
    `SELECT u.id, u.name, u.email, u.role, u.enrollment_no, u.status, u.created_at, u.section_id, s.name AS section
     FROM users u LEFT JOIN sections s ON s.id = u.section_id
     WHERE u.status = $1 AND ($2 = 'dean' OR (u.section_id = $3 AND u.role = 'student'))
     ORDER BY u.created_at DESC LIMIT 500`,
    [status, req.user.role, req.user.section_id]));
});

peopleRouter.post('/:id', async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const input = z.object({
    action: z.enum(['approve', 'reject']),
    role: z.enum(['student', 'cr', 'faculty', 'dean']).optional(),
  }).parse(req.body);
  if (id === req.user.id) throw new HttpError(400, 'You cannot change your own account');
  const [target] = await query('SELECT id, role, section_id FROM users WHERE id = $1', [id]);
  if (!target) throw new HttpError(404, 'Person not found');

  const isDean = req.user.role === 'dean';
  if (!isDean) {
    if (target.role !== 'student' || target.section_id !== req.user.section_id) throw new HttpError(403, 'You can only approve students of your own section');
    if (input.role && input.role !== 'student') throw new HttpError(403, 'Only the Dean can change roles');
  }
  const role = isDean ? input.role ?? target.role : target.role;
  await query(`UPDATE users SET status = $2, role = $3 WHERE id = $1`, [id, input.action === 'approve' ? 'active' : 'rejected', role]);
  if (input.action === 'reject') await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  res.json({ ok: true });
});
