import { Router } from 'express';
import { z } from 'zod';
import { query, tx, TZ } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const examsRouter = Router();

examsRouter.get('/mine', async (req, res) => {
  res.json(await query(
    `SELECT e.id, e.subject, e.exam_date, to_char(e.start_time,'HH24:MI') AS start, r.name AS room, r.building, e.seat_no
     FROM exam_seats e JOIN rooms r ON r.id = e.room_id
     WHERE e.student_id = $1 AND e.exam_date >= (now() AT TIME ZONE $2)::date ORDER BY e.exam_date, e.start_time`,
    [req.user.id, TZ]));
});

// One row per line: enrollment,subject,date(YYYY-MM-DD),time(HH:MM),room,seat
const Row = z.tuple([
  z.string().min(1), z.string().min(1), z.string().date(),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.string().min(1), z.string().min(1),
]);

examsRouter.post('/import', requireRole('dean'), async (req, res) => {
  const { csv } = z.object({ csv: z.string().min(1).max(500_000) }).parse(req.body);
  const lines = csv.split('\n').map((l) => l.trim()).filter(Boolean);
  // All or nothing, so a half-imported seating plan is never published.
  await tx(async (q) => {
    for (const [i, line] of lines.entries()) {
      const fail = (why: string) => new HttpError(400, `Line ${i + 1}: ${why}`);
      const parsed = Row.safeParse(line.split(',').map((c) => c.trim()));
      if (!parsed.success) throw fail('expected enrollment,subject,YYYY-MM-DD,HH:MM,room,seat');
      const [enrollment, subject, date, time, room, seat] = parsed.data;
      const [s] = await q('SELECT id FROM users WHERE enrollment_no = $1', [enrollment]);
      if (!s) throw fail(`no student with enrollment ${enrollment}`);
      const [r] = await q('SELECT id FROM rooms WHERE name = $1', [room]);
      if (!r) throw fail(`no room named ${room}`);
      try {
        await q(
          `INSERT INTO exam_seats (student_id, subject, exam_date, start_time, room_id, seat_no) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (student_id, exam_date, start_time) DO UPDATE
             SET subject = excluded.subject, room_id = excluded.room_id, seat_no = excluded.seat_no`,
          [s.id, subject, date, time, r.id, seat]);
      } catch (err: any) {
        if (err.code === '23505') throw fail(`seat ${seat} in ${room} is already taken`);
        throw err;
      }
    }
  });
  res.json({ imported: lines.length });
});
