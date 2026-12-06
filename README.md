# EK415 Driver Jobs — Three-Portal System

One app, one shared database, three portals for Faraz's EK415 driver jobs in Sydney.

| Portal | Route | Who | What |
|---|---|---|---|
| **Admin Portal** | `/admin` | Faraz only (PIN) | Add drivers, post jobs, week-wise view of all jobs |
| **Drivers Job Portal** | `/driver` | Drivers only | A driver sees jobs posted for them and **Accepts** them |
| **Estimate Portal** | `/estimate` | Faraz | Accepted jobs under each driver's name with pay, daily/weekly/grand totals, Owed/Paid, settle balance — plus manual add |

## The flow (automatic, no copying between portals)
1. Faraz posts a job in **Admin** → it appears in the **Drivers Job Portal** for that driver.
2. The driver taps **Accept** → the job lands in the **Estimate Portal** under that driver's name, with its pay.
3. Faraz can also add jobs directly in **Estimate** (manual add) — those are already-done work, so they appear in the totals immediately and never go through the Driver Portal.

## Stack — and why
- **Frontend:** React + Vite (`frontend/`), one app with three sections, black & gold like the current Estimate Portal. Hosted on **Cloudflare Pages** (one domain, three routes).
- **Backend:** Cloudflare **Worker** (`backend/src/index.js`, plain Node-style JavaScript, zero dependencies) + **D1** (one shared SQLite database). Chosen over a Node backend on Render because Faraz already chose Cloudflare hosting, D1 is the single shared database all three portals read/write, and Workers never sleep — Render Free sleeps after inactivity, which would break the Driver Portal when a driver opens it at odd hours. The Worker uses Node-compatible JavaScript; the team can later move the same code to a Node server if ever needed.
- **Suburb suggestions:** OpenStreetMap Nominatim, proxied through the Worker (`GET /api/suburbs?q=`). Faraz's Google Maps key is browser-restricted and does not work server-side, so it is **not** used here.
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
└── frontend/            # React + Vite app (/admin, /driver, /estimate)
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
- Drivers accept by picking their own name — no per-driver PIN in v1. Add per-driver PINs later if Faraz wants them.

## Decisions Faraz should confirm
1. **One domain, three routes** (`/admin`, `/driver`, `/estimate`) — not three separate domains. Cheaper, one deploy, and the shared database is what connects them, not the domain.
2. **Workers + D1 instead of Node on Render** — see "Stack" above. No extra monthly cost on Cloudflare's free tier at this scale.
3. **Admin PIN (not full accounts)** for v1; drivers identify by name only.
4. **Estimate Portal stays open** (no login) in v1, like the current portal. Add the admin PIN gate to it later if he wants.
5. **Week labels** are automatic: the earliest week in the DB is Week One, next is Week Two, and so on — each labelled with its Monday–Sunday range.
