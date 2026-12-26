import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.ts';
import { requireRole } from '../http.ts';
import { roomClashes } from '../clashes.ts';

export const usageRouter = Router();
usageRouter.use(requireRole('dean', 'faculty', 'cr'));

// Teaching week: Monday to Friday, 9:00 to 17:00, in one-hour slots.
export const DAYS = [1, 2, 3, 4, 5];
export const HOURS = [9, 10, 11, 12, 13, 14, 15, 16];

/**
 * Timetabled room use. A room counts as used in an hour if any class touches that hour;
 * a combined class in one room counts once. Online classes use no room.
 */
const OCCUPIED = `
  WITH slots AS (SELECT d, h FROM unnest($1::int[]) d, unnest($2::int[]) h WHERE $3::text IS NOT NULL),
  occ AS (
    SELECT DISTINCT rid AS room_id, s.d, s.h
    FROM timetable t CROSS JOIN unnest(t.room_ids) rid JOIN slots s ON s.d = t.weekday
     AND t.start_time < make_time(s.h + 1, 0, 0) AND t.end_time > make_time(s.h, 0, 0)
  )`;

usageRouter.get('/', async (req, res) => {
  const kind = z.enum(['classroom', 'lab', 'all']).default('classroom').parse(req.query.kind);
  const by = z.enum(['department', 'block']).default('department').parse(req.query.by);
  const col = by === 'block' ? 'r.block' : 'r.building';
  const params = [DAYS, HOURS, kind];
  const slotsPerRoom = DAYS.length * HOURS.length;

  const rooms = await query(
    `${OCCUPIED}
     SELECT r.id, r.name, r.building, r.block, ${col} AS grp, r.kind, count(o.room_id)::int AS hours
     FROM rooms r LEFT JOIN occ o ON o.room_id = r.id
     WHERE $3 = 'all' OR r.kind = $3 OR ($3 = 'lab' AND r.kind = 'studio')
     GROUP BY r.id ORDER BY grp, r.name`, params);

  const cells = await query(
    `${OCCUPIED}
     SELECT ${col} AS grp, o.d AS day, o.h AS hour, array_agg(r.name ORDER BY r.name) AS rooms
     FROM occ o JOIN rooms r ON r.id = o.room_id
     WHERE $3 = 'all' OR r.kind = $3 OR ($3 = 'lab' AND r.kind = 'studio')
     GROUP BY 1, o.d, o.h`, params);

  const buildings = [...new Set(rooms.map((r) => r.grp as string))].map((name) => {
    const own = rooms.filter((r) => r.grp === name);
    const hours = own.reduce((sum, r) => sum + r.hours, 0);
    return {
      name,
      rooms: own.map((r) => r.name),
      hours,
      capacity: own.length * slotsPerRoom,
      cells: cells.filter((c) => c.grp === name).map(({ day, hour, rooms }) => ({ day, hour, rooms })),
    };
  }).sort((a, b) => a.hours / a.capacity - b.hours / b.capacity);

  res.json({ kind, by, days: DAYS, hours: HOURS, slotsPerRoom, buildings, rooms });
});

// Two different classes timetabled in one room at the same time.
usageRouter.get('/clashes', async (_req, res) => {
  res.json(await roomClashes());
});
