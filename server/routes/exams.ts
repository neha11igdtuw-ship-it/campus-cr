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
  if (lines.length > 10_000) throw new HttpError(400, 'Upload at most 10,000 lines at a time');
  const rows = lines.map((line, i) => {
    const parsed = Row.safeParse(line.split(',').map((c) => c.trim()));
    if (!parsed.success) throw new HttpError(400, `Line ${i + 1}: expected enrollment,subject,YYYY-MM-DD,HH:MM,room,seat`);
    return parsed.data;
  });

  // Look up every student and room in two queries, not two per line.
  const students = new Map((await query<{ id: number; enrollment_no: string }>(
    'SELECT id, enrollment_no FROM users WHERE enrollment_no = ANY($1)', [[...new Set(rows.map((r) => r[0]))]])).map((u) => [u.enrollment_no, u.id]));
  const rooms = new Map((await query<{ id: number; name: string }>(
    'SELECT id, name FROM rooms WHERE name = ANY($1)', [[...new Set(rows.map((r) => r[4]))]])).map((r) => [r.name, r.id]));
  const seats = new Map<string, number>(), sittings = new Map<string, number>();
  rows.forEach(([enrollment, , date, time, room, seat], i) => {
    const fail = (why: string) => new HttpError(400, `Line ${i + 1}: ${why}`);
    if (!students.has(enrollment)) throw fail(`no student with enrollment ${enrollment}`);
    if (!rooms.has(room)) throw fail(`no room named ${room}`);
    const seatKey = `${room}|${date}|${time}|${seat}`, sitKey = `${enrollment}|${date}|${time}`;
    if (seats.has(seatKey)) throw fail(`seat ${seat} in ${room} is also given on line ${seats.get(seatKey)! + 1}`);
    if (sittings.has(sitKey)) throw fail(`${enrollment} already has an exam at that time on line ${sittings.get(sitKey)! + 1}`);
    seats.set(seatKey, i); sittings.set(sitKey, i);
  });

  // All or nothing, so a half-imported seating plan is never published.
  await tx(async (q) => {
    const col = (k: number) => rows.map((r) => r[k]);
    try {
      await q(
        `INSERT INTO exam_seats (student_id, subject, exam_date, start_time, room_id, seat_no)
         SELECT * FROM unnest($1::int[], $2::text[], $3::date[], $4::time[], $5::int[], $6::text[])
         ON CONFLICT (student_id, exam_date, start_time) DO UPDATE
           SET subject = excluded.subject, room_id = excluded.room_id, seat_no = excluded.seat_no`,
        [rows.map((r) => students.get(r[0])), col(1), col(2), col(3), rows.map((r) => rooms.get(r[4])), col(5)]);
    } catch (err: any) {
      if (err.code === '23505') throw new HttpError(400, 'A seat in this list is already given to a student from an earlier upload');
      throw err;
    }
  });
  res.json({ imported: lines.length });
});

// The Dean's view of what is published, by exam.
examsRouter.get('/published', requireRole('dean'), async (_req, res) => {
  res.json(await query(
    `SELECT e.subject, e.exam_date, to_char(e.start_time,'HH24:MI') AS start, count(*)::int AS students,
            string_agg(DISTINCT r.name, ', ' ORDER BY r.name) AS rooms
     FROM exam_seats e JOIN rooms r ON r.id = e.room_id
     WHERE e.exam_date >= (now() AT TIME ZONE $1)::date
     GROUP BY e.subject, e.exam_date, e.start_time ORDER BY e.exam_date, e.start_time`, [TZ]));
});
