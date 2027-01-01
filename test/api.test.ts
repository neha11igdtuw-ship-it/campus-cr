import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';

// Tests use their own database, which is wiped on every run.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql:///cr_app_test';
try { execFileSync('createdb', ['cr_app_test'], { stdio: 'ignore' }); } catch { /* already exists */ }

const { seed, DEMO_PASSWORD } = await import('../server/seed.ts');
const { app } = await import('../server/app.ts');
const { pool, query, TZ } = await import('../server/db.ts');

let base = '';
let server: ReturnType<typeof app.listen>;

async function client(email: string) {
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEMO_PASSWORD }),
  });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  return async (path: string, body?: unknown, method = body ? 'POST' : 'GET') => {
    const res = await fetch(base + path, {
      method, headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as any };
  };
}

type Client = Awaited<ReturnType<typeof client>>;
let dean: Client, faculty: Client, cr: Client, student: Client, other: Client;
const roomId = async (name: string) => (await query('SELECT id FROM rooms WHERE name = $1', [name]))[0].id as number;
const tomorrow = async () =>
  (await query(`SELECT ((now() AT TIME ZONE $1)::date + 1)::text AS d`, [TZ]))[0].d as string;

before(async () => {
  await seed();
  // Rooms with no timetable, so results do not depend on the time the tests run.
  await query(`INSERT INTO rooms (name, building, capacity) VALUES ('TEST-1','Test',40), ('TEST-2','Test',40)`);
  server = app.listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  [dean, faculty, cr, student, other] = await Promise.all(
    ['dean', 'faculty', 'cr', 'student', 'student2'].map((n) => client(`${n}@demo.test`)));
});
after(async () => { server.close(); await pool.end(); });

describe('access', () => {
  test('signed-out requests are rejected', async () => {
    assert.equal((await fetch(`${base}/rooms`)).status, 401);
  });
});

describe('rooms', () => {
  test('reports change status, weighted by role', async () => {
    const id = await roomId('TEST-1');
    const status = async () => (await student('/rooms')).body.find((r: any) => r.id === id).status;
    assert.equal(await status(), 'likely_free');
    await student(`/rooms/${id}/report`, { isFree: true });
    assert.equal(await status(), 'free');
    await cr(`/rooms/${id}/report`, { isFree: false });
    assert.equal(await status(), 'occupied');
  });

  test('students cannot book; double booking is refused', async () => {
    const booking = { roomId: await roomId('TEST-2'), date: await tomorrow(), start: '14:00', minutes: 60, purpose: 'Extra class' };
    assert.equal((await student('/rooms/bookings', booking)).status, 403);
    assert.equal((await cr('/rooms/bookings', booking)).status, 201);
    const clash = await faculty('/rooms/bookings', { ...booking, start: '14:30', sectionId: 1 });
    assert.equal(clash.status, 409);
  });

  test('two simultaneous bookings: exactly one wins', async () => {
    const booking = { roomId: await roomId('TEST-1'), date: await tomorrow(), start: '15:00', minutes: 60, purpose: 'Doubt session' };
    const results = await Promise.all([cr('/rooms/bookings', booking), faculty('/rooms/bookings', { ...booking, sectionId: 1 })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  });
});

describe('timetable', () => {
  test('loads the IGDTUW timetable for the student section', async () => {
    const rows = (await student('/timetable')).body;
    assert.ok(rows.some((r: any) => r.room === 'E-311' && r.subject.startsWith('Discrete Mathematics')));
  });

  test('dean cannot double-book a room or a section', async () => {
    const meta = (await dean('/meta')).body;
    const id = (list: any[], name: string) => list.find((x) => x.name === name).id;
    const entry = { weekday: 1, start: '11:30', end: '12:30', subject: 'Extra', mode: 'offline', facultyId: null };
    // CSE 3rd Sem CSE1 has DAA in E-311 on Monday 11-1.
    const room = await dean('/timetable', { ...entry, sectionId: id(meta.sections, 'CSE 5th Sem · CSE3'), roomId: id(meta.rooms, 'E-311') });
    assert.equal(room.status, 409);
    const section = await dean('/timetable', { ...entry, sectionId: id(meta.sections, 'CSE 3rd Sem · CSE1'), roomId: id(meta.rooms, 'E-306') });
    assert.equal(section.status, 409);
  });
});

describe('room usage', () => {
  test('counts timetabled hours per room and building; students cannot see it', async () => {
    assert.equal((await student('/usage')).status, 403);
    const u = (await dean('/usage')).body;
    // CSE 3rd Sem CSE1 + CSE2 share E-311: 12 + 11 timetabled hours a week.
    assert.equal(u.rooms.find((r: any) => r.name === 'E-311').hours, 23);
    const cse = u.buildings.find((b: any) => b.name === 'CSE Department');
    assert.equal(cse.capacity, cse.rooms.length * 40);
    const mon11 = cse.cells.find((c: any) => c.day === 1 && c.hour === 11);
    assert.ok(mon11.rooms.includes('E-311'));
  });
});

describe('grievances', () => {
  const file = async () => {
    const [cat] = (await student('/grievances/categories')).body;
    const res = await student('/grievances', { categoryId: cat.id, title: 'Marks not updated', body: 'My internal marks are missing.' });
    return res.body.id as number;
  };

  test('other students cannot read it', async () => {
    const id = await file();
    assert.equal((await other(`/grievances/${id}`)).status, 404);
    assert.equal((await cr(`/grievances/${id}`)).status, 404);
  });

  test('escalates to the dean after the deadline', async () => {
    const id = await file();
    assert.equal((await student(`/grievances/${id}`)).body.escalated_at, null);
    await query(`UPDATE grievances SET due_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    const g = (await dean(`/grievances/${id}`)).body;
    assert.ok(g.escalated_at);
    assert.equal(g.assignee, 'Dean (Demo)');
    assert.equal((await faculty(`/grievances/${id}/action`, { action: 'resolve', note: 'done' })).status, 403);
    assert.equal((await dean(`/grievances/${id}/action`, { action: 'resolve', note: 'Fixed' })).status, 200);
  });

  test('rejecting the solution twice escalates', async () => {
    const id = await file();
    for (let i = 0; i < 2; i++) {
      assert.equal((await faculty(`/grievances/${id}/action`, { action: 'resolve', note: 'Please check' })).status, 200);
      assert.equal((await student(`/grievances/${id}/action`, { action: 'reject', note: 'Still missing' })).status, 200);
    }
    assert.ok((await student(`/grievances/${id}`)).body.escalated_at);
  });
});

describe('online class reports', () => {
  test('faculty report shows to the dean; CR cannot overwrite it', async () => {
    const [cls] = await query(
      `SELECT t.id, (now() AT TIME ZONE $1)::date::text AS d, extract(dow FROM now() AT TIME ZONE $1)::int AS dow
       FROM timetable t JOIN users u ON u.section_id = t.section_id AND u.email = 'cr@demo.test'
       WHERE t.mode = 'online' ORDER BY t.id LIMIT 1`, [TZ]);
    // Put the class on today and give it to the demo faculty, so the test works on any day.
    await query('UPDATE timetable SET weekday = $2 WHERE id = $1', [cls.id, cls.dow]);
    // Two teachers share it: either may file, someone who does not teach it may not.
    const fac2 = await client('faculty2@demo.test');
    const teach = (email: string) => query(
      `INSERT INTO timetable_teachers (timetable_id, name, faculty_id) SELECT $1, name, id FROM users WHERE email = $2`, [cls.id, email]);
    await teach('faculty@demo.test');
    assert.equal((await fac2('/online', { timetableId: cls.id, date: cls.d, held: true, attendance: 40 })).status, 403);
    await teach('faculty2@demo.test');
    assert.equal((await fac2('/online', { timetableId: cls.id, date: cls.d, held: true, attendance: 40 })).status, 201);
    const report = { timetableId: cls.id, date: cls.d, held: true, attendance: 42 };
    assert.equal((await faculty('/online', report)).status, 201);
    assert.equal((await cr('/online', { ...report, attendance: 1 })).status, 409);
    const rows = (await dean('/online')).body.classes;
    assert.equal(rows.find((r: any) => r.timetable_id === cls.id).attendance, 42);
  });
});

describe('exam seats', () => {
  test('students see only their seat; bad import changes nothing', async () => {
    assert.equal((await student('/exams/mine')).body.length, 1);
    const d = await tomorrow();
    const res = await dean('/exams/import', { csv: `DEMO002,OS,${d},10:00,E-311,B-1\nNOBODY,OS,${d},10:00,E-311,B-2` });
    assert.equal(res.status, 400);
    assert.equal((await student('/exams/mine')).body.length, 1);
  });
});

describe('accounts', () => {
  const signup = (body: object) => fetch(`${base}/auth/signup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const crSection = async () => (await query(`SELECT section_id FROM users WHERE email = 'cr@demo.test'`))[0].section_id as number;

  test('only college emails can sign up when the domain rule is on', async () => {
    process.env.ALLOWED_EMAIL_DOMAIN = 'igdtuw.ac.in';
    const res = await signup({ name: 'Outsider', email: 'someone@gmail.com', enrollmentNo: 'X123', sectionId: await crSection(), password: 'long-enough-pw' });
    assert.equal(res.status, 400);
    delete process.env.ALLOWED_EMAIL_DOMAIN;
    const open = await signup({ name: 'Any Email', email: 'any.email@gmail.com', enrollmentNo: 'X124', sectionId: 1, password: 'long-enough-pw' });
    assert.equal(open.status, 201, 'with the rule off, any email can sign up');
  });

  test('a new student waits for their CR, who can approve only their own section', async () => {
    const res = await signup({ name: 'New Student', email: 'new.student@igdtuw.ac.in', enrollmentNo: 'T0001', sectionId: await crSection(), password: 'long-enough-pw' });
    assert.equal(res.status, 201);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    const call = async (path: string) => (await fetch(base + path, { headers: { cookie } })).status;
    assert.equal(await call('/me'), 200);
    assert.equal(await call('/rooms'), 403, 'pending users cannot use the app');

    const other = await signup({ name: 'Other Section', email: 'other.section@igdtuw.ac.in', enrollmentNo: 'T0002', sectionId: 1, password: 'long-enough-pw' });
    assert.equal(other.status, 201);
    const pending = (await cr('/people')).body.people;
    assert.deepEqual(pending.map((p: any) => p.name), ['New Student'], 'a CR sees only their own section');
    const otherId = (await query(`SELECT id FROM users WHERE enrollment_no = 'T0002'`))[0].id;
    assert.equal((await cr(`/people/${otherId}`, { action: 'approve' })).status, 403);
    assert.equal((await cr(`/people/${pending[0].id}`, { action: 'approve', role: 'dean' })).status, 403, 'a CR cannot grant roles');
    assert.equal((await student('/people')).status, 403);

    // The pending student shares a link; the CR opens it.
    const me = await (await fetch(`${base}/me`, { headers: { cookie } })).json() as any;
    assert.match(me.approveToken, /^[a-f0-9]{32}$/);
    const viaLink = (await cr(`/people/request/${me.approveToken}`)).body;
    assert.equal(viaLink.name, 'New Student');
    assert.equal(viaLink.canApprove, true);
    const otherCr = (await student(`/people/request/${me.approveToken}`));
    assert.equal(otherCr.status, 403, 'students cannot open requests');

    assert.equal((await cr(`/people/${pending[0].id}`, { action: 'approve' })).status, 200);
    assert.equal(await call('/rooms'), 200);
    assert.equal((await dean(`/people/${otherId}`, { action: 'approve', role: 'cr' })).status, 200);
    assert.equal((await query(`SELECT role FROM users WHERE id = $1`, [otherId]))[0].role, 'cr');
  });

  test('duplicate sign-up is refused', async () => {
    const res = await signup({ name: 'New Student', email: 'new.student@igdtuw.ac.in', enrollmentNo: 'T0009', sectionId: 1, password: 'long-enough-pw' });
    assert.equal(res.status, 409);
  });

  test('password change needs the current password', async () => {
    assert.equal((await other('/account/password', { current: 'wrong', next: 'another-long-pw' })).status, 400);
    assert.equal((await other('/account/password', { current: DEMO_PASSWORD, next: 'another-long-pw' })).status, 200);
  });

  test('the chain: faculty approve CRs, only the Dean approves faculty', async () => {
    const join = async (role: string, email: string, extra: object = {}) => {
      const res = await signup({ name: `New ${role}`, email, role, password: 'long-enough-pw', ...extra });
      assert.equal(res.status, 201);
      return (await query('SELECT id, approve_token FROM users WHERE email = $1', [email]))[0];
    };
    const newCr = await join('cr', 'new.cr@igdtuw.ac.in', { sectionId: 1, enrollmentNo: 'T0100' });
    const newFac = await join('faculty', 'new.faculty@igdtuw.ac.in');
    assert.equal((await signup({ name: 'No Section', email: 'nosec@igdtuw.ac.in', role: 'cr', password: 'long-enough-pw' })).status, 400);

    assert.equal((await cr(`/people/${newCr.id}`, { action: 'approve' })).status, 403, 'a CR cannot approve a CR');
    assert.equal((await faculty(`/people/request/${newFac.approve_token}`)).body.canApprove, false);
    assert.equal((await faculty(`/people/${newFac.id}`, { action: 'approve' })).status, 403, 'faculty cannot approve faculty');
    assert.equal((await faculty(`/people/${newCr.id}`, { action: 'approve', role: 'dean' })).status, 403, 'faculty cannot change roles');
    assert.equal((await faculty(`/people/${newCr.id}`, { action: 'approve' })).status, 200);
    assert.equal((await dean(`/people/${newFac.id}`, { action: 'approve' })).status, 200);
    const after = await query('SELECT role, status, approve_token FROM users WHERE id = ANY($1) ORDER BY id', [[newCr.id, newFac.id]]);
    assert.deepEqual(after, [{ role: 'cr', status: 'active', approve_token: null }, { role: 'faculty', status: 'active', approve_token: null }]);
    assert.equal((await dean(`/people/request/${newCr.approve_token}`)).status, 404, 'used links stop working');
  });

  test('the first Dean is created once from the environment', async () => {
    const { createDean } = await import('../server/init.ts');
    assert.equal(await createDean('Second', 'second.dean@igdtuw.ac.in', 'a-very-long-password', { onlyIfNone: true }), false);
    await assert.rejects(createDean('X', 'x@igdtuw.ac.in', 'short'));
  });
});

describe('fixes from the role review', () => {
  const newUser = async (email: string, role: string, extra = '') => {
    const { hashPassword } = await import('../server/auth.ts');
    await query(`INSERT INTO users (name, email, password_hash, role, section_id, enrollment_no) VALUES ($1,$2,$3,$4,$5,$6)`,
      [`User ${email}`, email, hashPassword(DEMO_PASSWORD), role, role === 'faculty' ? null : 1, role === 'faculty' ? null : `E-${email}${extra}`]);
    return client(email);
  };

  test('health check also checks the database, and security headers are sent', async () => {
    const res = await fetch(base.replace('/api', '/healthz'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  });

  test('a faculty member claims the name printed on the timetable, and sees those classes', async () => {
    const names = (await faculty('/timetable/faculty-names')).body as any[];
    const target = names.find((n) => !n.linked_id && n.name.startsWith('Dr.'));
    assert.ok(target, 'an unlinked faculty name exists');
    const before = (await faculty('/timetable')).body.length;
    assert.equal((await faculty('/timetable/claim', { name: target.name })).status, 200);
    assert.equal((await faculty('/timetable')).body.length, before + target.classes);
    const fac2 = await client('faculty2@demo.test');
    assert.equal((await fac2('/timetable/claim', { name: target.name })).status, 409, 'cannot take a name someone else claimed');
    assert.equal((await student('/timetable/claim', { name: target.name })).status, 403);
    assert.equal((await dean('/timetable/link', { name: target.name, facultyId: null })).status, 200, 'the Dean can unlink');
  });

  test('the Dean assigns who handles a category; open grievances move with it', async () => {
    const cats = (await dean('/grievances/categories')).body as any[];
    const cat = cats.find((c) => c.name === 'Other');
    const [{ id: facId }] = await query(`SELECT id FROM users WHERE email = 'faculty@demo.test'`);
    const g = (await student('/grievances', { categoryId: cat.id, title: 'Library card', body: 'My library card has not arrived.' })).body.id;
    assert.equal((await faculty('/grievances/categories/' + cat.id, { handlerId: facId }, 'PUT')).status, 403);
    assert.equal((await dean('/grievances/categories/' + cat.id, { handlerId: facId }, 'PUT')).status, 200);
    assert.equal((await faculty(`/grievances/${g}`)).body.assigned_to, facId);
    const [{ id: stuId }] = await query(`SELECT id FROM users WHERE email = 'student@demo.test'`);
    assert.equal((await dean('/grievances/categories/' + cat.id, { handlerId: stuId }, 'PUT')).status, 400, 'students cannot handle grievances');
  });

  test('a student withdraws their own open grievance; nobody else can', async () => {
    const [cat] = (await student('/grievances/categories')).body;
    const id = (await student('/grievances', { categoryId: cat.id, title: 'Fan not working', body: 'The fan in my room is broken.' })).body.id;
    assert.equal((await dean(`/grievances/${id}/action`, { action: 'withdraw' })).status, 403);
    assert.equal((await student(`/grievances/${id}/action`, { action: 'withdraw', note: 'Fixed now' })).status, 200);
    assert.equal((await student(`/grievances/${id}`)).body.status, 'closed');
  });

  test('people search is done by the server, within what the approver may see', async () => {
    const res = (await dean('/people?status=active&q=Student%20Demo')).body;
    assert.ok(res.people.length >= 2);
    assert.ok(res.people.every((p: any) => p.name.includes('Student Demo')));
    assert.equal((await dean('/people?status=active&q=%25')).body.people.length, 0, 'wildcards are taken literally');
  });

  test('a person can erase their own account; their details are gone', async () => {
    const me = await newUser('leaving@demo.test', 'student');
    assert.equal((await me('/account/delete', { password: 'wrong' })).status, 400);
    assert.equal((await me('/account/delete', { password: DEMO_PASSWORD })).status, 200);
    assert.equal((await me('/me')).status, 401, 'signed out everywhere');
    const left = await query(`SELECT 1 FROM users WHERE email = 'leaving@demo.test' OR enrollment_no = 'E-leaving@demo.test'`);
    assert.equal(left.length, 0);
  });

  test('the faculty list for new classes only has approved faculty', async () => {
    await query(`INSERT INTO users (name, email, password_hash, role, status) VALUES ('Pending Prof','pp@demo.test','x','faculty','pending')`);
    const meta = (await dean('/meta')).body;
    assert.ok(!meta.faculty.some((f: any) => f.name === 'Pending Prof'));
  });

  test('exam seating: a seat given twice in one upload is refused, with the line', async () => {
    const csv = 'DEMO002,Maths,2027-03-01,10:00,E-311,B-1\nDEMO003,Maths,2027-03-01,10:00,E-311,B-1';
    const res = await dean('/exams/import', { csv });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Line 2/);
    assert.equal((await dean('/exams/import', { csv: 'DEMO002,Maths,2027-03-01,10:00,E-311,B-1\nDEMO003,Maths,2027-03-01,10:00,E-311,B-2' })).body.imported, 2);
    assert.equal((await dean('/exams/published')).body.some((e: any) => e.subject === 'Maths' && e.students === 2), true);
  });

  test('a class with two printed teachers gives both of them access', async () => {
    const [cls] = await query(
      `SELECT t.id, array_agg(x.name ORDER BY x.name) AS names FROM timetable t JOIN timetable_teachers x ON x.timetable_id = t.id
       WHERE NOT EXISTS (SELECT 1 FROM timetable_teachers y WHERE y.timetable_id = t.id AND y.faculty_id IS NOT NULL)
       GROUP BY t.id HAVING count(*) = 2 LIMIT 1`);
    assert.ok(cls, 'a two-teacher class exists');
    const fac2 = await client('faculty2@demo.test');
    assert.equal((await faculty('/timetable/claim', { name: cls.names[0] })).status, 200);
    assert.equal((await fac2('/timetable/claim', { name: cls.names[1] })).status, 200);
    for (const who of [faculty, fac2]) {
      assert.ok((await who('/timetable')).body.some((c: any) => c.id === cls.id), 'both teachers see the class');
    }
    await dean('/timetable/link', { name: cls.names[0], facultyId: null });
    await dean('/timetable/link', { name: cls.names[1], facultyId: null });
  });

  test('printed teacher lines are split into separate names', async () => {
    const { splitTeachers } = await import('../server/teachers.ts');
    assert.deepEqual(splitTeachers('Ms Sonela M, Ms Mitali Bhattacharya'), ['Ms Sonela M', 'Ms Mitali Bhattacharya']);
    assert.deepEqual(splitTeachers('Dr. Nazme / Dr. Vijay / Ms. Karuna'), ['Dr. Nazme', 'Dr. Vijay', 'Ms. Karuna']);
    assert.deepEqual(splitTeachers('Dr Bhavya and Ms Niharkana Dhar'), ['Dr Bhavya', 'Ms Niharkana Dhar']);
    assert.deepEqual(splitTeachers('Ar. Sneha Maji (C) and guides'), ['Ar. Sneha Maji']);
    assert.deepEqual(splitTeachers('M1: Dr. Mohit Ghai, M2: Vanshika Nailwal'), ['Dr. Mohit Ghai', 'Vanshika Nailwal']);
    assert.deepEqual(splitTeachers('Ms Anand'), ['Ms Anand']);
  });
});
