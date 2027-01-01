import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const timetableRouter = Router();

const SELECT = `
  SELECT t.id, t.section_id, s.name AS section, t.weekday, to_char(t.start_time,'HH24:MI') AS start,
         to_char(t.end_time,'HH24:MI') AS "end", t.subject, t.batch, t.mode, t.room_note,
         (SELECT string_agg(r.name, ' / ' ORDER BY r.name) FROM rooms r WHERE r.id = ANY(t.room_ids)) AS room,
         coalesce(t.faculty_name, (SELECT string_agg(x.name, ', ' ORDER BY x.name) FROM timetable_teachers x WHERE x.timetable_id = t.id)) AS faculty
  FROM timetable t JOIN sections s ON s.id = t.section_id`;

// Students/CRs default to their section, faculty to their own classes; ?sectionId= views any section.
timetableRouter.get('/', async (req, res) => {
  const { sectionId } = z.object({ sectionId: z.coerce.number().int().optional() }).parse(req.query);
  let where = '';
  const params: unknown[] = [];
  if (sectionId) { where = 'WHERE t.section_id = $1'; params.push(sectionId); }
  else if (req.user.role === 'faculty') {
    where = 'WHERE EXISTS (SELECT 1 FROM timetable_teachers x WHERE x.timetable_id = t.id AND x.faculty_id = $1)'; params.push(req.user.id);
  }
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
  const [fac] = e.facultyId ? await query(`SELECT name FROM users WHERE id = $1 AND role = 'faculty' AND status = 'active'`, [e.facultyId]) : [];
  if (e.facultyId && !fac) throw new HttpError(400, 'Choose an approved faculty member');
  const row = await tx(async (q) => {
    const [r] = await q(
      `INSERT INTO timetable (section_id, weekday, start_time, end_time, subject, batch, mode, room_ids, faculty_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [e.sectionId, e.weekday, e.start, e.end, e.subject, batch, e.mode, rooms, fac?.name ?? null]);
    if (fac) await q('INSERT INTO timetable_teachers (timetable_id, name, faculty_id) VALUES ($1,$2,$3)', [r.id, fac.name, e.facultyId]);
    return r;
  });
  res.status(201).json(row);
});

timetableRouter.delete('/:id', requireRole('dean'), async (req, res) => {
  const rows = await query('DELETE FROM timetable WHERE id = $1 RETURNING id', [z.coerce.number().int().parse(req.params.id)]);
  if (!rows.length) throw new HttpError(404, 'That class was already removed');
  res.json({ ok: true });
});

/**
 * The published timetables print names, not accounts, and a class can print several teachers. Each printed name is
 * its own row, so a lab taught by two people gives both access. A faculty member claims the name printed for them,
 * which links every class with that name to their account; the Dean can link or unlink any name.
 */
timetableRouter.get('/faculty-names', requireRole('faculty', 'dean'), async (_req, res) => {
  res.json(await query(
    `SELECT tt.name, count(*)::int AS classes, min(tt.faculty_id) AS linked_id, min(u.name) AS linked_to
     FROM timetable_teachers tt LEFT JOIN users u ON u.id = tt.faculty_id
     GROUP BY tt.name ORDER BY tt.name`));
});

timetableRouter.post('/claim', requireRole('faculty'), async (req, res) => {
  const { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
  const [taken] = await query(
    `SELECT u.name FROM timetable_teachers tt JOIN users u ON u.id = tt.faculty_id WHERE tt.name = $1 AND tt.faculty_id <> $2 LIMIT 1`,
    [name, req.user.id]);
  if (taken) throw new HttpError(409, `${name} is already linked to ${taken.name}. Ask the Dean if this is wrong.`);
  const [exists] = await query('SELECT count(*)::int AS n FROM timetable_teachers WHERE name = $1', [name]);
  if (!exists.n) throw new HttpError(404, 'No classes with that name');
  const rows = await query(`UPDATE timetable_teachers SET faculty_id = $2 WHERE name = $1 AND faculty_id IS NULL RETURNING timetable_id`, [name, req.user.id]);
  res.json({ linked: rows.length || exists.n });
});

timetableRouter.post('/link', requireRole('dean'), async (req, res) => {
  const { name, facultyId } = z.object({ name: z.string().trim().min(1).max(100), facultyId: z.number().int().nullable() }).parse(req.body);
  if (facultyId) {
    const [f] = await query(`SELECT 1 FROM users WHERE id = $1 AND role = 'faculty' AND status = 'active'`, [facultyId]);
    if (!f) throw new HttpError(400, 'Choose an approved faculty member');
  }
  const rows = await query('UPDATE timetable_teachers SET faculty_id = $2 WHERE name = $1 RETURNING timetable_id', [name, facultyId]);
  res.json({ linked: rows.length });
});
