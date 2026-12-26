import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { Empty, Form, Notice, nice, useSession } from '../ui.tsx';

const ROLES = [['student', 'Student'], ['cr', 'CR'], ['faculty', 'Faculty']] as const;

/** Copy or share a link, with a WhatsApp button since that is where classes talk. */
export function ShareLink({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const message = `${text} ${url}`;
  return (
    <div className="share">
      <input readOnly value={url} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
      <div className="share-buttons">
        <button className="primary" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <a className="button" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        {'share' in navigator && <button onClick={() => navigator.share({ text, url }).catch(() => {})}>Share…</button>}
      </div>
    </div>
  );
}

/** Sign-up with a college email. The account waits until someone one level up approves it. */
export function Signup({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { data } = useLoad<{ domain: string | null; sections: { id: number; name: string }[] }>('/auth/sections');
  const preset = new URLSearchParams(location.search).get('section') ?? '';
  const [role, setRole] = useState<'student' | 'cr' | 'faculty'>('student');
  const isStudent = role !== 'faculty';
  return (
    <main className="login">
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
    </main>
  );
}

const WHO = { student: 'your CR', cr: 'a faculty member', faculty: 'the Dean', dean: 'the Dean' } as const;

export function Pending({ user }: { user: { name: string; role: keyof typeof WHO; approveToken?: string; section?: string | null } }) {
  const url = `${location.origin}/approve/${user.approveToken}`;
  return (
    <main className="login">
      <h1>Almost there, {user.name.split(' ')[0]}</h1>
      <p>Your account is waiting for approval. <b>Send this link to {WHO[user.role]}</b>{user.section ? ` of ${user.section}` : ''}. They open it and tap Approve.</p>
      {user.approveToken && <ShareLink url={url} text={`Please approve my Campus CR account (${user.name}${user.section ? `, ${user.section}` : ''}):`} />}
      <button onClick={() => location.reload()}>I've been approved</button>
      <button className="link" onClick={async () => { await api('/auth/logout', {}); location.href = '/'; }}>Sign out</button>
    </main>
  );
}

type Request = Person & { canApprove: boolean; needs: string };

/** Opened from a shared approval link. */
export function Approve() {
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
          To have your account removed, ask the Dean.</p>
      </div>
    </section>
  );
}

type Person = { id: number; name: string; email: string; role: string; enrollment_no: string | null; status: string; created_at: string; section: string | null };

export function People() {
  const { user } = useSession();
  const [status, setStatus] = useState<'pending' | 'active' | 'rejected'>('pending');
  const { data, error, reload } = useLoad<Person[]>(`/people?status=${status}`);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const isDean = user.role === 'dean';

  async function act(p: Person, action: 'approve' | 'reject', role?: string) {
    try {
      await api(`/people/${p.id}`, { action, role });
      setMsg({ ok: `${p.name} ${action === 'approve' ? 'approved' : 'rejected'}` });
      reload();
    } catch (e) { setMsg({ error: (e as Error).message }); }
  }

  return (
    <section>
      <h1>People</h1>
      <p className="muted">{isDean ? 'You approve faculty, and can approve anyone and set roles.'
        : user.role === 'faculty' ? 'You approve CRs (and students if their CR is not here yet).'
        : 'You approve students of your section. Only approve people you know are in your class.'}</p>
      <div className="card">
        <h2>Invite link</h2>
        <p className="small">{user.role === 'cr' ? 'Post this in your class group. Students who join with it land in your section and show up here.'
          : user.role === 'faculty' ? 'Send this to your CRs. They pick “CR” when they join.' : 'Send this to faculty. They pick “Faculty” when they join.'}</p>
        <ShareLink url={`${location.origin}/join${user.role === 'cr' && user.section_id ? `?section=${user.section_id}` : ''}`}
          text={user.role === 'cr' ? 'Join our class on Campus CR:' : 'Join Campus CR:'} />
      </div>
      <div className="tabs">
        {(['pending', 'active', 'rejected'] as const).map((s) =>
          <button key={s} className={s === status ? 'on' : ''} aria-pressed={s === status} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
      </div>
      <Notice error={error || msg.error} ok={msg.ok} />
      {data && !data.length && <Empty>No {status} accounts.</Empty>}
      {data?.map((p) => (
        <div className="card" key={p.id}>
          <strong>{p.name}</strong>
          <p className="small muted">{p.email} · {p.enrollment_no ?? '—'} · {p.section ?? 'No section'} · {p.role} · joined {nice(p.created_at)}</p>
          {p.id !== user.id && (
            <div className="actions">
              {isDean && (
                <select defaultValue={p.role} id={`role-${p.id}`} aria-label={`Role for ${p.name}`}>
                  {['student', 'cr', 'faculty', 'dean'].map((r) => <option key={r} value={r}>{r === 'cr' ? 'CR' : r}</option>)}
                </select>
              )}
              {status !== 'active' || isDean ? (
                <button className="primary" onClick={() => act(p, 'approve', isDean ? (document.getElementById(`role-${p.id}`) as HTMLSelectElement).value : undefined)}>
                  {status === 'active' ? 'Save role' : 'Approve'}
                </button>
              ) : null}
              {status !== 'rejected' && <button onClick={() => act(p, 'reject')}>{status === 'active' ? 'Remove access' : 'Reject'}</button>}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
