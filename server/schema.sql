CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE sections (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE
);

CREATE TABLE users (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('student','cr','faculty','dean')),
  section_id int REFERENCES sections,
  enrollment_no text UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Pending accounts share a link with this token so an approver can open the request.
  approve_token text UNIQUE
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE rooms (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  building text NOT NULL,                   -- owning department
  block text NOT NULL DEFAULT '',           -- physical block, from the room number
  kind text NOT NULL DEFAULT 'classroom' CHECK (kind IN ('classroom','lab','studio')),
  capacity int                              -- not published by the college
);

-- The room printed on a section's timetable. Several sections can share one.
ALTER TABLE sections ADD COLUMN home_room_id int REFERENCES rooms;

-- weekday: 0 = Sunday ... 6 = Saturday. Times are campus local time.
-- A class can use several rooms (batches split across labs, electives in parallel rooms),
-- and combined classes share rooms, so clashes are checked in code, not by a constraint.
CREATE TABLE timetable (
  id serial PRIMARY KEY,
  section_id int NOT NULL REFERENCES sections,
  weekday int NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  subject text NOT NULL,
  batch text,                               -- e.g. A1, B2; NULL = whole section
  faculty_id int REFERENCES users,          -- linked account, if any
  faculty_name text,                        -- as printed on the official timetable
  mode text NOT NULL DEFAULT 'offline' CHECK (mode IN ('offline','online')),
  room_ids int[] NOT NULL DEFAULT '{}',
  room_note text,                           -- e.g. "Room not given"
  CHECK (end_time > start_time),
  CHECK (mode = 'offline' OR room_ids = '{}')
);
CREATE INDEX timetable_day ON timetable (weekday, start_time);

CREATE TABLE room_reports (
  id serial PRIMARY KEY,
  room_id int NOT NULL REFERENCES rooms,
  user_id int NOT NULL REFERENCES users,
  is_free boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bookings (
  id serial PRIMARY KEY,
  room_id int NOT NULL REFERENCES rooms,
  user_id int NOT NULL REFERENCES users,
  section_id int NOT NULL REFERENCES sections,
  purpose text NOT NULL,
  during tstzrange NOT NULL,
  cancelled_at timestamptz,
  EXCLUDE USING gist (room_id WITH =, during WITH &&) WHERE (cancelled_at IS NULL)
);

CREATE TABLE grievance_categories (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  handler_id int NOT NULL REFERENCES users
);

CREATE TABLE grievances (
  id serial PRIMARY KEY,
  student_id int NOT NULL REFERENCES users,
  category_id int NOT NULL REFERENCES grievance_categories,
  title text NOT NULL,
  body text NOT NULL,
  assigned_to int NOT NULL REFERENCES users,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  rejections int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  escalated_at timestamptz
);

CREATE TABLE grievance_events (
  id serial PRIMARY KEY,
  grievance_id int NOT NULL REFERENCES grievances ON DELETE CASCADE,
  actor_id int REFERENCES users,          -- NULL = automatic
  kind text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE online_reports (
  id serial PRIMARY KEY,
  timetable_id int NOT NULL REFERENCES timetable ON DELETE CASCADE,
  class_date date NOT NULL,
  reported_by int NOT NULL REFERENCES users,
  held boolean NOT NULL,
  attendance int NOT NULL CHECK (attendance >= 0),
  link text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (timetable_id, class_date)
);

CREATE TABLE exam_seats (
  id serial PRIMARY KEY,
  student_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  subject text NOT NULL,
  exam_date date NOT NULL,
  start_time time NOT NULL,
  room_id int NOT NULL REFERENCES rooms,
  seat_no text NOT NULL,
  UNIQUE (student_id, exam_date, start_time),
  UNIQUE (room_id, exam_date, start_time, seat_no)
);
