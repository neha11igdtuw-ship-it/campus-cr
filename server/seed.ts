// Loads the IGDTUW timetables plus demo accounts, for local development only.
// Running this ERASES the database it points to.
import { hashPassword } from './auth.ts';
import { pool, query, TZ } from './db.ts';
import { createSchemaAndTimetables } from './init.ts';
import { roomClashes } from './clashes.ts';

export const DEMO_PASSWORD = 'campus-demo-123';

export async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const { data, room, section } = await createSchemaAndTimetables();
  const id = async (sql: string, params: unknown[]) => (await query(`${sql} RETURNING id`, params))[0].id as number;

  // Demo accounts. These are not real people.
  const hash = hashPassword(DEMO_PASSWORD);
  const user = (name: string, email: string, role: string, sec: number | null = null, enr: string | null = null) =>
    id('INSERT INTO users (name,email,password_hash,role,section_id,enrollment_no) VALUES ($1,$2,$3,$4,$5,$6)',
      [name, email, hash, role, sec, enr]);
  const dean = await user('Dean (Demo)', 'dean@demo.test', 'dean');
  const fac1 = await user('Faculty Demo One', 'faculty@demo.test', 'faculty');
  const fac2 = await user('Faculty Demo Two', 'faculty2@demo.test', 'faculty');
  // The demo CR is in a 7th semester section, whose classes are all online, to show daily reports.
  await user('CR Demo', 'cr@demo.test', 'cr', section['CSE 7th Sem · CSE1'], 'DEMO001');
  await user('Student Demo', 'student@demo.test', 'student', section['CSE 3rd Sem · CSE2'], 'DEMO002');
  await user('Student Demo Two', 'student2@demo.test', 'student', section['CSE 5th Sem · CSE1'], 'DEMO003');

  for (const [name, handler] of [['Academics', fac1], ['Examination', fac2], ['Infrastructure', fac2], ['Other', dean]] as const) {
    await query('INSERT INTO grievance_categories (name, handler_id) VALUES ($1,$2)', [name, handler]);
  }

  // Demo exam seating.
  await query(
    `INSERT INTO exam_seats (student_id, subject, exam_date, start_time, room_id, seat_no)
     SELECT u.id, 'Discrete Mathematics (BAS 201)', (now() AT TIME ZONE $1)::date + 7, '10:00', $2,
            'A-' || row_number() OVER (ORDER BY u.id)
     FROM users u WHERE u.enrollment_no IS NOT NULL`, [TZ, room['E-311']]);
  return data;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  const data = await seed();
  const clashes = await roomClashes();
  console.log(`Seeded ${data.sources.length} sources: ${data.sections.length} sections, ${data.rooms.length} rooms, ${data.classes.length} classes.`);
  console.log(`Room clashes: ${clashes.length}`);
  for (const c of clashes) console.log(`  ${c.room} day ${c.day} ${c.at}: ${c.first}  ×  ${c.second}`);
  if (data.uncertain.length) console.log(`Readings marked uncertain: ${data.uncertain.length} (see the JSON files)`);
  await pool.end();
}
