import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { campusDate, campusTime, Empty, Form, nice, Notice, useSession } from '../ui.tsx';

const LABEL: Record<string, string> = {
  free: 'Reported free', likely_free: 'Likely free', scheduled: 'Class scheduled', occupied: 'Reported busy', booked: 'Booked',
};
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
  const canBook = user.role !== 'student';
  const refresh = () => { rooms.reload(); bookings.reload(); };

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(''); refresh(); } catch (e) { setError((e as Error).message); }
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
      {rooms.data && <p className="muted">{shown.filter(isFree).length} of {shown.length} shown rooms look free right now.</p>}
      <Notice error={error || rooms.error} />
      <div className="grid">
        {shown.map((r) => (
          <article className={`card room ${r.status}`} key={r.id}>
            <div className="split"><h2>{r.name}</h2><span className="badge">{LABEL[r.status]}</span></div>
            <p className="muted">{r.building}{r.kind !== 'classroom' && ` · ${r.kind}`}{r.capacity && ` · ${r.capacity} seats`}{r.home_section && ` · home of ${r.home_section}`}</p>
            <p>
              {r.status === 'booked' ? `${r.booked_for}: ${r.purpose}, until ${r.booked_until} (${r.booked_by})`
                : r.subject ? `Timetable: ${r.class_section} ${r.subject} until ${r.class_until}`
                : r.next_class_at ? `Next class at ${r.next_class_at}` : 'No more classes today'}
              {r.reports > 0 && <span className="muted"> · {r.reports} recent report{r.reports > 1 && 's'}</span>}
            </p>
            {r.status !== 'booked' && (
              <div className="buttons">
                <button onClick={() => act(() => api(`/rooms/${r.id}/report`, { isFree: true }))}>It's empty</button>
                <button onClick={() => act(() => api(`/rooms/${r.id}/report`, { isFree: false }))}>It's busy</button>
                {canBook && <button className="primary" aria-expanded={booking === r.id} onClick={() => setBooking(booking === r.id ? undefined : r.id)}>Take room</button>}
              </div>
            )}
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
        {bookings.data?.length === 0 && <Empty>Nothing booked.</Empty>}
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
