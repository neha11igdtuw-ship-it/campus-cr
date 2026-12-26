/**
 * Merges every timetable source into one dataset for seeding:
 * - igdtuw-cse-odd-2026.ts (hand-transcribed, CSE department)
 * - igdtuw-*.json (one file per department PDF, same conventions)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import * as cse from './igdtuw-cse-odd-2026.ts';

const Time = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);
const File = z.object({
  source: z.string(),
  department: z.string(),
  rooms: z.array(z.object({ name: z.string().min(1), kind: z.string().default('classroom'), department: z.string().optional() })),
  sections: z.array(z.object({ name: z.string().min(1), home: z.string().nullable() })),
  classes: z.array(z.object({
    section: z.string(), day: z.number().int().min(0).max(6), start: Time, end: Time, subject: z.string().min(1),
    rooms: z.array(z.string()).default([]), mode: z.enum(['offline', 'online']).default('offline'),
    batch: z.string().nullable().optional(), faculty: z.string().nullable().optional(), note: z.string().nullable().optional(),
  })),
  uncertain: z.array(z.string()).default([]),
});

export type Room = { name: string; kind: string; department: string; block: string };
export type Section = { name: string; home: string | null; department: string };
export type Class = {
  section: string; day: number; start: string; end: string; subject: string; mode: 'offline' | 'online';
  rooms: string[]; batch: string | null; faculty: string | null; note: string | null;
};
export type Dataset = { sources: string[]; rooms: Room[]; sections: Section[]; classes: Class[]; uncertain: string[] };

const FIRST_YEAR = 'First Year (B.Tech)';
const pad = (t: string) => t.padStart(5, '0');

// Different PDFs spell the same room differently; map them to one name.
// The first-year timetable's legend gives the CSE labs' numbers: "E-105 Database Management System Lab",
// "E-111A Machine Learning and Deep Learning Lab", "E-111B, Networking Lab, CSE Block Ground".
const DBMS = 'E-105 (DBMS Lab)', MLDL = 'E-111A (ML & DL Lab)', NET = 'E-111B (Networking Lab)';
const ALIASES: Record<string, string> = {
  'ML DL Lab': MLDL, 'MLDL Lab': MLDL, 'ML & DL Lab': MLDL, 'E-111A': MLDL,
  'DBMS Lab': DBMS, 'E-105': DBMS,
  'Networking Lab': NET, 'E-111B': NET,
};
// Bare numbers mean different buildings in different PDFs, so they are mapped per department.
const DEPT_ALIASES: Record<string, Record<string, string>> = {
  [FIRST_YEAR]: { '106': '106 (Old Sciences Block)', '106 Old Sciences Block': '106 (Old Sciences Block)', '211': 'IT-211' },
  'Architecture & Planning': {},
};
export const canonicalRoom = (raw: string, dept = '') => {
  const local = DEPT_ALIASES[dept]?.[raw.trim()];
  if (local) return local;
  const name = raw.trim().replace(/\s*\((CSE|IT|ECE|MAE) Block\)$/i, '').replace(/\s+/g, ' ');
  return ALIASES[name] ?? name;
};
const isLab = (name: string) => /lab|workshop|studio/i.test(name);

/** Physical block from the room number's prefix; rooms with no prefix fall back to their department. */
export function blockOf(name: string, department: string): string {
  if (/^E-/.test(name)) return 'E Block';
  if (/^IT-/.test(name)) return 'IT Block';
  if (/^M-/.test(name)) return 'M Block';
  if (/^C-/.test(name)) return 'C Block';
  if (/Old Sciences/i.test(name)) return 'Old Sciences Block';
  if (/Computer Centre/i.test(name)) return 'Computer Centre';
  return {
    'CSE Department': 'E Block',                 // DIC Lab: CSE block ground floor
    'MAE Department': 'MAE labs (block not printed)',
    'Architecture & Planning': 'Architecture rooms (block not printed)',
  }[department] ?? `${department} (block not printed)`;
}

export function loadDataset(): Dataset {
  const files: z.infer<typeof File>[] = [{
    source: cse.SOURCE,
    department: 'CSE Department',
    rooms: cse.ROOMS.map((r) => ({ name: r.name, kind: isLab(r.name) ? 'lab' : 'classroom' })),
    sections: cse.SECTIONS,
    classes: cse.TIMETABLE.map((t) => ({
      ...t, start: `${t.start}:00`, end: `${t.end}:00`, batch: t.batch ?? null, faculty: t.faculty ?? null, note: t.note ?? null,
    })),
    uncertain: [],
  }];
  const dir = new URL('.', import.meta.url);
  for (const name of readdirSync(dir).filter((f) => /^igdtuw-.*\.json$/.test(f)).sort()) {
    const parsed = File.safeParse(JSON.parse(readFileSync(new URL(name, dir), 'utf8')));
    if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues[0].path.join('.')} ${parsed.error.issues[0].message}`);
    files.push(parsed.data);
  }

  // Which department owns a room: the one whose section has it as home room, else the department
  // that schedules it most, with first-year use counting last (those rooms are borrowed).
  const claims = new Map<string, { kind: string; score: Map<string, number> }>();
  const claim = (room: string, dept: string, points: number, kind?: string) => {
    const c = claims.get(room) ?? { kind: kind ?? (isLab(room) ? 'lab' : 'classroom'), score: new Map() };
    if (kind === 'lab' || kind === 'studio') c.kind = kind;
    c.score.set(dept, (c.score.get(dept) ?? 0) + (dept === FIRST_YEAR ? points / 1000 : points));
    claims.set(room, c);
  };

  const sections: Section[] = [];
  const classes: Class[] = [];
  const uncertain: string[] = [];
  for (const f of files) {
    const canon = (r: string) => canonicalRoom(r, f.department);
    for (const r of f.rooms) r.name = canon(r.name);
    for (const s of f.sections) if (s.home) s.home = canon(s.home);
    for (const c of f.classes) c.rooms = [...new Set(c.rooms.map(canon))];
    for (const r of f.rooms) claim(r.name, f.department, 0, r.kind);
    for (const s of f.sections) {
      if (sections.some((x) => x.name === s.name)) throw new Error(`Section "${s.name}" appears in two sources`);
      sections.push({ ...s, department: f.department });
      if (s.home) claim(s.home, f.department, 100);
    }
    for (const c of f.classes) {
      if (!f.sections.some((s) => s.name === c.section)) throw new Error(`${f.source}: unknown section "${c.section}"`);
      c.start = pad(c.start); c.end = pad(c.end);
      if (c.end <= c.start) throw new Error(`${f.source}: ${c.section} ${c.subject} ends before it starts`);
      for (const r of c.rooms) claim(r, f.department, 1);
      classes.push({ ...c, rooms: c.mode === 'online' ? [] : c.rooms, batch: c.batch ?? null, faculty: c.faculty ?? null, note: c.note ?? null });
    }
    uncertain.push(...f.uncertain.map((u) => `${f.department}: ${u}`));
  }

  const rooms: Room[] = [...claims].map(([name, c]) => {
    const department = [...c.score].sort((a, b) => b[1] - a[1])[0][0];
    return { name, kind: c.kind, department, block: blockOf(name, department) };
  }).sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name, undefined, { numeric: true }));

  return { sources: files.map((f) => f.source), rooms, sections, classes, uncertain };
}
