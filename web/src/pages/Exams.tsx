import { api, useLoad } from '../api.ts';
import { Empty, Form, nice, Notice, Skeleton, useSession } from '../ui.tsx';

export function Exams() {
  const { user } = useSession();
  const { data, error, reload } = useLoad<any[]>(user.role === 'dean' ? '/exams/published' : '/exams/mine');

  if (user.role === 'dean') {
    return (
      <>
        <h1>Published seating</h1>
        <Notice error={error} />
        {!data && !error && <Skeleton rows={2} />}
        {data?.length === 0 && <Empty>No upcoming exams published.</Empty>}
        {data?.map((e) => (
          <article className="row" key={`${e.subject}-${e.exam_date}-${e.start}`}>
            <time>{nice(e.exam_date)}<br />{e.start}</time>
            <div><b>{e.subject}</b><span className="muted">{e.students} students · {e.rooms}</span></div>
          </article>
        ))}
        <h2>Publish exam seating</h2>
        <p className="muted">One student per line: <code>enrollment,subject,YYYY-MM-DD,HH:MM,room,seat</code>. If any line is wrong, nothing is saved.</p>
        <Form submit="Publish seating" done="Seating published." onSubmit={async (f) => { await api('/exams/import', { csv: f.csv }); reload(); }}>
          <label>Seating list<textarea name="csv" rows={12} required placeholder="DEMO002,Discrete Mathematics,2027-01-10,10:00,E-311,A-1" /></label>
        </Form>
      </>
    );
  }
  return (
    <>
      <h1>My exam seat</h1>
      <Notice error={error} />
      {!data && !error && <Skeleton rows={2} />}
      {data?.length === 0 && <Empty>No seating published yet. Check back before your exams.</Empty>}
      {data?.map((e) => (
        <article className="card seat" key={e.id}>
          <div><h2>{e.subject}</h2><p className="muted">{nice(e.exam_date)} at {e.start}</p><p>Room <b>{e.room}</b>, {e.building}</p></div>
          <div className="seatno"><span className="muted">Seat</span><b>{e.seat_no}</b></div>
        </article>
      ))}
    </>
  );
}
