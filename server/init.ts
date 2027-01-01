// Database setup shared by the dev seed and production start-up.
import { readFileSync } from 'node:fs';
import { hashPassword } from './auth.ts';
import { query, tx } from './db.ts';
import { loadDataset } from './data/load.ts';
import { syncTeachers } from './teachers.ts';

const id = async (sql: string, params: unknown[]) => (await query(`${sql} RETURNING id`, params))[0].id as number;

/** Changes for databases created by an older version. Each must be safe to run again. */
const MIGRATIONS = [
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','rejected'))`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now()`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS approve_token text UNIQUE`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS decided_by int REFERENCES users`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS decided_at timestamptz`,
  // Indexes for the queries that run on every page load.
  `CREATE INDEX IF NOT EXISTS room_reports_recent ON room_reports (created_at, room_id)`,
  `CREATE INDEX IF NOT EXISTS grievances_student ON grievances (student_id)`,
  `CREATE INDEX IF NOT EXISTS grievances_assigned ON grievances (assigned_to)`,
  `CREATE INDEX IF NOT EXISTS grievance_events_grievance ON grievance_events (grievance_id)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  // One row per teacher printed on a class, each linkable to an account: a lab taught by two people gives both access.
  `CREATE TABLE IF NOT EXISTS timetable_teachers (
     timetable_id int NOT NULL REFERENCES timetable ON DELETE CASCADE,
     name text NOT NULL,
     faculty_id int REFERENCES users ON DELETE SET NULL,
     PRIMARY KEY (timetable_id, name))`,
  `CREATE INDEX IF NOT EXISTS timetable_teachers_faculty ON timetable_teachers (faculty_id)`,
  `CREATE INDEX IF NOT EXISTS timetable_teachers_name ON timetable_teachers (name)`,
  `CREATE INDEX IF NOT EXISTS bookings_room ON bookings (room_id) WHERE cancelled_at IS NULL`,
];

export async function runMigrations() { for (const m of MIGRATIONS) await query(m); }

/** Creates the tables and loads the published IGDTUW timetables. Returns room and section ids by name. */
export async function createSchemaAndTimetables() {
  await query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  await runMigrations();
  const data = loadDataset();
  const room: Record<string, number> = {};
  for (const r of data.rooms) room[r.name] = await id('INSERT INTO rooms (name, building, kind, block) VALUES ($1,$2,$3,$4)', [r.name, r.department, r.kind, r.block]);
  const section: Record<string, number> = {};
  for (const s of data.sections) {
    section[s.name] = await id('INSERT INTO sections (name, home_room_id) VALUES ($1,$2)', [s.name, s.home ? room[s.home] : null]);
  }
  for (const t of data.classes) {
    await query(
      `INSERT INTO timetable (section_id, weekday, start_time, end_time, subject, batch, faculty_name, room_ids, room_note, mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [section[t.section], t.day, t.start, t.end, t.subject, t.batch, t.faculty, t.rooms.map((r) => room[r]), t.note, t.mode]);
  }
  await syncTeachers();
  return { data, room, section };
}


/** Run at start-up: sets up an empty database, applies migrations, creates the first Dean if asked. */
export async function initDatabase(log = console.log) {
  const [{ exists }] = await query(`SELECT to_regclass('public.users') IS NOT NULL AS exists`);
  if (!exists) {
    const { data } = await createSchemaAndTimetables();
    log(`Database created: ${data.sections.length} sections, ${data.rooms.length} rooms, ${data.classes.length} classes.`);
  }
  await runMigrations();
  await syncTeachers();
  const email = process.env.INITIAL_DEAN_EMAIL, password = process.env.INITIAL_DEAN_PASSWORD;
  if (email && password) {
    const created = await createDean(process.env.INITIAL_DEAN_NAME ?? 'Dean', email, password, { onlyIfNone: true });
    if (created) log(`Created the Dean account ${email}. Remove INITIAL_DEAN_PASSWORD from the environment now.`);
  }
}

/** Creates (or with onlyIfNone, skips when a Dean exists) a Dean account, and points unhandled grievance categories at it. */
export async function createDean(name: string, email: string, password: string, { onlyIfNone = false } = {}) {
  if (password.length < 12) throw new Error('Use a Dean password of at least 12 characters');
  return tx(async (q) => {
    if (onlyIfNone) {
      const rows = await q(`SELECT 1 FROM users WHERE role = 'dean' AND status = 'active' LIMIT 1`);
      if (rows.length) return false;
    }
    const [dean] = await q(
      `INSERT INTO users (name, email, password_hash, role, status) VALUES ($1, lower($2), $3, 'dean', 'active')
       ON CONFLICT (email) DO UPDATE SET role = 'dean', status = 'active', password_hash = EXCLUDED.password_hash
       RETURNING id`, [name, email, hashPassword(password)]);
    const [{ n }] = await q('SELECT count(*)::int AS n FROM grievance_categories');
    if (!n) {
      for (const cat of ['Academics', 'Examination', 'Infrastructure', 'Hostel', 'Other']) {
        await q('INSERT INTO grievance_categories (name, handler_id) VALUES ($1, $2)', [cat, dean.id]);
      }
    }
    return true;
  });
}
