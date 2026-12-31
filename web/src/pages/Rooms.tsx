import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { campusDate, campusTime, Empty, Form, nice, Notice, Skeleton, useSession } from '../ui.tsx';

const LABEL: Record<string, string> = {
  free: 'Free', likely_free: 'Likely free', unsure: 'Unsure', scheduled: 'Class scheduled', occupied: 'Busy', booked: 'Booked',
};
const HOW: Record<string, string> = { dean: 'Your report counts the most.', faculty: 'Your report counts the most.', cr: 'Your report counts more than a student’s.', student: 'Reports from CRs and faculty count more than students’.' };

type Signal = { key: string; label: string; vote: number | null; weight: number; freeCount?: number; busyCount?: number };

/** The four signals behind a verdict, as a compact readout. */
function Signals({ r }: { r: any }) {
  const sigs: Signal[] = r.signals ?? [];
  const word = (s: Signal) => {
    if (s.key === 'timetable') return (s.vote! < 0 ? 'class now' : 'no class');
    if (s.vote === null) return 'no reports';
    return [s.freeCount ? `${s.freeCount} free` : '', s.busyCount ? `${s.busyCount} busy` : ''].filter(Boolean).join(' · ');
  };
  return (
    <ul className="signals" aria-label="What the verdict is based on">
      {sigs.map((s) => (
        <li key={s.key} className={s.vote === null ? 'none' : s.vote > 0.2 ? 'says-free' : s.vote < -0.2 ? 'says-busy' : 'says-mixed'}>
          <span>{s.label}</span><b>{word(s)}</b>
          {s.vote !== null && <i style={{ ['--w' as string]: String(Math.min(1, s.weight / 5)) }} title={`Weight ${s.weight}`} />}
        </li>
      ))}
    </ul>
  );
}
const isFree = (r: any) => r.status === 'free' || r.status === 'likely_free';

export function Rooms() {
  const { user, meta } = useSession();
  const rooms = useLoad<any[]>('/rooms', 20_000);
  const bookings = useLoad<any[]>('/rooms/bookings', 30_000);
  const [onlyFree, setOnlyFree] = useState(false);
  const [dept, setDept] = useState('');
  const [search, setSearch] = useState('');
  const [booking, setBooking] = useState<number>();
  const [error, setError] = useState('');
  // What you reported, shown at once while the server catches up.
  const [said, setSaid] = useState<Record<number, boolean>>({});
  const canBook = user.role !== 'student';
  const refresh = () => { rooms.reload(); bookings.reload(); };

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(''); refresh(); } catch (e) { setError((e as Error).message); }
  };
  const report = async (id: number, free: boolean) => {
    const before = said[id];
    setSaid((s) => ({ ...s, [id]: free }));
    try { await api(`/rooms/${id}/report`, { isFree: free }); setError(''); rooms.reload(); }
    catch (e) { setSaid((s) => ({ ...s, [id]: before } as Record<number, boolean>)); setError((e as Error).message); }
  };

  const shown = [...(rooms.data ?? [])]
    .filter((r) => !onlyFree || isFree(r))
    .filter((r) => !dept || r.building === dept)
    .filter((r) => !search || r.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(isFree(b)) - Number(isFree(a)));

  return (
    <>
      <h1>Rooms right now</h1>
      <div className="filters">
        <label>Department
          <select value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All departments</option>
            {[...new Set((rooms.data ?? []).map((r) => r.building as string))].sort().map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label>Room<input type="search" value={search} placeholder="e.g. E-311" onChange={(e) => setSearch(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> Only free rooms</label>
      </div>
      {rooms.data && <p className="muted">{shown.filter(isFree).length} of {shown.length} shown rooms look free right now. {HOW[user.role]}</p>}
      <Notice error={error || rooms.error} />
      {!rooms.data && !rooms.error && <Skeleton rows={6} card />}
      {rooms.data && shown.length === 0 && <Empty>No rooms match. Clear the search or pick another department.</Empty>}
      <div className="grid">
        {shown.map((r) => (
          <article className={`card room ${r.status}`} key={r.id}>
            <div className="split"><h2>{r.name}</h2><span className="badge">{LABEL[r.status]}</span></div>
            {r.status !== 'booked' && (
              <div className="confidence" title="How sure the app is, from reports and the timetable">
                <span style={{ width: `${Math.max(6, r.confidence)}%` }} /><small>{r.status === 'unsure' ? 'Reports disagree' : `${r.confidence}% sure`}</small>
              </div>
            )}
            <p className="muted">{r.building}{r.kind !== 'classroom' && ` · ${r.kind}`}{r.capacity && ` · ${r.capacity} seats`}{r.home_section && ` · home of ${r.home_section}`}</p>
            <p>
              {r.status === 'booked' ? `${r.booked_for}: ${r.purpose}, until ${r.booked_until} (${r.booked_by})`
                : r.subject ? `Timetable: ${r.class_section} ${r.subject} until ${r.class_until}`
                : r.next_class_at ? `Next class at ${r.next_class_at}` : 'No more classes today'}
            </p>
            {r.status !== 'booked' && <Signals r={r} />}
            {r.status !== 'booked' && (
              <div className="buttons">
                <button className={said[r.id] === true ? 'said' : ''} aria-pressed={said[r.id] === true} onClick={() => report(r.id, true)}>It's empty</button>
                <button className={said[r.id] === false ? 'said' : ''} aria-pressed={said[r.id] === false} onClick={() => report(r.id, false)}>It's busy</button>
                {canBook && <button className="primary" aria-expanded={booking === r.id} onClick={() => setBooking(booking === r.id ? undefined : r.id)}>Take room</button>}
              </div>
            )}
            {said[r.id] !== undefined && r.status !== 'booked' && <p className="said-note" role="status">Thanks, you said it’s {said[r.id] ? 'empty' : 'busy'}. Counts for 45 min.</p>}
            {booking === r.id && (
              <Form submit="Confirm booking" onSubmit={async (f) => {
                await api('/rooms/bookings', {
                  roomId: r.id, date: f.date, start: f.start, minutes: Number(f.minutes), purpose: f.purpose,
                  sectionId: f.sectionId ? Number(f.sectionId) : undefined,
                });
                setBooking(undefined); refresh();
              }}>
                <div className="fields">
                  <label>Date<input type="date" name="date" defaultValue={campusDate()} min={campusDate()} required /></label>
                  <label>Start<input type="time" name="start" defaultValue={campusTime()} required /></label>
                  <label>Length<select name="minutes" defaultValue="60">{[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
                  {user.role !== 'cr' && <label>Section<select name="sectionId" required>{meta.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
                </div>
                <label>Purpose<input name="purpose" minLength={3} maxLength={200} placeholder="Extra class" required /></label>
              </Form>
            )}
          </article>
        ))}
      </div>
      <section>
        <h2>Upcoming bookings</h2>
        {!bookings.data && !bookings.error && <Skeleton rows={2} />}
        {bookings.data?.length === 0 && <Empty>Nothing booked.{canBook ? ' Use “Take room” on a free room to book it.' : ''}</Empty>}
        {bookings.data?.map((b) => (
          <article className="row" key={b.id}>
            <time>{nice(b.date)}<br />{b.start}–{b.end}</time>
            <div><b>Room {b.room} · {b.section}</b><span className="muted">{b.purpose} · {b.booked_by}</span></div>
            {(b.user_id === user.id || user.role === 'dean') && <button onClick={() => act(() => api(`/rooms/bookings/${b.id}`, {}, 'DELETE'))}>Cancel</button>}
          </article>
        ))}
      </section>
    </>
  );
}
