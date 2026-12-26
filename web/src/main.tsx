import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { api, ApiError } from './api.ts';
import { Form, Notice, Session, type Meta, type User } from './ui.tsx';
import { Home } from './pages/Home.tsx';
import { Rooms } from './pages/Rooms.tsx';
import { Timetable } from './pages/Timetable.tsx';
import { Grievances, GrievanceDetail } from './pages/Grievances.tsx';
import { Online } from './pages/Online.tsx';
import { Exams } from './pages/Exams.tsx';
import { Usage } from './pages/Usage.tsx';
import { Account, Approve, Pending, People, Signup } from './pages/Account.tsx';
import './styles.css';

function Login({ onDone }: { onDone: () => void }) {
  const [signup, setSignup] = useState(location.pathname === '/join');
  if (signup) return <Signup onDone={onDone} onBack={() => setSignup(false)} />;
  return (
    <main className="login">
      <h1>Campus CR</h1>
      <p className="muted">For IGDTUW students, CRs, faculty and the Dean.</p>
      <p className="muted">Free rooms, timetables, exam seats and grievances.</p>
      {location.pathname.startsWith('/approve/') && <p className="notice good">Sign in to review this account request.</p>}
      <Form submit="Sign in" onSubmit={async (f) => { await api('/auth/login', f); onDone(); }}>
        <label>College email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <button className="link" onClick={() => setSignup(true)}>New student? Create an account</button>
    </main>
  );
}

function App() {
  const [session, setSession] = useState<{ user: User; meta: Meta } | null>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<any>(null);
  async function load() {
    try {
      const user = await api<User>('/me');
      if (user.status !== 'active') { setPending(user); return; }
      setSession({ user, meta: await api<Meta>('/meta') });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSession(null);
      else setError((e as Error).message);
    }
  }
  useEffect(() => { void load(); }, []);

  if (pending) return <Pending user={pending} />;
  if (error) return <main className="login"><Notice error={error} /></main>;
  if (session === undefined) return <main className="login">Loading…</main>;
  if (!session) return <Login onDone={load} />;

  const { user } = session;
  const links = [
    ['/', 'Home'], ['/rooms', 'Rooms'], ['/timetable', 'Timetable'], ['/grievances', 'Grievances'],
    ...(user.role !== 'student' ? [['/online', 'Online']] : []),
    ...(user.role !== 'faculty' ? [['/exams', 'Exams']] : []),
    ...(user.role !== 'student' ? [['/usage', 'Usage']] : []),
    ...(user.role !== 'student' ? [['/people', 'People']] : []),
  ];

  return (
    <Session.Provider value={session}>
      <BrowserRouter>
        <header>
          <strong>Campus CR</strong>
          <NavLink className="who" to="/account">{user.name}</NavLink>
          <button onClick={async () => { await api('/auth/logout', {}); location.href = '/'; }}>Sign out</button>
        </header>
        <nav>{links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}</nav>
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/rooms" element={<Rooms />} />
            <Route path="/timetable" element={<Timetable />} />
            <Route path="/grievances" element={<Grievances />} />
            <Route path="/grievances/:id" element={<GrievanceDetail />} />
            <Route path="/online" element={<Online />} />
            <Route path="/exams" element={<Exams />} />
            <Route path="/usage" element={<Usage />} />
            <Route path="/people" element={<People />} />
            <Route path="/approve/:token" element={<Approve />} />
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </main>
      </BrowserRouter>
    </Session.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
