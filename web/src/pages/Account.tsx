import { useEffect, useState } from 'react';
import { api, useDebounced, useLoad } from '../api.ts';
import { Empty, Form, Gate, Notice, nice, Skeleton, useSession } from '../ui.tsx';
import { Ticket } from '../Ticket.tsx';

const ROLES = [['student', 'Student'], ['cr', 'CR'], ['faculty', 'Faculty']] as const;

/** Sign-up with a college email. The account waits until someone one level up approves it. */
export function Signup({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { data } = useLoad<{ domain: string | null; sections: { id: number; name: string }[] }>('/auth/sections');
  const preset = new URLSearchParams(location.search).get('section') ?? '';
  const [role, setRole] = useState<'student' | 'cr' | 'faculty'>('student');
  const isStudent = role !== 'faculty';
  return (
    <Gate>
      <h1>Join Campus CR</h1>
      <p className="muted">{role === 'student' ? 'Your CR approves your account.' : role === 'cr' ? 'A faculty member approves CR accounts.' : 'The Dean approves faculty accounts.'}</p>
      <div className="tabs" role="group" aria-label="I am a">
        {ROLES.map(([k, label]) => <button type="button" key={k} className={k === role ? 'on' : ''} aria-pressed={k === role} onClick={() => setRole(k)}>{label}</button>)}
      </div>
      <Form submit="Create account" onSubmit={async (f) => {
        if (f.password !== f.confirm) throw new Error('Passwords do not match');
        await api('/auth/signup', {
          name: f.name, email: f.email, role, password: f.password,
          ...(isStudent ? { enrollmentNo: f.enrollmentNo, sectionId: Number(f.sectionId) } : {}),
        });
        history.replaceState(null, '', '/');
        onDone();
      }}>
        <label>Full name<input name="name" autoComplete="name" required minLength={2} /></label>
        <label>{data?.domain ? 'College email' : 'Email'}<input name="email" type="email" autoComplete="username" required
          placeholder={data?.domain ? `you@${data.domain}` : 'you@example.com'} /></label>
        {isStudent && <>
          <label>Enrollment no.<input name="enrollmentNo" required minLength={3} /></label>
          <label>Section
            <select name="sectionId" required defaultValue={preset} key={`${preset}-${data?.sections.length}`}>
              <option value="" disabled>Choose your section</option>
              {data?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </>}
        <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={8} /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required minLength={8} /></label>
      </Form>
      <p className="muted small">We store your name, college email, enrollment no. and section only to run this app for IGDTUW.
        Grievances are visible only to you, the person handling them and the Dean.</p>
      <button className="link" onClick={() => { history.replaceState(null, '', '/'); onBack(); }}>I already have an account</button>
    </Gate>
  );
}

const WHO = { student: 'your CR', cr: 'a faculty member', faculty: 'the Dean', dean: 'the Dean' } as const;

export function Pending({ user }: { user: { name: string; role: keyof typeof WHO; approveToken?: string; section?: string | null } }) {
  const url = `${location.origin}/approve/${user.approveToken}`;
  return (
    <Gate>
      <h1>Almost there, {user.name.split(' ')[0]}</h1>
      <p className="muted">Your account is waiting for approval. Send this to {WHO[user.role]}, or let them scan the QR from your phone.</p>
      {user.approveToken && (
        <Ticket kicker="Approval pass" title={user.name} url={url} file="campus-cr-approval"
          message={`Please approve my Campus CR account (${user.name}${user.section ? `, ${user.section}` : ''}):`}>
          <p>{user.role === 'cr' ? 'CR' : user.role[0].toUpperCase() + user.role.slice(1)}{user.section ? ` · ${user.section}` : ''} · needs {WHO[user.role]}</p>
        </Ticket>
      )}
      <button onClick={() => location.reload()}>I've been approved</button>
      <button className="link" onClick={async () => { await api('/auth/logout', {}); location.href = '/'; }}>Sign out</button>
    </Gate>
  );
}

type Request = Person & { canApprove: boolean; needs: string };

/** Opened from a shared approval link. */
export function Approve() {
  const { user } = useSession();
  if (user.role === 'student') {
    return <section><h1>Approve account</h1><p className="notice">Only CRs, faculty and the Dean can approve accounts. Send this link to your CR instead.</p></section>;
  }
  return <ApproveRequest />;
}

function ApproveRequest() {
  const token = location.pathname.split('/')[2] ?? '';
  const { data, error } = useLoad<Request>(`/people/request/${token}`);
  const [done, setDone] = useState<{ error?: string; ok?: string }>({});
  const { user } = useSession();
  async function act(action: 'approve' | 'reject') {
    try {
      await api(`/people/${data!.id}`, { action });
      setDone({ ok: `${data!.name} ${action === 'approve' ? 'can now use Campus CR' : 'was rejected'}.` });
    } catch (e) { setDone({ error: (e as Error).message }); }
  }
  return (
    <section>
      <h1>Approve account</h1>
      <Notice error={error || done.error} ok={done.ok} />
      {!data && !error && <Skeleton rows={1} />}
      {data && (
        <div className="card">
          <strong>{data.name}</strong>
          <p className="small muted">Wants to join as <b>{data.role === 'cr' ? 'CR' : data.role}</b>{data.section ? ` · ${data.section}` : ''}
            {data.email ? ` · ${data.email}` : ''}{data.enrollment_no ? ` · ${data.enrollment_no}` : ''}</p>
          {data.status !== 'pending' ? <p>This request was already handled.</p>
            : !data.canApprove ? <p>You can't approve this one ({user.role === 'cr' ? 'CR' : user.role}). It needs {data.needs}.</p>
            : !done.ok && (
              <>
                <p className="small">Only approve people you know{data.role === 'student' ? ' are in this section' : ''}.</p>
                <div className="actions">
                  <button className="primary" onClick={() => act('approve')}>Approve</button>
                  <button onClick={() => act('reject')}>Reject</button>
                </div>
              </>
            )}
        </div>
      )}
    </section>
  );
}

export function Account() {
  const { user } = useSession();
  return (
    <section>
      <h1>Account</h1>
      <p className="muted">{user.name} · {user.role === 'cr' ? 'CR' : user.role[0].toUpperCase() + user.role.slice(1)}</p>
      <div className="card">
        <h2>Change password</h2>
        <Form submit="Change password" done="Password changed. Other devices were signed out." onSubmit={async (f) => {
          if (f.next !== f.confirm) throw new Error('New passwords do not match');
          await api('/account/password', { current: f.current, next: f.next });
        }}>
          <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
          <label>New password<input name="next" type="password" autoComplete="new-password" required minLength={8} /></label>
          <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" required minLength={8} /></label>
        </Form>
      </div>
      <div className="card">
        <h2>Your data</h2>
        <p className="small">Campus CR keeps your name, email, enrollment no., section, and what you submit (room reports, grievances, class reports)
          to run the app for IGDTUW. Grievances are visible only to you, the assigned handler and the Dean.
          Room reports are deleted after 30 days.</p>
      </div>
      <details className="card">
        <summary>Delete my account</summary>
        <p className="small">Your name, email, enrollment no. and exam seats are erased and you are signed out everywhere.
          Grievances you raised stay with the college, marked “Deleted user”. This cannot be undone.</p>
        <Form submit="Delete my account" onSubmit={async (f) => {
          if (!confirm('Delete your Campus CR account for good?')) throw new Error('Not deleted');
          await api('/account/delete', { password: f.password });
          location.href = '/';
        }}>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        </Form>
      </details>
    </section>
  );
}

type Person = { id: number; name: string; email: string; role: string; enrollment_no: string | null; status: string; created_at: string; section: string | null; decided_by: string | null; decided_at: string | null };

export function People() {
  const { user, meta } = useSession();
  const [status, setStatus] = useState<'pending' | 'active' | 'rejected'>('pending');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [extra, setExtra] = useState<Person[]>([]);
  const [more, setMore] = useState(false);
  const { data, error, reload } = useLoad<{ people: Person[]; more: boolean }>(`/people?status=${status}&q=${encodeURIComponent(q)}`);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const isDean = user.role === 'dean';
  useEffect(() => { setExtra([]); setMore(Boolean(data?.more)); }, [data]);
  const list = [...(data?.people ?? []), ...extra];

  async function loadMore() {
    try {
      const next = await api<{ people: Person[]; more: boolean }>(`/people?status=${status}&q=${encodeURIComponent(q)}&offset=${list.length}`);
      setExtra((e) => [...e, ...next.people]); setMore(next.more);
    } catch (e) { setMsg({ error: (e as Error).message }); }
  }
  async function act(p: Person, action: 'approve' | 'reject', role?: string) {
    try {
      await api(`/people/${p.id}`, { action, role });
      setMsg({ ok: `${p.name} ${action === 'approve' ? (status === 'active' ? 'updated' : 'approved') : status === 'active' ? 'no longer has access' : 'rejected'}` });
      reload();
    } catch (e) { setMsg({ error: (e as Error).message }); }
  }
  async function erase(p: Person) {
    if (!confirm(`Erase ${p.name}'s details for good? Their grievances stay, marked “Deleted user”.`)) return;
    try { await api(`/people/${p.id}`, {}, 'DELETE'); setMsg({ ok: 'Details erased.' }); reload(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
  }

  return (
    <section>
      <h1>People</h1>
      <p className="muted">{isDean ? 'You approve faculty, and can approve anyone and set roles.'
        : user.role === 'faculty' ? 'You approve CRs (and students if their CR is not here yet).'
        : 'You approve students of your section. Only approve people you know are in your class.'}</p>
      <Ticket kicker={user.role === 'cr' ? 'Class invite' : user.role === 'faculty' ? 'CR invite' : 'Faculty invite'}
        title={user.role === 'cr' ? (meta.sections.find((x) => x.id === user.section_id)?.name ?? 'Your section') : 'Join Campus CR'}
        url={`${location.origin}/join${user.role === 'cr' && user.section_id ? `?section=${user.section_id}` : ''}`}
        file="campus-cr-invite" message={user.role === 'cr' ? 'Join our class on Campus CR:' : 'Join Campus CR:'}>
        <p>{user.role === 'cr' ? 'Post it in the class group or show the QR in class. Students who join land in your section and show up below.'
          : user.role === 'faculty' ? 'Send it to your CRs. They pick “CR” when they join, and you approve them here.'
          : 'Send it to faculty. They pick “Faculty” when they join, and you approve them here.'}</p>
      </Ticket>
      <div className="tabs">
        {(['pending', 'active', 'rejected'] as const).map((s) =>
          <button key={s} className={s === status ? 'on' : ''} aria-pressed={s === status} onClick={() => { setStatus(s); setMsg({}); }}>{s[0].toUpperCase() + s.slice(1)}</button>)}
      </div>
      <label>Search<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or enrollment no." /></label>
      <Notice error={error || msg.error} ok={msg.ok} />
      {!data && !error && <Skeleton rows={3} />}
      {data && !list.length && <Empty>{q ? `No ${status} accounts match “${q}”.` : status === 'pending' ? 'No one is waiting. Share the invite above to bring people in.' : `No ${status} accounts.`}</Empty>}
      {list.map((p) => (
        <div className="card person" key={p.id}>
          <span className="avatar" aria-hidden="true">{p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
          <strong>{p.name}<span className="role-chip">{p.role === 'cr' ? 'CR' : p.role}</span></strong>
          <p className="small muted" style={{ margin: 0 }}>{p.email} · {p.enrollment_no ?? '—'} · {p.section ?? 'No section'} · joined {nice(p.created_at)}
            {p.decided_by && ` · ${p.status === 'active' ? 'approved' : 'rejected'} by ${p.decided_by}${p.decided_at ? ` on ${nice(p.decided_at)}` : ''}`}</p>
          <div className="actions">
            {isDean && (
              <select defaultValue={p.role} id={`role-${p.id}`} aria-label={`Role for ${p.name}`}>
                {['student', 'cr', 'faculty', 'dean'].map((r) => <option key={r} value={r}>{r === 'cr' ? 'CR' : r}</option>)}
              </select>
            )}
            {status !== 'active' || isDean ? (
              <button className="primary" onClick={() => act(p, 'approve', isDean ? (document.getElementById(`role-${p.id}`) as HTMLSelectElement).value : undefined)}>
                {status === 'active' ? 'Save role' : status === 'rejected' ? 'Restore' : 'Approve'}
              </button>
            ) : null}
            {status !== 'rejected' && <button onClick={() => {
              if (status === 'active' && !confirm(`Remove ${p.name}'s access? They are signed out and can't use the app until approved again.`)) return;
              void act(p, 'reject');
            }}>{status === 'active' ? 'Remove access' : 'Reject'}</button>}
            {isDean && status === 'rejected' && <button className="danger" onClick={() => erase(p)}>Erase details</button>}
          </div>
        </div>
      ))}
      {more && <button onClick={loadMore}>Show more</button>}
    </section>
  );
}
