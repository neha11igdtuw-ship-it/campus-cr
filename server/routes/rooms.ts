import { Router } from 'express';
import { z } from 'zod';
import { query, tx, TZ } from '../db.ts';
import { HttpError, requireRole } from '../http.ts';

export const roomsRouter = Router();

/**
 * Live status of every room. Priority:
 *   1. an active booking
 *   2. recent crowd reports (latest per person, weighted by role)
 *   3. the timetable
 * A report stops counting after 45 minutes, or when a newer class period starts.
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
  SELECT DISTINCT ON (r.room_id, r.user_id) r.room_id, r.is_free, r.created_at,
         CASE u.role WHEN 'student' THEN 1 WHEN 'cr' THEN 2 ELSE 3 END AS weight
  FROM room_reports r JOIN users u ON u.id = r.user_id, clock
  WHERE r.created_at > clock.ts - interval '45 minutes'
    AND r.created_at >= coalesce(
      (SELECT (clock.local::date + c.start_time) AT TIME ZONE $1 FROM cls c WHERE c.room_id = r.room_id),
      '-infinity'::timestamptz)
  ORDER BY r.room_id, r.user_id, r.created_at DESC, r.id DESC
),
votes AS (
  SELECT room_id,
         coalesce(sum(weight) FILTER (WHERE is_free), 0)::int AS free_w,
         coalesce(sum(weight) FILTER (WHERE NOT is_free), 0)::int AS busy_w,
         count(*)::int AS reports
  FROM latest GROUP BY room_id
)
SELECT r.id, r.name, r.building, r.kind, r.capacity,
       (SELECT string_agg(hs.name, ', ' ORDER BY hs.name) FROM sections hs WHERE hs.home_room_id = r.id) AS home_section,
       coalesce(v.reports, 0) AS reports,
       CASE
         WHEN b.id IS NOT NULL THEN 'booked'
         WHEN v.free_w > v.busy_w THEN 'free'
         WHEN v.busy_w > v.free_w THEN 'occupied'
         WHEN c.room_id IS NOT NULL THEN 'scheduled'
         ELSE 'likely_free'
       END AS status,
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

roomsRouter.get('/', async (_req, res) => {
  res.json(await query(STATUS_SQL, [TZ]));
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
      const live = await q(STATUS_SQL, [TZ]);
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
     ORDER BY lower(b.during)`,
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
