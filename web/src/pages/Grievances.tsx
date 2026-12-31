import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../api.ts';
import { Empty, Form, nice, Notice, Skeleton, useSession } from '../ui.tsx';

const STATUS: Record<string, string> = { open: 'Open', in_progress: 'In progress', resolved: 'Solution given', closed: 'Closed' };

function Deadline({ g }: { g: any }) {
  const active = g.status === 'open' || g.status === 'in_progress';
  if (!active) return <span className="badge">{STATUS[g.status]}</span>;
  if (g.escalated_at) return <span className="badge bad">Urgent · with Dean</span>;
  return <span className={`badge ${g.days_left <= 3 ? 'warn' : ''}`}>{STATUS[g.status]} · {g.days_left} day{g.days_left !== 1 && 's'} left</span>;
}

/** The Dean picks who handles each category; new grievances in it go to that person. */
function Handlers() {
  const { meta, user } = useSession();
  const cats = useLoad<any[]>('/grievances/categories');
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const people = [{ id: user.id, name: `${user.name} (you)` }, ...meta.faculty];
  async function save(id: number, handlerId: number, name: string) {
    try { await api(`/grievances/categories/${id}`, { handlerId }, 'PUT'); setMsg({ ok: `${name} now goes to the new handler. Open grievances moved too.` }); cats.reload(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
  }
  return (
    <details className="card">
      <summary>Who handles each category</summary>
      <p className="muted small">New grievances go to this person. If they don't solve one in 15 days it comes to you.</p>
      <Notice {...msg} />
      {!cats.data ? <Skeleton rows={2} /> : (
        <table className="mini"><tbody>
          {cats.data.map((c) => (
            <tr key={c.id}><th>{c.name}</th><td>
              <select aria-label={`Handler for ${c.name}`} value={c.handler_id} onChange={(e) => save(c.id, Number(e.target.value), c.name)}>
                {!people.some((p) => p.id === c.handler_id) && <option value={c.handler_id}>{c.handler}</option>}
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </td></tr>
          ))}
        </tbody></table>
      )}
      {meta.faculty.length === 0 && <p className="small muted">No faculty approved yet. Approve faculty on the People page, then assign them here.</p>}
      <Form submit="Add category" done="Category added." onSubmit={async (f) => {
        await api('/grievances/categories', { name: f.name, handlerId: Number(f.handlerId) }); cats.reload();
      }}>
        <div className="fields">
          <label>New category<input name="name" required minLength={2} maxLength={60} placeholder="Library" /></label>
          <label>Handled by<select name="handlerId">{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
      </Form>
    </details>
  );
}

const PAGE = 20;

export function Grievances() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [closed, setClosed] = useState(PAGE);
  const list = useLoad<any[]>(`/grievances?closed=${closed}`, 60_000);
  const closedShown = list.data?.filter((g) => g.status === 'closed').length ?? 0;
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
      {user.role === 'dean' && <Handlers />}
      <Notice error={list.error} />
      {!list.data && !list.error && <Skeleton rows={4} />}
      {list.data?.length === 0 && <Empty>{canFile ? 'No grievances yet. Use “Raise a grievance” above if something needs fixing.' : 'Nothing assigned to you right now.'}</Empty>}
      {list.data?.map((g) => (
        <Link className="row" key={g.id} to={`/grievances/${g.id}`}>
          <div><b>{g.title}</b><span className="muted">{g.category} · {user.id === g.student_id ? `with ${g.assignee}` : `from ${g.student}`} · {nice(g.created_at)}</span></div>
          <Deadline g={g} />
        </Link>
      ))}
      {closedShown >= closed && <button onClick={() => setClosed(closed + PAGE)}>Show older closed grievances</button>}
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
  if (!g) return error ? <Notice error={error} /> : <Skeleton rows={4} />;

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
            {owns && active && <button disabled={busy} onClick={() => { if (confirm('Withdraw this grievance? It will be closed.')) void act('withdraw'); }}>Withdraw</button>}
          </div>
        </div>
      )}
    </>
  );
}
