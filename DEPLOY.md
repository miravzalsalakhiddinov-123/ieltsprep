# Deploying: GitHub + Vercel + Supabase

One GitHub repo → **one** Vercel project → one Supabase project (Postgres + file
storage). Client and API are served from the same domain, so there's no proxy
URL to keep in sync and no CORS configuration to break.

---

## 1. Push the code to GitHub

```bash
cd ieltsprep-main
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git branch -M main
git push -u origin main
```

If you're re-uploading an update to a repo you already have connected to
Vercel, just commit and push — Vercel redeploys automatically. Nothing else
needs to change.

---

## 2. Create the Supabase project (skip if you already have one)

1. [supabase.com](https://supabase.com) → **New project**.
2. **SQL Editor → New query** → paste the contents of `server/db/schema.sql` →
   run it. This creates all the tables (safe to re-run — it's all
   `CREATE TABLE IF NOT EXISTS`).
3. **Storage → New bucket** → name it `test-files` → keep it **Private**.
4. Collect these values:
   - **Project Settings → Database → Connection string → Transaction pooler**
     (port `6543`) → this is `DATABASE_URL`. Fill in your DB password.
   - **Project Settings → API → Project URL** → `SUPABASE_URL`.
   - **Project Settings → API → service_role key** → `SUPABASE_SERVICE_KEY`
     (never expose this to the client — it's a server-only env var).

---

## 3. Deploy to Vercel — one project

1. [vercel.com](https://vercel.com) → **Add New → Project** → import your repo.
2. **Root Directory**: leave it as the repo root (do **not** point it at
   `client` or `server`). The root `vercel.json` handles both the client build
   and the API function.
3. Framework preset: **Other**.
4. **Environment Variables** (Project Settings → Environment Variables):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | from step 2 |
   | `SUPABASE_URL` | from step 2 |
   | `SUPABASE_SERVICE_KEY` | from step 2 |
   | `SUPABASE_BUCKET` | `test-files` |
   | `JWT_SECRET` | a long random string — generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
   | `NODE_ENV` | `production` |
   | `RESEND_API_KEY` | from resend.com — free account, needed to actually send verification emails. **Without this, signup still "succeeds" but no email is ever sent** (it's silently logged to the server console instead) and students can never verify their account. |
   | `EMAIL_FROM` | e.g. `IELTS Prep <onboarding@resend.dev>` for testing, or your own address once you've verified a sending domain in Resend |
   | `GOOGLE_CLIENT_ID` | optional — only needed if you want the "Sign in with Google" button to work. From Google Cloud Console → APIs & Services → Credentials → OAuth Client ID (Web application). |
   | `GOOGLE_CLIENT_SECRET` | optional, pairs with the above. **Keep this secret** — never put it in client-side code or commit it to git. |

   When creating the Google OAuth Client ID, set the **Authorized redirect URI**
   to exactly `${APP_URL}/api/auth/google/callback` (e.g.
   `https://ieltspreps.vercel.app/api/auth/google/callback`). If
   `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` aren't set, the rest of the app
   (username/password login) still works fine — the Google button just
   won't.

   You do **not** need `CLIENT_ORIGIN` — client and API share one domain now.
   You also do **not** need to set `APP_URL` — it falls back automatically to
   your Vercel deployment URL, which is what the verification link in the
   email uses. Only set it if you're using a custom domain and want the link
   to point there instead of the `*.vercel.app` URL.
5. Deploy.

That's the whole deploy. Every future `git push` to `main` redeploys this one
project — no second project, no URL to paste anywhere.

---

## 4. Seed the first admin account

From your own machine, pointed at the same Supabase database:
```bash
cd server
npm install
cp .env.example .env   # fill in DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY, JWT_SECRET
npm run seed
```
This prints an admin username/password. Log in at your Vercel URL, then create
student accounts from **Admin → Students** and change the admin password.

---

## 5. Verify

- Visit your Vercel URL, log in as admin.
- **Admin → Tests** → upload an HTML test file.
- Open it as a student (or incognito window) — it should render full-screen in
  an iframe and score itself on submit.
- **Admin → Writing Queue** should show writing submissions pending review.

If login "doesn't stick" after refresh, double-check `JWT_SECRET` is set and
that you're visiting the Vercel URL directly (not through some other proxy).

---

## Local development

```bash
# terminal 1
cd server && npm install && cp .env.example .env   # fill in the same values
npm run dev            # http://localhost:4000

# terminal 2
cd client && npm install
npm run dev             # http://localhost:5173, proxies /api to :4000
```

## Running two separate Vercel projects instead

If you ever *do* want client and server as separate Vercel projects (e.g. to
scale them independently), you can still deploy `server/` and `client/` with
their own `Root Directory` settings — just add back a `vercel.json` in
`client/` with a rewrite to your server's URL, and set `CLIENT_ORIGIN` on the
server to the client's URL. The single-project setup above is recommended for
this app's size, though: it's simpler and avoids an entire class of
cross-origin cookie bugs.

---

## Giving admin and students two separate links

By default one deployment serves both the student site (`/`) and the admin
panel (`/admin`) — same link, students just never visit `/admin`. If you'd
rather hand out **two completely separate links** (e.g. so the admin panel
doesn't even exist as far as a student's browser is concerned), do this:

1. Keep your **main project exactly as deployed above** — this stays your
   API + "full" combined app. Note its URL, e.g. `https://ieltsprep-umber.vercel.app`.
2. In Vercel, **Add New → Project**, import the **same repo** again, but this
   time set **Root Directory** to `client`.
3. Environment Variables for this new project:
   | Name | Value |
   |---|---|
   | `VITE_APP_MODE` | `student` |
4. Edit `client/vercel.json`'s rewrite destination to point at your main
   project's URL from step 1 (it already contains a template you can adjust),
   then deploy. This project only mounts the student routes — visiting `/admin`
   here does nothing, and an admin account logging in on it is signed back out.
5. Repeat steps 2–4 once more for a **third** Vercel project, this time with
   `VITE_APP_MODE=admin`. This one only mounts the `/admin` routes (its root
   `/` redirects straight to `/admin`), and a student account logging in here
   is signed back out.

You now have three links: your original combined one (still works, handy as
a fallback), a student-only link to give out to students, and an admin-only
link for yourself/teachers. All three talk to the same database and the same
login cookie mechanism (already configured for cross-domain cookies — see the
notes in `server/middleware/auth.js`), so accounts, tests, results, and
lessons are shared and stay in sync automatically. You never need to
redeploy the main project when you add/change students or lessons — only
`git push` to the repo redeploys any of the three.

---

## December 2026 update: dictation, Speaking & Writing, study timer

Nothing extra to configure. Push to GitHub and Vercel redeploys as usual.

**Database.** The new tables (dictations, writing corrections, speaking
requests/feedback, study sessions) are created automatically the first time
any of those pages is used. If you prefer to do it by hand, run
`server/db/migrations/2026-12-01-dictation-feedback-speaking-study.sql` in the
Supabase SQL editor — it's safe to run more than once.

**Storage.** Voice feedback (writing and speaking) is saved in the same
private `test-files` bucket as test files and streamed through the API, so
only that student and staff can play it. Keep voice notes under about 8
minutes (4 MB): Vercel rejects bigger uploads.

**Optional env var.** `APP_TIMEZONE` (default `Asia/Tashkent`) — used for the
times written into speaking confirmation messages. Study-time reports use
each student's own browser timezone.

**What's where**
- Students: *Practice* now starts with a skill choice (Reading, Listening,
  Listening Dictation, Writing). *Speaking & Writing* holds corrected essays,
  speaking requests and speaking feedback. *Study Timer* is the Pomodoro.
  *Learn* combines Lessons and the Blog.
- Admin: *Tests → Dictation* tab to add dictations. *Correction Studio* to
  mark up essays. *Speaking* for requests and feedback. *Study Time* for every
  student's study hours. Assistants can use the studio, Speaking and Study Time.

**Bands.** Writing: each task's band is the average of TA/TR, CC, LR and GRA,
rounded down to the half band; the overall weights Task 2 twice as much as
Task 1 and is also rounded down. Speaking: the average of FC, LR, GRA and
Pronunciation, rounded down.

### Follow-up changes (same update)
- Students (and staff) can change their password from **Account** in the sidebar.
  Google-only accounts can set a password there too.
- Voice feedback is now served with byte-range support, which iPhone/iPad
  Safari needs to play audio, and new recordings are made in AAC (.m4a)
  when the browser supports it so they play everywhere. If a browser still
  can't play a recording, students get a download link instead.
- Full Mock: students pick a mock, choose which sections to sit, then start.

## Courses update (structured courses + the Task 1 book)

Nothing to configure. The first time the API is hit after deploying, it:

1. creates the course tables (`server/db/migrations/2026-12-02-courses.sql`, also in `db/schema.sql`) and turns on Row Level Security for them, and
2. imports the bundled course **TASK 1 — Guidebook & Workbook** from `server/course-content/ielts-task1-ru/` (9 modules, 75 lessons, 40 exercises, lesson images).

Both steps run once and are safe to repeat (an advisory lock stops two cold starts importing at the same time). If you prefer, run the migration file yourself in the Supabase SQL editor first.

`vercel.json` already includes `server/course-content/**` in the API function bundle — keep that line if you edit the file.

**Access is closed by default.** Students see the course in *Courses* with a lock and a *Request access* button. Approve requests (optionally with an expiry date), grant or revoke access in *Admin → Courses → Access*. Every lesson, exercise, answer and image is checked on the server against `course_access` on each request, so a copied link or API call doesn't open anything without access. The Supabase `anon` and `authenticated` roles have no rights on the course tables (RLS on, privileges revoked) — the app reads them only through the server.

**Writing tasks** in a course go to the *Correction Studio* labelled with the course name. Score TA/TR, CC, LR, GRA there as usual; publishing sends the student a message that opens the essay right inside the lesson. Students can rewrite after a correction; every version is kept.

**Adding answer keys:** the book only has a key for the tea-process ordering task, so the other short-answer exercises are checked by a teacher in *Admin → Courses → Submissions*. To make one mark itself, open the lesson in *Content*, click *Edit exercise & answers* and fill the key boxes (several accepted answers separated by `|`).

To re-run the book conversion from a new PDF, see `tools/course-import/` (PyMuPDF): `extract.py` → `structure.py` → `curate.py`, then copy `out/<slug>` to `server/course-content/`. An existing course is not overwritten on deploy; delete it in *Settings* first if you want a fresh import.

## Speaking practice + Speaking & Writing reorganised

Nothing to configure — the `speaking_topics` table is created automatically on first use (same SQL in `server/db/migrations/2026-12-03-speaking-practice.sql`).

- **Admin → Speaking Topics:** add Part 1 / 2 / 3 topics one by one, or paste a whole list ("Paste many": topics separated by an empty line; first line = topic or cue card, next lines = questions or "You should say" points; in Part 2 a line starting with `?` is a rounding-off question). Topics can be hidden without deleting them.
- **Students → Speaking & Writing** now opens with two choices. *Speaking*: Practice (random topic per part with timers — Part 1 20/25/30 s per question, Part 2 1 min preparation + 2 min talk, Part 3 30/45/60 s; nothing is recorded; practice of a minute or more counts as Speaking time in the study report), Mock interview (the existing booking + feedback), Samples. *Writing*: Practice (writing tests), Essay feedback (corrected essays), Samples. The latest band stays at the top of each.
- **Learn was removed** (Courses replaces it). Samples moved into Speaking & Writing and are managed in *Admin → Samples* (the old Lessons page). Old `/lessons` and `/blog` links go to Courses. Existing mini-lessons and blog posts stay in the database but are no longer shown.
- **Practice is now "Listening & Reading"** (Listening, Reading, Listening Dictation). Writing tests are taken from Speaking & Writing → Writing → Practice; old `/practice?skill=writing` links go there, and leaving a writing test returns there too.

## Skill pickers, coming-soon courses, question-type analytics

Nothing to configure; two small tables/columns are created automatically (`courses.coming_soon`, `test_qtypes`; same SQL in `server/db/migrations/2026-12-04-course-coming-soon.sql`).

- **Listening & Reading** and **Speaking & Writing** open with the same centred skill cards. Listening dictations are listed inside Listening, next to the full tests, with their own green dashed card.
- **Courses → status:** Draft (hidden) · Coming soon (students see the card and a "Coming soon" page, can't request or open lessons) · Published.
- **Analytics:** average, highest and latest are shown as bands (7.0, 7.5 …; the average is rounded to the nearest half band like an IELTS overall). "Success rate by question type" lists every official Reading/Listening type. Types are read from each test file on the server (cached per test in `test_qtypes`), so past attempts are re-sorted with the new rules automatically — no backfill needed.
- **Practice tests:** the first attempt plays the Listening recording once (no pause, skip, seek or speed — volume only), like the exam. Finished Listening/Reading tests get a **Redo** button: free practice with full audio controls and no time limit. Redo answers are never saved — no attempt, no draft, nothing in Analytics — and the saved review keeps the first attempt's answers.

## Uzbek course, memory reading, sidebar "Soon", names

Nothing to configure; new tables are created automatically (`memory_texts`, `app_settings`; same SQL in `server/db/migrations/2026-12-05-memory-reading-and-settings.sql`).

- **TASK 1 — Guidebook & Workbook (O‘zbekcha)** is imported automatically from `server/course-content/ielts-task1-uz/` (same 7 parts, 75 lessons and 40 exercises as the Russian course). It's a separate course, so students request/receive access to it separately.
- **Memory reading** (Admin → Memory Reading): add texts; students find them in Listening & Reading → Reading. Nothing a student writes is saved on the server.
- **Student sidebar** (Admin → Student Sidebar): mark sections "Coming soon" (Vocabulary is marked by default) or add placeholder sections with a note. Full Mock now comes after Speaking & Writing.
- Students (and staff) can change their display name in **Account**.

## Analysis Studio, Listening & Reading Trainer, Planner

Nothing to configure; new tables are created automatically (`analysis_notes`, `trainer_types`, `trainer_tasks`, `trainer_progress`, `planner_tasks`, `planner_challenges`, `planner_checks`; same SQL in `server/db/migrations/2026-12-06-analysis-trainer-planner.sql`). PDFs are made on the server with `pdfkit` (already in `server/package.json`) using the DejaVu fonts in `server/assets/fonts/`, which `vercel.json` now includes — Cyrillic and Uzbek letters print correctly and a typical PDF is 15–30 KB.

- **Analysis Studio:** every Reading and Listening test card has an **Analyse** button (done or not done). It opens the test with no time limit and no auto-submit; the clock counts up and only runs while the tab is visible (counted as study time). Listening gets the full player (pause, ±5 s, speed, seek). Students select words to **translate** (shown above the words), link a **keyword ↔ synonym/paraphrase** (fills the keyword table, colour-coded K1, K2…), mark **distractors** with the reason (crossed out — this is also how MCQ options are eliminated), **highlight** and add **notes**; the keyword table also takes rows typed by hand. Everything autosaves per student per test. **Check answers** shows the score but never creates an attempt or touches Analytics. If the test was done before, the studio starts from that attempt's answers. **PDF** downloads the analysis as “Test N - Reading/Listening.pdf” (N = the number in the test title).
- **Listening & Reading Trainer** (Admin → L&R Trainer): all 15 Reading and 9 Listening question types are listed; each stays “Soon” for students until you tick **Visible**. Per type: a written explanation (## headings, - bullets, 1. lists, **bold**) and an optional YouTube link (embedded). Tasks are made in the **question studio** (passage or transcript + groups: gap fill, TFNG, YNNG, one-answer MCQ, two-answer MCQ, matching; “Paste many” takes `question = answer` lines; alternatives with “/”, optional words in brackets) or by **uploading an HTML file** in the same format as practice tests. Students open tasks straight in the Analysis Studio (they can switch windows; nothing auto-submits); best score per task is kept; the PDF is named “Test {number} - {question type}.pdf”.
- **Planner** (student sidebar): a daily to-do list (unfinished tasks from the last week can be moved to today) and challenges of 1 week, 10, 20 or 30 days (or custom up to 60) with daily tasks, a day grid and streaks. **Admin → Challenges** publishes ready-made challenges students start with one click. Both new sidebar items can be set to “Coming soon” in Admin → Student Sidebar (keys `trainer`, `planner`).

## Speaking test simulation

Nothing to configure; tables are created automatically (`speaking_sim_sets`, `speaking_sim_attempts`; same SQL in `server/db/migrations/2026-12-07-speaking-simulation.sql`). Your voice recordings are stored in the same private Supabase bucket as the test files (`test-files`). If you ever restricted that bucket to certain file types, also allow `audio/*`.

- **Admin → Speaking Simulation → New set:** Part 1 starts with 3 topics (4 + 3 + 3 = 10 questions), Part 2 has the task card (the only text students see) and an optional recording of you reading the topic, Part 3 has 3 questions. Press **Record** next to each question (or upload an audio file under 4 MB), listen, then **Use**. The text you type next to a question is a note for you only — it is never sent to students. Everything saves automatically; tick **Visible to students** when it's ready.
- **Instructions & examiner lines** (button on the same page): the candidate instructions shown before every test (an exam-style default is included — edit freely), where students send the recording (default `t.me/miravzalsalakhiddinov`), and seven optional examiner lines you record once and every set reuses: welcome, Part 1 intro, Part 2 instructions, "start speaking now", Part 2 end, Part 3 intro, end of test. Suggested wording is shown next to each.
- **Students:** Speaking → **Test simulation**. Instructions + microphone check, then the test runs full screen: Part 1 — each question is played, then 20 seconds to answer (moves on automatically); Part 2 — task card on screen, 1 minute to prepare with a notes box (recording paused), 2 minutes to speak ("I've finished" after 1 minute); Part 3 — up to 1 minute per answer, "Next question" after 30 seconds. Nothing can be paused or replayed.
- The whole performance (your questions + the student's answers) is recorded in the browser and converted to an **MP3** (about 3–4 MB for 10 minutes) named "IELTS Speaking - <set> - <student> - <date>.mp3". The end screen tells the student to download it and send it to you on Telegram (with an Open Telegram button). The recording is never uploaded; only "finished" is counted (shown on each set in the admin list).
- **Analysis Studio** now has a full-screen button in its top bar.
