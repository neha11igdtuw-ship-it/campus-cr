import { useState } from 'react';
import { api, useLoad } from '../api.ts';
import { Link } from 'react-router-dom';
import { campusDate, Empty, Form, Notice, Skeleton, useSession } from '../ui.tsx';

export function Online() {
  const { user } = useSession();
  const [date, setDate] = useState(campusDate());
  const { data, error, reload } = useLoad<{ classes: any[] }>(`/online?date=${date}`, 60_000);
  const classes = data?.classes ?? [];
  const missing = classes.filter((c) => c.held === null).length;

  return (
    <>
      <h1>Online classes</h1>
      <label>Date<input type="date" value={date} max={campusDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <Notice error={error} />
      {!data && !error && <Skeleton rows={3} />}
      {data && classes.length === 0 && <Empty>No online classes timetabled on this date.
        {user.role === 'faculty' && <> Only classes linked to you show here: <Link to="/timetable">find your classes on the timetable</Link>.</>}</Empty>}
      {user.role === 'dean' && classes.length > 0 && <p><b>{classes.length - missing}</b> of <b>{classes.length}</b> reported · <b>{missing}</b> missing</p>}
      {classes.map((c) => (
        <article className="card" key={c.timetable_id}>
          <div className="split">
            <h2>{c.section} · {c.subject}{c.batch && ` · Batch ${c.batch}`}</h2>
            <span className={`badge ${c.held === null ? 'warn' : c.held ? 'good' : 'bad'}`}>{c.held === null ? 'Not reported' : c.held ? 'Held' : 'Not held'}</span>
          </div>
          <p className="muted">{c.start}–{c.end} · {c.faculty ?? 'Faculty TBA'}</p>
          {c.held !== null && <p>{c.attendance} attended · filed by {c.reported_by}{c.remarks && ` · ${c.remarks}`} {c.link && <a href={c.link} target="_blank" rel="noreferrer">Class link</a>}</p>}
          {user.role !== 'dean' && (
            <details>
              <summary>{c.held === null ? 'File report' : 'Update report'}</summary>
              <Form submit="Send to Dean" done="Sent." onSubmit={async (f) => {
                await api('/online', { timetableId: c.timetable_id, date, held: f.held === 'yes', attendance: Number(f.attendance || 0), link: f.link, remarks: f.remarks });
                reload();
              }}>
                <div className="fields">
                  <label>Class held?<select name="held"><option value="yes">Yes</option><option value="no">No</option></select></label>
                  <label>Students attended<input type="number" name="attendance" min={0} max={1000} defaultValue={c.attendance ?? ''} /></label>
                </div>
                <label>Meeting link (https)<input type="url" name="link" defaultValue={c.link ?? ''} /></label>
                <label>Remarks<input name="remarks" maxLength={500} defaultValue={c.remarks ?? ''} /></label>
              </Form>
            </details>
          )}
        </article>
      ))}
    </>
  );
}
