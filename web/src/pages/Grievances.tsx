import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../api.ts';
import { Empty, Form, nice, Notice, useSession } from '../ui.tsx';

const STATUS: Record<string, string> = { open: 'Open', in_progress: 'In progress', resolved: 'Solution given', closed: 'Closed' };

function Deadline({ g }: { g: any }) {
  const active = g.status === 'open' || g.status === 'in_progress';
  if (!active) return <span className="badge">{STATUS[g.status]}</span>;
  if (g.escalated_at) return <span className="badge bad">Urgent · with Dean</span>;
  return <span className={`badge ${g.days_left <= 3 ? 'warn' : ''}`}>{STATUS[g.status]} · {g.days_left} day{g.days_left !== 1 && 's'} left</span>;
}

export function Grievances() {
  const { user } = useSession();
  const navigate = useNavigate();
  const list = useLoad<any[]>('/grievances', 60_000);
  const categories = useLoad<any[]>('/grievances/categories');
  const canFile = user.role === 'student' || user.role === 'cr';

  return (
    <>
      <h1>Grievances</h1>
      {canFile && (
        <details className="card">
          <summary>Raise a grievance</summary>
          <p className="muted">Resolved within 15 days, or it goes to the Dean automatically.</p>
          <p className="notice">Ragging or sexual harassment? Report it to the official bodies too:{' '}
            <a href="https://www.igdtuw.ac.in/quick-links/anti-ragging" target="_blank" rel="noreferrer">Anti-Ragging Committee</a>,{' '}
            <a href="https://www.igdtuw.ac.in/quick-links/internal-complaints-committee-icc" target="_blank" rel="noreferrer">Internal Complaints Committee</a>,{' '}
            <a href="https://shebox.nic.in/" target="_blank" rel="noreferrer">SHe-Box</a>,{' '}
            <a href="https://www.igdtuw.ac.in/women-helpline" target="_blank" rel="noreferrer">Women Helpline</a>.
            Unresolved after the Dean? <a href="https://samadhaan.ugc.ac.in/" target="_blank" rel="noreferrer">UGC e-Samadhaan</a>.</p>
          <Form submit="Submit" onSubmit={async (f) => {
            const { id } = await api('/grievances', { categoryId: Number(f.categoryId), title: f.title, body: f.body, toDean: f.to === 'dean' });
            navigate(`/grievances/${id}`);
          }}>
            <div className="fields">
              <label>Category<select name="categoryId">{categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.handler})</option>)}</select></label>
              <label>Send to<select name="to"><option value="faculty">Assigned faculty</option><option value="dean">Dean directly</option></select></label>
            </div>
            <label>Title<input name="title" required minLength={5} maxLength={150} /></label>
            <label>What happened?<textarea name="body" rows={5} required minLength={10} maxLength={4000} /></label>
          </Form>
        </details>
      )}
      <Notice error={list.error} />
      {list.data?.length === 0 && <Empty>No grievances.</Empty>}
      {list.data?.map((g) => (
        <Link className="row" key={g.id} to={`/grievances/${g.id}`}>
          <div><b>{g.title}</b><span className="muted">{g.category} · {user.id === g.student_id ? `with ${g.assignee}` : `from ${g.student}`} · {nice(g.created_at)}</span></div>
          <Deadline g={g} />
        </Link>
      ))}
    </>
  );
}

export function GrievanceDetail() {
  const { id } = useParams();
  const { user } = useSession();
  const { data: g, error, reload } = useLoad<any>(`/grievances/${id}`);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  if (!g) return error ? <Notice error={error} /> : <p>Loading…</p>;

  const handles = g.assigned_to === user.id || user.role === 'dean';
  const owns = g.student_id === user.id;
  const active = g.status === 'open' || g.status === 'in_progress';
  async function act(action: string) {
    setBusy(true);
    try { await api(`/grievances/${id}/action`, { action, note }); setNote(''); setFailed(''); reload(); }
    catch (e) { setFailed((e as Error).message); }
    setBusy(false);
  }
  const Button = ({ a, label, primary }: { a: string; label: string; primary?: boolean }) =>
    <button className={primary ? 'primary' : ''} disabled={busy} onClick={() => act(a)}>{label}</button>;

  return (
    <>
      <Link to="/grievances">← All grievances</Link>
      <h1>{g.title}</h1>
      <Deadline g={g} />
      <p className="muted">{g.category} · {g.student} ({g.enrollment_no}) · with {g.assignee} · due {nice(g.due_at)}</p>
      <p className="card body">{g.body}</p>
      <h2>History</h2>
      {g.events.map((e: any) => (
        <article className="row" key={e.id}>
          <time>{nice(e.created_at)}</time>
          <div><b>{e.actor ?? 'System'} · {e.kind}</b>{e.note && <span className="body">{e.note}</span>}</div>
        </article>
      ))}
      {g.status !== 'closed' && (
        <div className="card">
          <label>{handles ? 'Note or solution' : 'Note'}<textarea rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></label>
          <Notice error={failed} />
          <div className="buttons">
            <Button a="reply" label="Add note" />
            {handles && g.status === 'open' && <Button a="start" label="Start working" />}
            {handles && active && <Button a="resolve" label="Send solution" primary />}
            {owns && g.status === 'resolved' && <><Button a="accept" label="Solved, close it" primary /><Button a="reject" label="Not solved" /></>}
          </div>
        </div>
      )}
    </>
  );
}
