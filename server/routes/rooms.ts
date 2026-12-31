import { Router } from 'express';
import { z } from 'zod';
import { query, tx, TZ } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';
import { assess, type Group } from '../roomStatus.ts';

export const roomsRouter = Router();

/**
 * Live status of every room: the SQL gathers the signals, assess() in roomStatus.ts weighs them.
 * Only each person's latest report counts. A report fades out over 45 minutes and stops counting
 * when a new class period starts in that room.
 */
const STATUS_SQL = `
WITH clock AS (
  SELECT now() AS ts,
         (now() AT TIME ZONE $1) AS local
),
cls AS (
  SELECT rid AS room_id, string_agg(DISTINCT s.name, ', ') AS section_name,
         string_agg(DISTINCT t.subject, ' / ') AS subject,
         max(t.start_time) AS start_time, max(t.end_time) AS end_time
  FROM timetable t CROSS JOIN unnest(t.room_ids) AS rid JOIN sections s ON s.id = t.section_id, clock
  WHERE t.weekday = extract(dow FROM clock.local) AND t.start_time <= clock.local::time AND t.end_time > clock.local::time
  GROUP BY rid
),
latest AS (
  SELECT DISTINCT ON (r.room_id, r.user_id) r.room_id, r.is_free,
         CASE u.role WHEN 'student' THEN 'student' WHEN 'cr' THEN 'cr' ELSE 'staff' END AS grp,
         greatest(0, 1 - extract(epoch FROM clock.ts - r.created_at) / 2700.0) AS fade
  FROM room_reports r JOIN users u ON u.id = r.user_id, clock
  WHERE r.created_at > clock.ts - interval '45 minutes'
    AND r.created_at >= coalesce(
      (SELECT (clock.local::date + c.start_time) AT TIME ZONE $1 FROM cls c WHERE c.room_id = r.room_id),
      '-infinity'::timestamptz)
  ORDER BY r.room_id, r.user_id, r.created_at DESC, r.id DESC
),
votes AS (
  SELECT room_id, count(*)::int AS reports,
         json_object_agg(grp, json_build_object('free', fw, 'busy', bw, 'freeCount', fn, 'busyCount', bn)) AS groups
  FROM (
    SELECT room_id, grp,
           coalesce(sum(fade) FILTER (WHERE is_free), 0)::float AS fw, coalesce(sum(fade) FILTER (WHERE NOT is_free), 0)::float AS bw,
           count(*) FILTER (WHERE is_free)::int AS fn, count(*) FILTER (WHERE NOT is_free)::int AS bn
    FROM latest GROUP BY room_id, grp
  ) g GROUP BY room_id
)
SELECT r.id, r.name, r.building, r.kind, r.capacity,
       (SELECT string_agg(hs.name, ', ' ORDER BY hs.name) FROM sections hs WHERE hs.home_room_id = r.id) AS home_section,
       coalesce(v.reports, 0) AS reports, v.groups, b.id IS NOT NULL AS booked, c.room_id IS NOT NULL AS class_now,
       b.id AS booking_id, b.user_id AS booked_by_id, bu.name AS booked_by, bs.name AS booked_for, b.purpose,
       to_char(upper(b.during) AT TIME ZONE $1, 'HH24:MI') AS booked_until,
       c.subject, c.section_name AS class_section, to_char(c.end_time, 'HH24:MI') AS class_until,
       (SELECT to_char(min(t.start_time), 'HH24:MI') FROM timetable t, clock
         WHERE r.id = ANY(t.room_ids) AND t.weekday = extract(dow FROM clock.local) AND t.start_time > clock.local::time) AS next_class_at
FROM rooms r
LEFT JOIN cls c ON c.room_id = r.id
LEFT JOIN votes v ON v.room_id = r.id
LEFT JOIN bookings b ON b.room_id = r.id AND b.cancelled_at IS NULL AND b.during @> now()
LEFT JOIN users bu ON bu.id = b.user_id
LEFT JOIN sections bs ON bs.id = b.section_id
ORDER BY r.building, r.name`;

const NONE: Group = { free: 0, busy: 0, freeCount: 0, busyCount: 0 };

/** Every room with its verdict, confidence and the four signals behind it. */
export async function liveRooms(q: typeof query = query) {
  const rows = await q(STATUS_SQL, [TZ]);
  return rows.map(({ groups, booked, class_now, ...room }) => ({
    ...room,
    ...assess({
      booked, classNow: class_now,
      groups: { staff: groups?.staff ?? NONE, cr: groups?.cr ?? NONE, student: groups?.student ?? NONE },
    }),
  }));
}

roomsRouter.get('/', async (_req, res) => {
  res.json(await liveRooms());
});

roomsRouter.post('/:id/report', async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const { isFree } = z.object({ isFree: z.boolean() }).parse(req.body);
  const recent = await query(
    `SELECT 1 FROM room_reports WHERE room_id = $1 AND user_id = $2 AND is_free = $3 AND created_at > now() - interval '1 minute'`,
    [id, req.user.id, isFree]);
  if (!recent.length) {
    await query('INSERT INTO room_reports (room_id, user_id, is_free) VALUES ($1,$2,$3)', [id, req.user.id, isFree]);
  }
  res.json({ ok: true });
});

const BookingInput = z.object({
  roomId: z.number().int(),
  date: z.string().date(),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  minutes: z.number().int().min(15).max(180),
  purpose: z.string().trim().min(3).max(200),
  sectionId: z.number().int().optional(),
});

roomsRouter.post('/bookings', requireRole('cr', 'faculty', 'dean'), async (req, res) => {
  const input = BookingInput.parse(req.body);
  const sectionId = req.user.role === 'cr' ? req.user.section_id : input.sectionId;
  if (!sectionId) throw new HttpError(400, 'Choose the section this room is for');

  const booking = await tx(async (q) => {
    const [slot] = await q(
      `WITH s AS (SELECT ($1::date + $2::time) AS local_start, ($1::date + $2::time) + make_interval(mins => $3) AS local_end)
       SELECT local_start AT TIME ZONE $4 AS starts, local_end AT TIME ZONE $4 AS ends,
              local_end::date = $1::date AS same_day,
              local_end AT TIME ZONE $4 > now() AS in_future,
              $1::date <= (now() AT TIME ZONE $4)::date + 14 AS in_window,
              (local_start AT TIME ZONE $4) <= now() AS is_now
       FROM s`,
      [input.date, input.start, input.minutes, TZ]);
    if (!slot.same_day || !slot.in_future || !slot.in_window) {
      throw new HttpError(400, 'Pick a time today or within the next 14 days');
    }

    // A timetabled room can only be taken while people on the spot say it is empty.
    const clash = await q(
      `SELECT t.id FROM timetable t WHERE $1 = ANY(t.room_ids) AND t.weekday = extract(dow FROM $2::date)
        AND t.start_time < ($3::time + make_interval(mins => $4)) AND t.end_time > $3::time`,
      [input.roomId, input.date, input.start, input.minutes]);
    if (clash.length) {
      const live = await liveRooms(q);
      const room = live.find((r) => r.id === input.roomId);
      const reportedFreeNow = slot.is_now && room?.status === 'free';
      if (!reportedFreeNow) throw new HttpError(409, 'A class is timetabled in this room at that time');
    }

    const [row] = await q(
      `INSERT INTO bookings (room_id, user_id, section_id, purpose, during)
       VALUES ($1,$2,$3,$4, tstzrange($5,$6)) RETURNING id`,
      [input.roomId, req.user.id, sectionId, input.purpose, slot.starts, slot.ends]);
    return row;
  });
  res.status(201).json(booking);
});

roomsRouter.get('/bookings', async (_req, res) => {
  res.json(await query(
    `SELECT b.id, b.user_id, r.name AS room, s.name AS section, u.name AS booked_by, b.purpose,
            to_char(lower(b.during) AT TIME ZONE $1, 'YYYY-MM-DD') AS date,
            to_char(lower(b.during) AT TIME ZONE $1, 'HH24:MI') AS start,
            to_char(upper(b.during) AT TIME ZONE $1, 'HH24:MI') AS "end"
     FROM bookings b JOIN rooms r ON r.id = b.room_id JOIN users u ON u.id = b.user_id JOIN sections s ON s.id = b.section_id
     WHERE b.cancelled_at IS NULL AND upper(b.during) > now()
     ORDER BY lower(b.during) LIMIT 200`,
    [TZ]));
});

roomsRouter.delete('/bookings/:id', async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const rows = await query(
    `UPDATE bookings SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL AND (user_id = $2 OR $3) RETURNING id`,
    [id, req.user.id, req.user.role === 'dean']);
  if (!rows.length) throw new HttpError(404, 'Booking not found, or it is not yours to cancel');
  res.json({ ok: true });
});
