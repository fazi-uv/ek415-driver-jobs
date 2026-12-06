# Deploy — EK415 Driver Jobs (GitHub + Cloudflare)

Target: GitHub repo `fazi-uv/ek415-driver-jobs`, frontend on Cloudflare Pages,
backend on Cloudflare Workers + D1. Everything below is free-tier at this scale.

## What needs Faraz's browser (Haider cannot do these)
1. **Create the empty GitHub repo** — the GitHub connector cannot create repos.
   In his browser: GitHub → New repository → owner `fazi-uv`, name
   `ek415-driver-jobs`, Public, no README/license (the code already has them).
   Then push this folder's contents to it (Haider does the push once the repo
   exists — GitHub sign-in will be needed for that step).
2. **Cloudflare dashboard — create the D1 database** (or run the wrangler
   command below from a logged-in terminal): `wrangler d1 create ek415-driver-jobs`.
   Copy the returned `database_id` into `backend/wrangler.toml`.
3. **Set the admin PIN** — Faraz picks a PIN (any short code he will remember).
   `wrangler secret put ADMIN_PIN` in `backend/`, then type the PIN when asked.
   Never paste the PIN in chat.
4. **Connect Cloudflare Pages to the GitHub repo** (dashboard → Pages →
   Create → Connect to Git): repo `fazi-uv/ek415-driver-jobs`, project name
   `ek415-driver-jobs`, framework preset **Vite**, root directory `frontend`,
   build command `npm run build`, output directory `dist`.
   Add the Pages env var: `VITE_API_URL` = the Worker URL from step 5.
5. **Deploy the Worker** — from `backend/`: `npx wrangler deploy`.
   Note the Worker URL it prints (e.g.
   `https://ek415-driver-jobs-api.<account>.workers.dev`) and put it in the
   Pages `VITE_API_URL` var above, then redeploy Pages.
6. **Apply schema + seed to D1** — from `backend/`:
   `npx wrangler d1 execute ek415-driver-jobs --file=schema.sql --remote`
   `npx wrangler d1 execute ek415-driver-jobs --file=seed.sql --remote`
   (Use `--local` instead of `--remote` for a local test DB.)

## What Haider does (no browser needed)
- Push the code to the repo once it exists.
- Run the wrangler commands above if a logged-in terminal is available.
- Post-deploy checks (see below) and fixing anything that fails.

## Post-deploy checklist (run before telling Faraz it is live)
1. `curl <worker-url>/api/health` → `{ "ok": true, "db": "d1", ... }`.
2. `curl <worker-url>/api/estimate?week=2026-11-30` → grandTotal `3305`,
   jobCount `46`, 16 drivers, Ghuman first at `$485`.
3. Open the Pages site → `/` shows the clean landing (Admin / Driver only).
4. `/admin`: PIN gate appears; wrong PIN is rejected; the panel has five tabs
   (Post Job · Drivers · Jobs · Estimate · Messages) and the Estimate tab embeds the
   full pay summary. With the PIN, posting a test job (date + time, pickup,
   drop-off, suburb, pay, note — no driver) works and the job appears on
   the open board in `/driver` as "Not accepted yet".
5. `/driver`: login with name + the personal PIN Faraz set for that driver
   (Admin → Drivers tab), then Accept the test job → it leaves the board and
   appears in Admin → Estimate under that driver, and in Admin → Jobs as
   "Accepted by <name>" with its pay and time. Then delete the test job
   from Admin.
6. Chat: in `/driver` (logged in) send a test message from Contact Us → in
   `/admin` → Messages the driver shows a notification badge; tap the
   driver, the thread opens (the driver's message flips to "View" in their
   chat) and reply from the panel → the reply appears in the driver's
   Contact Us tab. Delete the test messages from D1 afterwards (no delete
   endpoint in v1). A new driver message while the admin panel is open
   plays a short "tun" ding (after a first tap on the page); the Sound
   On/Off toggle is in the admin header.
7. `/estimate` redirects to `/admin` — there is no standalone Estimate
   portal (two portals only: Admin + Driver).

## Schema changes applied to the live D1 (Dec 2026 — already done)
- `jobs.driver_id` is now NULLABLE (open board: a posted job has no driver
  until someone accepts). Applied by rebuilding the table
  (`jobs_new` → copy 46 rows → drop → rename → recreate the 3 indexes).
  `backend/schema.sql` already has the nullable definition for fresh setups.
- `jobs.time` added (`ALTER TABLE jobs ADD COLUMN time TEXT`, pickup time
  `HH:MM`, NULL when not set). Also in `backend/schema.sql`.
- `drivers.pin` added (`ALTER TABLE drivers ADD COLUMN pin TEXT` — each
  driver's personal login PIN, plain text so Faraz can see it in the Admin
  panel; NULL = no PIN set yet). Also in `backend/schema.sql`. The old
  open `POST /api/drivers/register` endpoint was removed; driver login is
  now `POST /api/drivers/login` (name + PIN). See API.md.
- `messages` table added (`CREATE TABLE IF NOT EXISTS messages` + index —
  driver ↔ admin chat: `driver_id`, `sender_role` driver/admin, `body`,
  `created_at`, `is_read`). Also in `backend/schema.sql`. See API.md.
- Do NOT re-run any of these migrations on the live DB — all are already
  applied (verified: still 16 drivers, 46 jobs, $3,305 after each step).

## Driver login PINs (Faraz sets them — no deploy step)
Each driver logs in with their name + a personal PIN. Faraz sets it in the
Admin panel, Drivers tab: every driver row has a PIN box in front of it
showing the current PIN, with an input + Set PIN button (Clear removes it).
A PIN can also be set when adding a driver. Faraz then gives each driver
their name + PIN personally — the system sends no SMS or email. A driver
with no PIN set sees "ask Faraz for your login PIN" when they try to log in.
PINs are stored in plain text in D1 (`drivers.pin`) so Faraz can see them;
they are only ever returned to a request carrying a valid admin PIN, and
open reads never include them. Do NOT invent PINs for the 16 seed drivers —
Faraz sets each one himself.

## Adding Week Two (Mon 7 – Sun 13 Dec 2026)
When Faraz sends the next week's PDF/jobs: add the jobs the same way as the
seed (new `seed-week-2026-12-07.json` + regenerate/append SQL, or post them
through the Admin Portal). The week automatically becomes **Week Two** —
labels are chronological, no code change needed.

## Local development
```bash
# Backend (needs wrangler + a Cloudflare login for D1; or test logic only:)
node scripts/verify-seed.mjs
node scripts/test-db.mjs

# Frontend
cd frontend && npm install && npm run dev   # VITE_API_URL=http://localhost:8787
```
