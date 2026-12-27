/**
 * Decides whether a room is free from four separate signals, so a few wrong reports can't flip it:
 *
 *   signal      weight   how many reports to count fully
 *   staff         5        1   (faculty and the Dean)
 *   CR            3        1
 *   students     1.5       3   (one student counts as a third)
 *   timetable    1.5 if a class is scheduled now (says busy), 1 if not (says free)
 *
 * Each report group gives a net vote from -1 (all busy) to +1 (all free). Reports fade linearly to
 * nothing over 45 minutes. The score is the weighted mean of the signals, from -1 to +1.
 * A booking always wins.
 */
/** free/busy: report weight after fading; freeCount/busyCount: people on each side. */
export type Group = { free: number; busy: number; freeCount: number; busyCount: number };
export type Signal = { key: 'staff' | 'cr' | 'student' | 'timetable'; label: string; vote: number | null; weight: number; freeCount?: number; busyCount?: number };
export type Verdict = 'booked' | 'free' | 'likely_free' | 'unsure' | 'occupied' | 'scheduled';

const GROUPS = [
  { key: 'staff', label: 'Faculty & Dean', weight: 5, full: 1 },
  { key: 'cr', label: 'CRs', weight: 3, full: 1 },
  { key: 'student', label: 'Students', weight: 1.5, full: 3 },
] as const;
export const THRESHOLD = 0.25;

export function assess(input: { booked: boolean; classNow: boolean; groups: Record<'staff' | 'cr' | 'student', Group> }) {
  const signals: Signal[] = [];
  let sum = 0, total = 0, saidFree = false, saidBusy = false;
  for (const g of GROUPS) {
    const { free, busy, freeCount, busyCount } = input.groups[g.key];
    const strength = free + busy; // after fading
    if (strength <= 0) { signals.push({ key: g.key, label: g.label, vote: null, weight: 0, freeCount: 0, busyCount: 0 }); continue; }
    if (freeCount > 0) saidFree = true;
    if (busyCount > 0) saidBusy = true;
    const vote = (free - busy) / strength;
    const weight = g.weight * Math.min(1, strength / g.full);
    sum += vote * weight; total += weight;
    signals.push({ key: g.key, label: g.label, vote: Math.round(vote * 100) / 100, weight: Math.round(weight * 100) / 100, freeCount, busyCount });
  }
  const ttVote = input.classNow ? -1 : 1, ttWeight = input.classNow ? 1.5 : 1;
  sum += ttVote * ttWeight; total += ttWeight;
  signals.push({ key: 'timetable', label: 'Timetable', vote: ttVote, weight: ttWeight });

  const score = sum / total;
  let status: Verdict;
  if (input.booked) status = 'booked';
  // "Free"/"Busy" only when someone on the spot said so; otherwise the timetable's word.
  else if (score >= THRESHOLD) status = saidFree ? 'free' : 'likely_free';
  else if (score <= -THRESHOLD) status = saidBusy ? 'occupied' : 'scheduled';
  else status = 'unsure';
  // Confidence: how one-sided the score is, scaled by how much on-the-spot evidence there is.
  // The timetable alone gives at most 50%; one CR or faculty report (or three students) gives full evidence.
  const evidence = Math.min(1, (total - ttWeight) / 3);
  const confidence = input.booked ? 100 : Math.round(Math.abs(score) * (0.5 + 0.5 * evidence) * 100);
  return { status, score: Math.round(score * 100) / 100, confidence, signals };
}
