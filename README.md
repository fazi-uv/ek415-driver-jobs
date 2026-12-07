# EK415 Driver Jobs — Two-Portal System

One app, one shared database, two portals for Faraz's EK415 driver jobs in Sydney.

| Portal | Route | Who | What |
|---|---|---|---|
| **Admin Portal** | `/admin` | Faraz only (User ID "fraz admin" + PIN) | Seven tabs — Home (Dashboard), Post Job, Drivers, Jobs, Weeks, Estimate (full pay summary embedded), Messages (all drivers, chat with any driver). Add drivers, post jobs (open board, or tap a driver chip to assign it straight to them), week-wise view of all jobs showing who accepted each one |
| **Drivers Job Portal** | `/driver` | Drivers only | Login with User ID + personal PIN (set by Faraz in Admin), then My Jobs (today's timeline: accepted + open jobs, **Accept** any open one, **Mark as Done** after the drop), My Earnings (week total with Paid / Still owed split, today + month, payment history), Contact Us (two-way chat with Faraz) |

The home page (`/`) is the login screen (design screen 00): EK415 branding, an Admin/Driver switch, and User ID + PIN on both sides. Estimate lives ONLY as a tab inside the Admin panel — there is no standalone `/estimate` portal (an old link redirects to `/admin`).

## The flow (automatic, no copying between portals)
1. Faraz posts a job in **Admin** (driver chips are optional — no chip = open board; a chip = the job goes straight to that driver; date + time, pickup, drop-off, suburb, pay, additional note) → it appears in the **Drivers Job Portal** as "Not accepted yet" on the open board, or under that driver's name if assigned.
2. A driver logs in on the Drivers tab (User ID + the personal PIN Faraz gave them) and taps **Accept** on any open job → the job leaves the board and lands in the **Admin panel → Estimate tab** under that driver's name, with its pay, date and time — and in Admin → Jobs as "Accepted by <name>". After the drop the driver taps **Mark as Done** in My Jobs (`POST /api/jobs/:id/fulfill-driver`) — one-way, only Faraz can un-mark it.
3. Faraz can also add jobs directly in **Estimate** (manual add) — those are already-done work, so they appear in the totals immediately and never go through the Driver Portal.
4. Chat: a driver opens **Contact Us** in the Drivers tab and messages Faraz; in **Admin → Messages** all drivers are listed, the messaging driver shows a notification badge, Faraz taps the driver and replies in the chat. The driver's own messages show "Sent" until Faraz opens the thread, then "View". A new driver message while the admin panel is open plays a short "tun" ding (Sound On/Off toggle in the admin header).

## Stack — and why
- **Frontend:** React + Vite (`frontend/`), one app with two sections. The design is the 10 screenshots Faraz sent (7 Dec 2026) — clean premium dark, flat gold, **NO glow** (no gold halos, no text shadows, no glowing shadows). Hosted on **Cloudflare Pages** (one domain, two routes).
- **Backend:** Cloudflare **Worker** (`backend/src/index.js`, plain Node-style JavaScript, zero dependencies) + **D1** (one shared SQLite database). Chosen over a Node backend on Render because Faraz already chose Cloudflare hosting, D1 is the single shared database both portals read/write, and Workers never sleep — Render Free sleeps after inactivity, which would break the Driver Portal when a driver opens it at odd hours. The Worker uses Node-compatible JavaScript; the team can later move the same code to a Node server if ever needed.
- **Suburb suggestions:** OpenStreetMap Nominatim, proxied through the Worker (`GET /api/suburbs?q=`). Faraz's Google Maps key is browser-restricted and does not work server-side, so it is **not** used here.
- **Notifications:** Web Push (service worker `public/sw.js` + VAPID, `frontend/src/push.js`) plus in-app top banners driven by the 15s polls. A new job pops on every driver's phone; a chat message pops on the other side's phone. iPhone needs the site added to the Home Screen first (iOS 16.4+) — the portal says so in the UI. See API.md "Push notifications".
- **Repo:** one GitHub repo, suggested name `ek415-driver-jobs` under `fazi-uv` (see `DEPLOY.md` — creating the repo needs Faraz's browser; the GitHub connector cannot create repos).

## Repo layout
```
ek415-driver-system/
├── README.md            # this file
├── DEPLOY.md            # exact deploy steps, incl. what needs Faraz's browser
├── API.md               # API contract (the frontend and backend both follow it)
├── .gitignore
├── package.json         # root scripts: verify-seed, build-seed-sql, test-db
├── seed/
│   └── seed-week-2026-11-30.json   # Week One: 16 drivers, 46 jobs, $3,305 (verified)
├── scripts/
│   ├── verify-seed.mjs  # checks the seed against the verified weekly report
│   ├── build-seed-sql.mjs          # generates backend/seed.sql from the seed JSON
│   └── test-db.mjs      # schema + seed + flow tests on in-memory SQLite
├── backend/             # Cloudflare Worker + D1
│   ├── wrangler.toml    # needs the real D1 database_id after creation
│   ├── schema.sql       # drivers + jobs tables
│   ├── seed.sql         # generated — 16 drivers + 46 jobs
│   ├── .dev.vars.example
│   └── src/index.js     # the whole API, zero dependencies
└── frontend/            # React + Vite app (/admin, /driver)
```

## Seed data (Week One, Mon 30 Nov – Sun 6 Dec 2026)
From Faraz's source sheet `EK415Current22.pdf`, as verified in the EK415 Weekly Transport Report: **46 jobs, 16 drivers, grand total $3,305, no discrepancy**. Daily: Mon $200 (3), Tue $455 (6), Wed $770 (11), Thu $895 (13), Fri $440 (4), Sat $475 (8), Sun $70 (1). Top: Ghuman $485 (7 jobs), Shahzaib $475 (7), Tahir $400 (5, incl. the $0 Kingsgrove job and the $170 Burradoo late cover). Suburb text follows the verified report. Seed jobs load as already-accepted (`source: "seed"`) so Week One shows in Estimate immediately. Next week (Mon 7 – Sun 13 Dec 2026) will be added as **Week Two** when Faraz sends the PDF/jobs.

Verify any time:
```bash
node scripts/verify-seed.mjs   # seed vs the weekly report (33 checks)
node scripts/test-db.mjs       # schema + seed + post → accept → estimate → settle
```

## Auth (v1, simple — see API.md)
- Reads are open (drivers need to see jobs without a login).
- Admin writes need `X-Admin-PIN` = the `ADMIN_PIN` Worker secret. Faraz picks the PIN at deploy time; it is never written in this repo.
- Drivers log in by User ID + personal PIN (`POST /api/drivers/login`). Faraz sets a different User ID and PIN for every driver in the Admin Drivers tab — tap a driver to open their panel: the login strip at the top shows the allotted User ID (✎ Edit) and the PIN pre-filled below it; editing either updates automatically (auto-save, no Save button) — and gives each driver their User ID + PIN personally. A driver with no User ID set yet can still log in with their name + PIN. No self-registration, no OTP. The login is remembered on their phone (the PIN itself is never stored in the browser). Accept uses the logged-in driver. A driver with no PIN set cannot log in yet ("ask Faraz for your login PIN").
- Driver PINs are stored in plain text in D1 (`drivers.pin`) so Faraz can see them in the Admin panel; they are only ever returned to a request carrying a valid admin PIN. Open reads never include them.

## Decisions Faraz should confirm
1. **One domain, two routes** (`/admin`, `/driver`) — not two separate domains. Cheaper, one deploy, and the shared database is what connects them, not the domain.
2. **Workers + D1 instead of Node on Render** — see "Stack" above. No extra monthly cost on Cloudflare's free tier at this scale.
3. **Admin PIN (not full accounts)** for v1; drivers log in with a personal PIN set by Faraz.
4. **Estimate lives inside the Admin panel** (PIN-gated with it) — there is no separate Estimate portal or login for it.
5. **Week labels** are automatic: the earliest week in the DB is Week One, next is Week Two, and so on — each labelled with its Monday–Sunday range.
