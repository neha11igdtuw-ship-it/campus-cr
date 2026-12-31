import { useState } from 'react';
import { useLoad } from '../api.ts';
import { DAYS, Notice, Skeleton } from '../ui.tsx';

type Cell = { day: number; hour: number; rooms: string[] };
type Building = { name: string; rooms: string[]; hours: number; capacity: number; cells: Cell[] };
type Usage = { kind: string; days: number[]; hours: number[]; slotsPerRoom: number; buildings: Building[]; rooms: { id: number; name: string; building: string; block: string; hours: number }[] };

const STEPS = 7;
const pct = (used: number, total: number) => (total ? Math.round((used / total) * 100) : 0);
// 0 has its own empty swatch; anything above 0 falls in one of 7 equal bands.
const step = (p: number) => (p === 0 ? 0 : Math.min(STEPS, Math.ceil((p / 100) * STEPS)));
const hourLabel = (h: number) => `${h}:00`;

function Heatmap({ b, days, hours }: { b: Building; days: number[]; hours: number[] }) {
  const [hover, setHover] = useState<string>();
  const total = b.rooms.length;
  return (
    <div className="heat" role="grid" aria-label={`${b.name}: share of its rooms in use by day and hour`}>
      <div className="heat-row" role="row">
        <span />
        {hours.map((h) => <span key={h} className="heat-col" role="columnheader">{h}</span>)}
      </div>
      {days.map((d) => (
        <div className="heat-row" role="row" key={d}>
          <span className="heat-day" role="rowheader">{DAYS[d]}</span>
          {hours.map((h) => {
            const used = b.cells.find((c) => c.day === d && c.hour === h)?.rooms ?? [];
            const p = pct(used.length, total);
            const key = `${d}-${h}`;
            const label = `${DAYS[d]} ${hourLabel(h)}–${hourLabel(h + 1)}: ${used.length} of ${total} rooms in use (${p}%)`;
            return (
              <span key={key} role="gridcell" tabIndex={0} aria-label={label}
                className={`heat-cell s${step(p)}`}
                onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(undefined)}
                onFocus={() => setHover(key)} onBlur={() => setHover(undefined)}>
                {hover === key && (
                  <span className="tip" role="tooltip">
                    <b>{DAYS[d]} {hourLabel(h)}–{hourLabel(h + 1)}</b>
                    <span>{used.length} of {total} rooms in use · {p}%</span>
                    {used.length > 0 && <span className="muted">{used.join(', ')}</span>}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Legend() {
  return (
    <div className="heat-legend" aria-label="Colour scale: share of the building's rooms in use">
      <span className="muted">Rooms in use</span>
      <span className="key"><i className="heat-cell s0" />None</span>
      <span className="key">1%
        {Array.from({ length: STEPS }, (_, i) => <i key={i} className={`heat-cell s${i + 1}`} />)}
      100%</span>
    </div>
  );
}

const GROUPS = [['department', 'By department'], ['block', 'By block']] as const;
const KINDS = [['classroom', 'Classrooms'], ['lab', 'Labs & studios'], ['all', 'All rooms']] as const;

function Clashes() {
  const { data } = useLoad<any[]>('/usage/clashes');
  if (!data) return null;
  const byRoom = new Map<string, any[]>();
  for (const c of data) byRoom.set(c.room, [...(byRoom.get(c.room) ?? []), c]);
  const rooms = [...byRoom].sort((a, b) => b[1].length - a[1].length);
  return (
    <section>
      <h2>Timetable clashes <span className="muted">· {data.length} in {rooms.length} rooms</span></h2>
      {data.length === 0 && <p className="empty">No room is double-booked in the timetables.</p>}
      {data.length > 0 && <p className="muted">Two different classes in one room at the same time, as published. Rooms with the most clashes first.</p>}
      {rooms.map(([room, list]) => (
        <details className="card clash" key={room}>
          <summary>{room} <span className="muted">· {list[0].department} · {list.length} {list.length === 1 ? 'clash' : 'clashes'}</span></summary>
          {list.map((c, i) => (
            <article className="row" key={i}>
              <time>{DAYS[c.day]} {c.at}</time>
              <div><span>{c.first}</span><span>{c.second}</span></div>
            </article>
          ))}
        </details>
      ))}
    </section>
  );
}

export function Usage() {
  const [kind, setKind] = useState<string>('classroom');
  const [by, setBy] = useState<string>('department');
  const { data, error } = useLoad<Usage>(`/usage?kind=${kind}&by=${by}`);
  const filters = (
    <div className="filter-row">
      <div className="tabs" role="group" aria-label="Group by">
        {GROUPS.map(([k, label]) => <button key={k} className={k === by ? 'on' : ''} aria-pressed={k === by} onClick={() => setBy(k)}>{label}</button>)}
      </div>
      <div className="tabs" role="group" aria-label="Room type">
        {KINDS.map(([k, label]) => <button key={k} className={k === kind ? 'on' : ''} aria-pressed={k === kind} onClick={() => setKind(k)}>{label}</button>)}
      </div>
    </div>
  );
  if (!data) return <><h1>Room usage</h1>{filters}{error ? <Notice error={error} /> : <Skeleton rows={5} />}</>;
  const { buildings, days, hours, slotsPerRoom, rooms } = data;
  const byUse = [...rooms].sort((a, b) => a.hours - b.hours);

  return (
    <>
      <h1>Room usage</h1>
      {filters}
      <p className="muted">From the official timetables, Monday to Friday 9:00–17:00 ({slotsPerRoom} hours per room each week). Online classes use no room. Least used first.</p>

      <section className="usage-summary">
        {buildings.map((b) => {
          const p = pct(b.hours, b.capacity);
          return (
            <article className="card" key={b.name}>
              <div className="split"><h2>{b.name}</h2><b className="big">{p}%</b></div>
              <p className="muted">{b.rooms.length} {kind === 'lab' ? 'labs' : 'rooms'} · {b.hours} of {b.capacity} room-hours used · {b.capacity - b.hours} free</p>
              <div className="meter" role="img" aria-label={`${p}% used`}><span style={{ width: `${p}%` }} /></div>
            </article>
          );
        })}
      </section>

      <Legend />
      {buildings.map((b) => (
        <section key={b.name}>
          <h2>{b.name} <span className="muted">· {b.rooms.length} {b.rooms.length === 1 ? 'room' : 'rooms'}</span></h2>
          <Heatmap b={b} days={days} hours={hours} />
        </section>
      ))}

      <Clashes />

      <section>
        <h2>Each room</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Room</th><th>Department</th><th>Block</th><th>Hours ({slotsPerRoom})</th><th>Used</th></tr></thead>
          <tbody>
            {byUse.map((r) => (
              <tr key={r.id}><td>{r.name}</td><td>{r.building}</td><td>{r.block}</td><td>{r.hours}</td><td>{pct(r.hours, slotsPerRoom)}%</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </>
  );
}
