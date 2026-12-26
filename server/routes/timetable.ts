import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const timetableRouter = Router();

const SELECT = `
  SELECT t.id, t.section_id, s.name AS section, t.weekday, to_char(t.start_time,'HH24:MI') AS start,
         to_char(t.end_time,'HH24:MI') AS "end", t.subject, t.batch, t.mode, t.room_note, t.faculty_id,
         (SELECT string_agg(r.name, ' / ' ORDER BY r.name) FROM rooms r WHERE r.id = ANY(t.room_ids)) AS room,
         coalesce(f.name, t.faculty_name) AS faculty
  FROM timetable t JOIN sections s ON s.id = t.section_id
  LEFT JOIN users f ON f.id = t.faculty_id`;

// Students/CRs default to their section, faculty to their own classes; ?sectionId= views any section.
timetableRouter.get('/', async (req, res) => {
  const { sectionId } = z.object({ sectionId: z.coerce.number().int().optional() }).parse(req.query);
  let where = '';
  const params: unknown[] = [];
  if (sectionId) { where = 'WHERE t.section_id = $1'; params.push(sectionId); }
  else if (req.user.role === 'faculty') { where = 'WHERE t.faculty_id = $1'; params.push(req.user.id); }
  else if (req.user.section_id) { where = 'WHERE t.section_id = $1'; params.push(req.user.section_id); }
  res.json(await query(`${SELECT} ${where} ORDER BY t.weekday, t.start_time, s.name, t.batch NULLS FIRST`, params));
});

const Entry = z.object({
  sectionId: z.number().int(),
  weekday: z.number().int().min(0).max(6),
  start: z.string().regex(/^\d\d:\d\d$/),
  end: z.string().regex(/^\d\d:\d\d$/),
  subject: z.string().trim().min(2).max(100),
  batch: z.string().trim().max(20).optional(),
  mode: z.enum(['offline', 'online']),
  roomId: z.number().int().nullable(),
  facultyId: z.number().int().nullable(),
});

timetableRouter.post('/', requireRole('dean'), async (req, res) => {
  const e = Entry.parse(req.body);
  if (e.mode === 'offline' && !e.roomId) throw new HttpError(400, 'Offline classes need a room');
  if (e.end <= e.start) throw new HttpError(400, 'End time must be after start time');
  const rooms = e.mode === 'online' ? [] : [e.roomId!];
  const batch = e.batch || null;

  const [clash] = await query(
    `SELECT t.subject, s.name AS section, to_char(t.start_time,'HH24:MI') AS start,
            ($6::int[] && t.room_ids) AS room_clash
     FROM timetable t JOIN sections s ON s.id = t.section_id
     WHERE t.weekday = $1 AND t.start_time < $3::time AND t.end_time > $2::time
       AND (($6::int[] && t.room_ids)
            OR (t.section_id = $4 AND (t.batch IS NULL OR $5::text IS NULL OR t.batch = $5)))
     LIMIT 1`,
    [e.weekday, e.start, e.end, e.sectionId, batch, rooms]);
  if (clash) {
    throw new HttpError(409, clash.room_clash
      ? `That room already has ${clash.section} ${clash.subject} at ${clash.start}`
      : `${clash.section} already has ${clash.subject} at ${clash.start}`);
  }
  const [row] = await query(
    `INSERT INTO timetable (section_id, weekday, start_time, end_time, subject, batch, mode, room_ids, faculty_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [e.sectionId, e.weekday, e.start, e.end, e.subject, batch, e.mode, rooms, e.facultyId]);
  res.status(201).json(row);
});

timetableRouter.delete('/:id', requireRole('dean'), async (req, res) => {
  await query('DELETE FROM timetable WHERE id = $1', [z.coerce.number().int().parse(req.params.id)]);
  res.json({ ok: true });
});
