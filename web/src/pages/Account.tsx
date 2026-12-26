import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { Empty, Form, Notice, nice, useSession } from '../ui.tsx';

/** Sign-up for students with a college email. The account waits for approval. */
export function Signup({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { data } = useLoad<{ domain: string; sections: { id: number; name: string }[] }>('/auth/sections');
  return (
    <main className="login">
      <h1>Create account</h1>
      <p className="muted">Students only. Your CR or the Dean approves your account before you can use it.</p>
      <Form submit="Create account" onSubmit={async (f) => {
        if (f.password !== f.confirm) throw new Error('Passwords do not match');
        await api('/auth/signup', { name: f.name, email: f.email, enrollmentNo: f.enrollmentNo, sectionId: Number(f.sectionId), password: f.password });
        onDone();
      }}>
        <label>Full name<input name="name" autoComplete="name" required minLength={2} /></label>
        <label>College email<input name="email" type="email" autoComplete="username" required
          placeholder={data ? `you@${data.domain}` : ''} /></label>
        <label>Enrollment no.<input name="enrollmentNo" required minLength={3} /></label>
        <label>Section
          <select name="sectionId" required defaultValue="">
            <option value="" disabled>Choose your section</option>
            {data?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={8} /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required minLength={8} /></label>
      </Form>
      <p className="muted small">We store your name, college email, enrollment no. and section only to run this app for IGDTUW.
        Grievances are visible only to you, the person handling them and the Dean.</p>
      <button className="link" onClick={onBack}>I already have an account</button>
    </main>
  );
}

export function Pending({ name }: { name: string }) {
  return (
    <main className="login">
      <h1>Almost there, {name.split(' ')[0]}</h1>
      <p>Your account is waiting for approval. Ask your CR to approve it under <b>People</b>.</p>
      <button onClick={() => location.reload()}>Check again</button>
      <button className="link" onClick={async () => { await api('/auth/logout', {}); location.href = '/'; }}>Sign out</button>
    </main>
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
      <p className="muted">{isDean ? 'Approve accounts and set roles.' : 'Approve students of your section. Only approve people you know are in your class.'}</p>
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
