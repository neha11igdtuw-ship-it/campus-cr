import { api, useLoad } from '../api.ts';
import { Empty, Form, nice, Notice, useSession } from '../ui.tsx';

export function Exams() {
  const { user } = useSession();
  const { data, error } = useLoad<any[]>('/exams/mine');

  if (user.role === 'dean') {
    return (
      <>
        <h1>Publish exam seating</h1>
        <p className="muted">One student per line: <code>enrollment,subject,YYYY-MM-DD,HH:MM,room,seat</code>. If any line is wrong, nothing is saved.</p>
        <Form submit="Publish seating" done="Seating published." onSubmit={(f) => api('/exams/import', { csv: f.csv })}>
          <label>Seating list<textarea name="csv" rows={12} required placeholder="DEMO002,Discrete Mathematics,2027-01-10,10:00,E-311,A-1" /></label>
        </Form>
      </>
    );
  }
  return (
    <>
      <h1>My exam seat</h1>
      <Notice error={error} />
      {data?.length === 0 && <Empty>No seating published yet.</Empty>}
      {data?.map((e) => (
        <article className="card seat" key={e.id}>
          <div><h2>{e.subject}</h2><p className="muted">{nice(e.exam_date)} at {e.start}</p><p>Room <b>{e.room}</b>, {e.building}</p></div>
          <div className="seatno"><span className="muted">Seat</span><b>{e.seat_no}</b></div>
        </article>
      ))}
    </>
  );
}
