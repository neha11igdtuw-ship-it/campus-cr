import { Link } from 'react-router-dom';
import { useLoad } from '../api.ts';
import { campusTime, campusWeekday, Empty, useSession } from '../ui.tsx';

export function Home() {
  const { user } = useSession();
  const rooms = useLoad<any[]>('/rooms', 30_000);
  const classes = useLoad<any[]>('/timetable');
  const grievances = useLoad<any[]>('/grievances');

  const free = rooms.data?.filter((r) => r.status === 'free' || r.status === 'likely_free') ?? [];
  const today = (classes.data ?? []).filter((c) => c.weekday === campusWeekday() && c.end > campusTime());
  const open = (grievances.data ?? []).filter((g) => g.status === 'open' || g.status === 'in_progress' || (g.status === 'resolved' && g.student_id === user.id));
  const urgent = open.filter((g) => g.escalated_at);

  return (
    <>
      <h1>Hi, {user.name}</h1>
      <div className="actions">
        <Link className="action primary" to="/rooms"><b>{rooms.data ? free.length : '…'}</b>Find a free room now</Link>
        <Link className="action" to="/grievances"><b>{grievances.data ? open.length : '…'}</b>{user.role === 'dean' ? 'Open grievances' : 'Grievances needing attention'}</Link>
        {urgent.length > 0 && <Link className="action urgent" to="/grievances"><b>{urgent.length}</b>Urgent, past deadline</Link>}
        {(user.role === 'faculty' || user.role === 'cr') && <Link className="action" to="/online"><b>✎</b>File online class report</Link>}
        {user.role === 'dean' && <Link className="action" to="/online"><b>✓</b>Today's online classes</Link>}
        {(user.role === 'student' || user.role === 'cr') && <Link className="action" to="/exams"><b>▦</b>My exam seat</Link>}
      </div>
      {user.role !== 'dean' && (
        <section>
          <h2>Rest of today</h2>
          {today.length === 0 && classes.data && <Empty>{user.role === 'faculty' && classes.data.length === 0
            ? <>No classes linked to you yet. <Link to="/timetable">Find your classes on the timetable</Link>.</>
            : 'No more classes today.'}</Empty>}
          {today.map((c) => (
            <article className="row" key={c.id}>
              <time>{c.start}–{c.end}</time>
              <div><b>{c.subject}</b><span className="muted">{c.batch ? `Batch ${c.batch} · ` : ''}{c.room ? `Room ${c.room}` : c.room_note ?? 'Online'} · {c.section}</span></div>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
