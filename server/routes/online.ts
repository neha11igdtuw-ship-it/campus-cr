import { Router } from 'express';
import { z } from 'zod';
import { query, TZ } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const onlineRouter = Router();
onlineRouter.use(requireRole('cr', 'faculty', 'dean'));

const today = async () => (await query(`SELECT (now() AT TIME ZONE $1)::date AS d`, [TZ]))[0].d as string;

// Every online class timetabled on a date, with its report if one was filed.
onlineRouter.get('/', async (req, res) => {
  const date = z.string().date().optional().parse(req.query.date) ?? (await today());
  const rows = await query(
    `SELECT t.id AS timetable_id, t.subject, t.batch, s.name AS section, coalesce(t.faculty_name, (SELECT string_agg(x.name, ', ' ORDER BY x.name) FROM timetable_teachers x WHERE x.timetable_id = t.id)) AS faculty,
            to_char(t.start_time,'HH24:MI') AS start, to_char(t.end_time,'HH24:MI') AS "end",
            o.held, o.attendance, o.link, o.remarks, u.name AS reported_by
     FROM timetable t JOIN sections s ON s.id = t.section_id
     LEFT JOIN online_reports o ON o.timetable_id = t.id AND o.class_date = $1
     LEFT JOIN users u ON u.id = o.reported_by
     WHERE t.mode = 'online' AND t.weekday = extract(dow FROM $1::date)
       AND ($2 = 'dean' OR ($2 = 'faculty' AND EXISTS (SELECT 1 FROM timetable_teachers x WHERE x.timetable_id = t.id AND x.faculty_id = $3)) OR ($2 = 'cr' AND t.section_id = $4))
     ORDER BY t.start_time, s.name`,
    [date, req.user.role, req.user.id, req.user.section_id]);
  res.json({ date, classes: rows });
});

onlineRouter.post('/', requireRole('cr', 'faculty'), async (req, res) => {
  const r = z.object({
    timetableId: z.number().int(),
    date: z.string().date(),
    held: z.boolean(),
    attendance: z.number().int().min(0).max(1000),
    link: z.union([z.literal(''), z.string().url().startsWith('https://')]).default(''),
    remarks: z.string().trim().max(500).default(''),
  }).parse(req.body);

  const [cls] = await query(
    `SELECT section_id, weekday = extract(dow FROM $2::date) AS on_day,
            EXISTS (SELECT 1 FROM timetable_teachers x WHERE x.timetable_id = timetable.id AND x.faculty_id = $4) AS is_teacher,
            $2::date BETWEEN (now() AT TIME ZONE $3)::date - 2 AND (now() AT TIME ZONE $3)::date AS recent
     FROM timetable WHERE id = $1 AND mode = 'online'`,
    [r.timetableId, r.date, TZ, req.user.id]);
  const mine = cls && (req.user.role === 'faculty' ? cls.is_teacher : cls.section_id === req.user.section_id);
  if (!mine) throw new HttpError(403, 'This is not one of your online classes');
  if (!cls.on_day || !cls.recent) throw new HttpError(400, 'Reports can be filed for the class day or up to 2 days after');

  // A CR may not overwrite what faculty filed.
  const rows = await query(
    `INSERT INTO online_reports (timetable_id, class_date, reported_by, held, attendance, link, remarks)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (timetable_id, class_date) DO UPDATE
       SET reported_by = excluded.reported_by, held = excluded.held, attendance = excluded.attendance,
           link = excluded.link, remarks = excluded.remarks, submitted_at = now()
       WHERE $8 = 'faculty' OR online_reports.reported_by = excluded.reported_by
     RETURNING id`,
    [r.timetableId, r.date, req.user.id, r.held, r.held ? r.attendance : 0, r.link, r.remarks, req.user.role]);
  if (!rows.length) throw new HttpError(409, 'A report for this class was already filed by someone else');
  res.status(201).json({ ok: true });
});
