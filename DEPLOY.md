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
3. Open the Pages site → `/estimate` shows Week One, $3,305.
4. `/admin`: PIN gate appears; wrong PIN is rejected; with the PIN, posting a
   test job works and the job appears in `/driver` for that driver.
5. `/driver`: pick a driver, Accept the test job → it appears in `/estimate`
   under that driver. Then delete the test job from Admin.
6. `/estimate`: manual Add Job works and the total updates; Owed/Paid toggle
   and Settle work.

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
