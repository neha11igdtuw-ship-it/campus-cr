# Campus CR

College app for students, CRs, faculty and the Dean: live free-room finder, timetables,
grievances with 15-day escalation, daily online class reports, exam seat lookup, and room usage
heat maps by department and block with a list of timetable clashes.

Stack: React + Vite, Node + Express, PostgreSQL, all TypeScript.

## Run locally

Needs Node 20+ and a running PostgreSQL.

```bash
npm install
npm run db:setup   # creates the cr_app database with demo data
npm run dev        # http://localhost:5173
```

## Data

Rooms, sections and the timetable come from the official IGDTUW timetables for Aug–Dec 2026
(igdtuw.ac.in/academics/time-tables), one file per PDF in `server/data/`:

| File | Source PDF |
|---|---|
| `igdtuw-cse-odd-2026.ts` | Updated Time Table for B.Tech CSE 2026-27 (CSE 3/5/7 sem, MAC 3 sem) |
| `igdtuw-it-odd-2026.json` | IT DEPT Time Table AUG-DEC 2026 (FINAL) |
| `igdtuw-ece-odd-2026.json` | Time Table of Dept. of ECE (August–December 2026) |
| `igdtuw-mae-odd-2026.json` | MAE department Time Table w.e.f. 03.08.2026 |
| `igdtuw-arch-odd-2026.json` | Timetable of B.Arch, August 2026 |
| `igdtuw-sem1a/b-odd-2026.json` | B.Tech first semester Time Table 2026-27 (marked "FIRST VERSION") |

Each JSON file lists `uncertain` readings. `server/data/load.ts` merges the files, unifies room names
and decides which department owns each room. Room capacities are not published, so none are stored.

### Adding or updating a timetable

1. Transcribe the PDF into `server/data/igdtuw-<dept>-<term>.json` (same shape as the others).
2. `npm run data:check` – validates every file and lists room clashes and uncertain readings.
3. `npm run db:seed` (development) – reloads the database.

### Rules applied to the data

- A theory class with no room in its cell is placed in the room printed for that grid.
- Rooms the timetable does not give are left empty with a note, never guessed.
- 7th-semester CSE classes are online (the PDF prints "Online" in place of a room).
- Clashes printed in the official timetables are kept and shown on the Usage page.

Demo logins are `dean@`, `faculty@`, `faculty2@`, `cr@`, `student@`, `student2@` + `demo.test`.
The password is `DEMO_PASSWORD` in `server/seed.ts`.

`npm test` uses a separate `cr_app_test` database. CI (`.github/workflows/ci.yml`) runs data:check, the build and the tests. `npm run db:seed` **erases** the database it targets.

## Rules the app applies

- Room status (`server/roomStatus.ts`): a booking wins. Otherwise four signals are weighed: faculty/Dean reports (weight 5), CR reports (3), student reports (1.5, full only with 3 students), and the timetable (1.5 if a class is on, 1 if not). Each person's latest report counts and fades over 45 minutes. The result is Free, Busy or Unsure (when they disagree), with a confidence that stays at or below 50% until someone reports from the room.
- Bookings: CR, faculty, Dean; up to 3 hours, up to 14 days ahead. A timetabled room can be taken only while it is reported free.
- Grievances: due in 15 days. Overdue, or solution rejected twice (or rejected after the due date), goes to the Dean as urgent.
- Online reports: filed by faculty or CR on the class day or within 2 days.
- Faculty and the timetable: the published timetables print names, not accounts. A faculty member opens **Timetable → Find my classes** and taps “This is me” on their printed name; the Dean can link or unlink any name. Until then their timetable and online reports are empty. A class can have several teachers (a shared lab prints “Ms A, Ms B”): each name is linked separately, and every linked teacher sees the class and can file its online report.
- Grievance categories: the Dean sets who handles each one under **Grievances → Who handles each category**. Open grievances move to the new handler. Students can withdraw their own open grievance.
- Limits: 60 changes a minute per person, 10 grievances a day per student, 10 sign-in tries per 15 minutes.
- Accounts: anyone can delete their own account (**Account → Delete my account**); the Dean can erase a rejected account's details. Records stay, marked “Deleted user”. Room reports are deleted after 30 days.

## Before real students use it

- Forgotten passwords: there is no email reset yet; the person asks the Dean to remove and re-approve them.
- Backups: turn on `.github/workflows/backup.yml` by adding the `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` repository secrets. It keeps an encrypted daily copy for 7 days.
- Rate limits are kept in memory, so they are per server if you ever run more than one.
- Student data falls under the DPDP Act 2023: decide consent, retention and who can access it.

## Operations

- Logs are one JSON line per API request (`level`, `method`, `path`, `status`, `ms`, `user`); requests over 1 s are logged as `warn`.
- `/healthz` checks the database. Render keeps the old version running if a new one fails it, and deploys only after CI passes (`autoDeployTrigger: checksPass`). To roll back by hand: Render → service → **Events** → pick an earlier deploy → **Rollback**.
- Timeouts: 5 s to get a database connection, 10 s per query, 15 s per request in the browser.

## Deploying (Render)

The app is one Docker web service plus PostgreSQL, described in `render.yaml`. On first start it creates the tables and loads the timetables; no demo accounts exist in production.

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, pick the repository. Render reads `render.yaml`.
3. Fill in `INITIAL_DEAN_EMAIL`, `INITIAL_DEAN_NAME` and `INITIAL_DEAN_PASSWORD` (12+ characters) when asked, then **Apply**.
4. Open the `campus-cr.onrender.com` URL, sign in as the Dean, then delete `INITIAL_DEAN_PASSWORD` under the service's **Environment**.

Free plan limits: the web service sleeps after 15 idle minutes (the first visit after that takes about a minute), and the free database expires after 30 days. For real use, switch the database to a paid plan (Basic, about $6/month) before then, or the data is lost.

Accounts: everyone joins at `/join` (any email for now; set `ALLOWED_EMAIL_DOMAIN=igdtuw.ac.in` to allow only college emails) and picks Student, CR or Faculty. The account waits for approval one level up: a CR approves students of their section, faculty approve CRs, the Dean approves faculty (and anyone). After signing up, the person gets an approval link to send (copy or WhatsApp); the approver opens it, signs in and taps Approve. CRs get an invite link on **People** that pre-fills their section. Only the Dean changes roles. Grievance categories start with the Dean as handler; reassign them once faculty have joined.

Data: the app stores names, college emails, enrollment numbers and grievances, which is personal data under India's DPDP Act 2023. Get the college's OK before inviting students, keep the Dean as the contact for deletion requests, and don't put sensitive details in room reports.
