import { query } from './db.ts';

/**
 * Two different subjects in the same room at the same time. Combined classes (same subject) are not clashes,
 * and the same pair printed in several sections' grids is reported once.
 */
export async function roomClashes() {
  return query(`
    WITH pairs AS (
      SELECT r.name AS room, r.building AS department, a.weekday AS day,
             to_char(greatest(a.start_time, b.start_time),'HH24:MI') AS at,
             least(a.subject, b.subject) AS s1, greatest(a.subject, b.subject) AS s2,
             sa.name AS sec_a, sb.name AS sec_b, a.subject AS subj_a
      FROM timetable a JOIN timetable b ON a.id < b.id AND a.weekday = b.weekday
        AND a.start_time < b.end_time AND b.start_time < a.end_time AND a.room_ids && b.room_ids AND a.subject <> b.subject
      JOIN sections sa ON sa.id = a.section_id JOIN sections sb ON sb.id = b.section_id
      JOIN rooms r ON r.id = ANY(a.room_ids) AND r.id = ANY(b.room_ids)
    )
    SELECT room, department, day, at,
           s1 || ' (' || string_agg(DISTINCT CASE WHEN subj_a = s1 THEN sec_a ELSE sec_b END, ', ') || ')' AS first,
           s2 || ' (' || string_agg(DISTINCT CASE WHEN subj_a = s1 THEN sec_b ELSE sec_a END, ', ') || ')' AS second
    FROM pairs GROUP BY room, department, day, at, s1, s2
    ORDER BY room, day, at`);
}
