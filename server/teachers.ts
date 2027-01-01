import { query } from './db.ts';

/**
 * The timetables print who teaches a class as one line: "Ms A, Ms B", "Dr X / Dr Y", "Ms A and Ms B".
 * A class can have several teachers, and any of them may be the one taking it on a given day, so each printed
 * name becomes its own row in timetable_teachers and each can be linked to an account.
 */
export function splitTeachers(printed: string | null | undefined): string[] {
  const names = (printed ?? '')
    .replace(/\(.*?\)/g, ' ')                      // "(C)" coordinator marks
    .split(/\s*(?:,|;|\/|&|\+|\band\b)\s*/i)
    .map((n) => n.replace(/^[A-Za-z]{1,2}\d:\s*/, '').replace(/\s+/g, ' ').trim())   // "M1: Dr X" batch labels
    .filter((n) => n.length > 1 && !/^guides?$/i.test(n));
  return [...new Set(names)];
}

const sameAs = (userName: string, printed: string) => {
  const last = userName.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !/^(dr|prof|ms|mr|mrs|ar)\.?$/.test(w)).pop();
  return !!last && printed.toLowerCase().includes(last);
};

/** Creates the teacher rows for any class that has none yet. Safe to run again, and after every import. */
export async function syncTeachers() {
  const rows = await query<{ id: number; faculty_name: string | null; faculty_id: number | null; user_name: string | null }>(
    `SELECT t.id, t.faculty_name, t.faculty_id, u.name AS user_name FROM timetable t LEFT JOIN users u ON u.id = t.faculty_id
     WHERE NOT EXISTS (SELECT 1 FROM timetable_teachers x WHERE x.timetable_id = t.id)
       AND (t.faculty_name IS NOT NULL OR t.faculty_id IS NOT NULL)`);
  const ids: number[] = [], names: string[] = [], links: (number | null)[] = [];
  for (const r of rows) {
    const printed = splitTeachers(r.faculty_name);
    if (!printed.length && r.user_name) printed.push(r.user_name);
    // A class already linked to one account under the old single-link scheme keeps that link.
    let linked = r.faculty_id && r.user_name ? printed.findIndex((p) => sameAs(r.user_name!, p)) : -1;
    if (r.faculty_id && linked < 0 && printed.length === 1) linked = 0;
    if (r.faculty_id && linked < 0) { printed.push(r.user_name ?? 'Teacher'); linked = printed.length - 1; }
    printed.forEach((n, i) => { ids.push(r.id); names.push(n); links.push(i === linked ? r.faculty_id : null); });
  }
  if (ids.length) {
    await query(
      `INSERT INTO timetable_teachers (timetable_id, name, faculty_id)
       SELECT * FROM unnest($1::int[], $2::text[], $3::int[]) ON CONFLICT DO NOTHING`, [ids, names, links]);
  }
}
