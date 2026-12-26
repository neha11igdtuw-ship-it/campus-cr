// Validates the timetable sources without touching the database: npm run data:check
import { loadDataset } from './data/load.ts';

const data = loadDataset();
const overlaps: string[] = [];
const byRoom = new Map<string, typeof data.classes>();
for (const c of data.classes) for (const r of c.rooms) byRoom.set(r, [...(byRoom.get(r) ?? []), c]);
for (const [room, list] of byRoom) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.day === b.day && a.start < b.end && b.start < a.end && a.subject !== b.subject) {
      overlaps.push(`${room} day ${a.day} ${a.start > b.start ? a.start : b.start}: ${a.section} ${a.subject} × ${b.section} ${b.subject}`);
    }
  }
}
console.log(`${data.sources.length} sources, ${data.sections.length} sections, ${data.rooms.length} rooms, ${data.classes.length} classes`);
const depts = new Map<string, number>();
for (const r of data.rooms) depts.set(r.department, (depts.get(r.department) ?? 0) + 1);
for (const [d, n] of depts) console.log(`  ${d}: ${n} rooms`);
console.log(`Room clashes: ${overlaps.length}`);
overlaps.forEach((o) => console.log(`  ${o}`));
console.log(`Uncertain readings: ${data.uncertain.length}`);
data.uncertain.forEach((u) => console.log(`  ${u}`));
