import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { campusWeekday, DAYS, Empty, Form, Notice, Skeleton, useSession } from '../ui.tsx';

type FacultyName = { name: string; classes: number; linked_id: number | null; linked_to: string | null };

/**
 * The official timetables print names, not accounts. Faculty claim their printed name to see their classes
 * and file online-class reports; the Dean can link or unlink any name.
 */
function LinkNames({ onChange, open }: { onChange: () => void; open: boolean }) {
  const { user, meta } = useSession();
  const names = useLoad<FacultyName[]>('/timetable/faculty-names');
  const [filter, setFilter] = useState(user.role === 'faculty' ? user.name.split(/\s+/).filter((w) => w.length > 2 && !/^(dr|prof|ms|mr|mrs)\.?$/i.test(w)).pop() ?? '' : '');
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const isDean = user.role === 'dean';
  const run = async (fn: () => Promise<any>, ok: string) => {
    try { await fn(); setMsg({ ok }); names.reload(); onChange(); } catch (e) { setMsg({ error: (e as Error).message }); }
  };
  const shown = (names.data ?? []).filter((n) => n.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <details className="card" open={open}>
      <summary>{isDean ? 'Link faculty names to accounts' : 'Find my classes on the timetable'}</summary>
      <p className="muted small">{isDean
        ? 'The published timetables print names. Link each name to a faculty account so their classes and online reports reach them.'
        : 'Pick the name the timetable prints for you. Your classes then show here, and you can file online class reports.'}</p>
      <label>Search names<input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. Sharma" /></label>
      <Notice {...msg} />
      {!names.data ? <Skeleton rows={2} /> : (
        <table className="mini"><tbody>
          {shown.slice(0, 30).map((n) => (
            <tr key={n.name}>
              <th>{n.name}<br /><span className="muted small">{n.classes} classes</span></th>
              <td>{isDean ? (
                <select aria-label={`Account for ${n.name}`} value={n.linked_id ?? ''} onChange={(e) =>
                  run(() => api('/timetable/link', { name: n.name, facultyId: e.target.value ? Number(e.target.value) : null }), `${n.name} updated.`)}>
                  <option value="">Not linked</option>
                  {meta.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              ) : n.linked_id === user.id ? <span className="badge good">Yours</span>
                : n.linked_id ? <span className="muted small">Linked to {n.linked_to}</span>
                : <button onClick={() => run(() => api('/timetable/claim', { name: n.name }), `Linked ${n.classes} classes to you.`)}>This is me</button>}
              </td>
            </tr>
          ))}
        </tbody></table>
      )}
      {names.data && shown.length === 0 && <Empty>No name matches “{filter}”.</Empty>}
      {shown.length > 30 && <p className="muted small">Showing 30 of {shown.length}. Search to narrow it down.</p>}
    </details>
  );
}

export function Timetable() {
  const { user, meta } = useSession();
  const [section, setSection] = useState('');
  const [day, setDay] = useState(campusWeekday() || 1);
  const [error, setError] = useState('');
  const list = useLoad<any[]>(section ? `/timetable?sectionId=${section}` : '/timetable');
  const rows = list.data?.filter((c) => c.weekday === day);
  const options = (items: { id: number; name: string }[]) => items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>);

  return (
    <>
      <h1>Timetable</h1>
      <label>Showing
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">{user.role === 'faculty' ? 'My classes' : user.role === 'dean' ? 'All sections' : 'My section'}</option>
          {options(meta.sections)}
        </select>
      </label>
      <div className="tabs">{[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} className={d === day ? 'on' : ''} onClick={() => setDay(d)}>{DAYS[d]}</button>)}</div>
      <Notice error={error || list.error} />
      {(user.role === 'dean' || user.role === 'faculty') && <LinkNames onChange={list.reload} open={user.role === 'faculty' && !section && list.data?.length === 0} />}
      {!list.data && !list.error && <Skeleton rows={4} />}
      {rows?.length === 0 && <Empty>{user.role === 'faculty' && !section && list.data?.length === 0
        ? 'No classes linked to you yet. Use “Find my classes on the timetable” above.'
        : `No classes on ${DAYS[day]}.`}</Empty>}
      {rows?.map((c) => (
        <article className="row" key={c.id}>
          <time>{c.start}–{c.end}</time>
          <div><b>{c.subject}</b><span className="muted">{c.batch ? `Batch ${c.batch} · ` : ''}{c.room ? `Room ${c.room}` : c.room_note ?? 'Online'} · {c.section} · {c.faculty ?? 'Faculty TBA'}</span></div>
          {user.role === 'dean' && <button onClick={async () => {
            if (!confirm(`Remove ${c.subject} (${c.section}, ${DAYS[c.weekday]} ${c.start})? Its online class reports are deleted too.`)) return;
            try { await api(`/timetable/${c.id}`, {}, 'DELETE'); list.reload(); } catch (e) { setError((e as Error).message); }
          }}>Remove</button>}
        </article>
      ))}
      {user.role === 'dean' && (
        <details className="card">
          <summary>Add a class</summary>
          <Form submit="Add to timetable" done="Added." onSubmit={async (f) => {
            await api('/timetable', {
              sectionId: Number(f.sectionId), batch: f.batch || undefined, weekday: Number(f.weekday), start: f.start, end: f.end, subject: f.subject,
              mode: f.roomId ? 'offline' : 'online', roomId: f.roomId ? Number(f.roomId) : null,
              facultyId: f.facultyId ? Number(f.facultyId) : null,
            });
            list.reload();
          }}>
            <div className="fields">
              <label>Section<select name="sectionId">{options(meta.sections)}</select></label>
              <label>Day<select name="weekday" defaultValue={day}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
              <label>Start<input type="time" name="start" required /></label>
              <label>End<input type="time" name="end" required /></label>
              <label>Room<select name="roomId"><option value="">Online class</option>{options(meta.rooms)}</select></label>
              <label>Faculty<select name="facultyId"><option value="">To be announced</option>{options(meta.faculty)}</select></label>
            </div>
            <label>Subject<input name="subject" required minLength={2} /></label>
            <label>Batch (optional)<input name="batch" maxLength={20} placeholder="A1" /></label>
          </Form>
        </details>
      )}
    </>
  );
}
