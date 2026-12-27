import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, type Group } from '../server/roomStatus.ts';

const none: Group = { free: 0, busy: 0, freeCount: 0, busyCount: 0 };
/** n fresh reports saying free, m saying busy. */
const g = (n: number, m = 0): Group => ({ free: n, busy: m, freeCount: n, busyCount: m });
const run = (o: { classNow?: boolean; staff?: Group; cr?: Group; student?: Group; booked?: boolean }) =>
  assess({ booked: !!o.booked, classNow: !!o.classNow, groups: { staff: o.staff ?? none, cr: o.cr ?? none, student: o.student ?? none } });

test('with no reports the timetable decides, at no more than 50% confidence', () => {
  assert.equal(run({}).status, 'likely_free');
  assert.equal(run({}).confidence, 50);
  assert.ok(run({ staff: g(1) }).confidence > 90);
  assert.equal(run({ classNow: true }).status, 'scheduled');
});

test('students alone cannot mark a timetabled room free', () => {
  assert.equal(run({ classNow: true, student: g(1) }).status, 'scheduled');
  assert.equal(run({ classNow: true, student: g(10) }).status, 'unsure', 'many students only make it uncertain');
});

test('a CR or faculty member confirming a cancelled class makes it free', () => {
  assert.equal(run({ classNow: true, cr: g(1) }).status, 'free');
  assert.equal(run({ classNow: true, staff: g(1) }).status, 'free');
});

test('one faculty report outweighs any number of students', () => {
  assert.equal(run({ staff: g(0, 1), student: g(30) }).status, 'occupied');
  assert.equal(run({ classNow: true, staff: g(1), student: g(0, 30) }).status, 'free');
});

test('a single wrong student report does not flip an empty room', () => {
  assert.equal(run({ student: g(0, 1) }).status, 'likely_free');
  assert.equal(run({ student: g(0, 3), cr: g(0, 1) }).status, 'occupied');
});

test('a CR and faculty disagreeing: faculty wins, with lower confidence', () => {
  const r = run({ staff: g(1), cr: g(0, 1) });
  assert.equal(r.status, 'free');
  assert.ok(r.confidence < run({ staff: g(1) }).confidence);
});

test('old reports fade', () => {
  const fresh = run({ classNow: true, cr: { free: 1, busy: 0, freeCount: 1, busyCount: 0 } });
  const old = run({ classNow: true, cr: { free: 0.1, busy: 0, freeCount: 1, busyCount: 0 } });
  assert.equal(fresh.status, 'free');
  assert.equal(old.status, 'scheduled', 'a 40-minute-old CR report no longer beats the timetable');
});

test('a booking always wins and the signals are returned', () => {
  const r = run({ booked: true, staff: g(5) });
  assert.equal(r.status, 'booked');
  assert.deepEqual(r.signals.map((s) => s.key), ['staff', 'cr', 'student', 'timetable']);
});
