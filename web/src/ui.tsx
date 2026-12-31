import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';

export type User = { id: number; name: string; role: 'student' | 'cr' | 'faculty' | 'dean'; section_id: number | null; status: 'pending' | 'active' | 'rejected' };
export type Meta = Record<'sections' | 'rooms' | 'faculty', { id: number; name: string }[]>;
export const Session = createContext<{ user: User; meta: Meta }>(null!);
export const useSession = () => useContext(Session);

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const campus = { timeZone: 'Asia/Kolkata' } as const;
export const campusDate = () => new Date().toLocaleDateString('en-CA', campus);
export const campusTime = () => new Date().toLocaleTimeString('en-GB', { ...campus, hour: '2-digit', minute: '2-digit' });
export const campusWeekday = () => new Date(`${campusDate()}T00:00:00Z`).getUTCDay();
export const nice = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(iso.length > 10 ? campus : {}) });

export const Notice = ({ error, ok }: { error?: string; ok?: string }) =>
  error ? <p className="notice bad" role="alert">{error}</p> : ok ? <p className="notice good" role="status">{ok}</p> : null;

/** Two-panel frame for the signed-out screens: an ink poster and the form. */
export function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="gate">
      <aside className="poster">
        <strong className="brand"><span className="mark">CR</span> Campus CR</strong>
        <h1>Your class,<br /><em>sorted.</em></h1>
        <p>Free rooms, timetables, exam seats and grievances for IGDTUW, in one place.</p>
        <ul><li>Free rooms now</li><li>Timetable</li><li>Exam seat</li><li>15-day grievances</li></ul>
        <span className="stamp" aria-hidden="true">IGDTUW<br />Delhi</span>
      </aside>
      <main className="login">{children}</main>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

/** Grey placeholder blocks shaped like the content that is loading, so the page does not jump when it arrives. */
export const Skeleton = ({ rows = 3, card }: { rows?: number; card?: boolean }) => (
  <div className={card ? 'grid' : ''} aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <div key={i} className={`skeleton ${card ? 'skeleton-card' : 'skeleton-row'}`} />)}
  </div>
);

/** A form that collects its named fields, blocks double submits and shows the outcome. */
export function Form({ onSubmit, submit, done, children }: {
  onSubmit: (f: Record<string, string>) => Promise<unknown>; submit: string; done?: string; children: ReactNode;
}) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; ok?: string }>({});
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setState({ busy: true });
    try {
      await onSubmit(Object.fromEntries(new FormData(form)) as Record<string, string>);
      form.reset();
      setState({ ok: done });
    } catch (err) {
      setState({ error: (err as Error).message });
    }
  }
  return (
    <form onSubmit={handle}>
      {children}
      <Notice error={state.error} ok={state.ok} />
      <button className="primary" disabled={state.busy}>{state.busy ? 'Saving…' : submit}</button>
    </form>
  );
}
