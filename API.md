# EK415 Driver Jobs — API Contract (v1)

Base URL: `VITE_API_URL` (production: the Worker URL, e.g.
`https://ek415-driver-jobs-api.<account>.workers.dev`; local dev: `http://localhost:8787`).
All requests/responses are JSON. Money is **dollars as a number** in the API
(pay `65` = $65, `0` allowed); the backend stores cents in D1.
Dates are `YYYY-MM-DD`. Weeks start on **Monday**; `weekStart` is that Monday.

## Auth (v1 — simple, to be hardened only if Faraz asks)
- **Reads** (`GET`) are open — drivers need to see their jobs without a login.
- **Admin writes** (`POST`/`PUT`/`DELETE` on drivers & jobs, `POST .../settle`)
  require header `X-Admin-PIN` equal to the Worker's `ADMIN_PIN` secret.
  Without it the Worker returns `401`. If `ADMIN_PIN` is not set at all,
  admin writes fail closed (`503`, "admin PIN not configured").
- **Driver accept** (`POST /api/jobs/:id/accept`) needs no PIN in v1 — the
  driver proves who they are by picking their own name in the Driver Portal.
  Per-driver PINs can be added later if Faraz wants them.
- The frontend keeps the admin PIN only in `sessionStorage`, never in code.

## Types
```ts
type Driver = { id: string; name: string; phone: string; vehicle: string; notes: string; createdAt: string };
type JobStatus = "posted" | "accepted";          // posted = waiting for driver; accepted = driver accepted (or manual/seed entry)
type PaymentStatus = "owed" | "paid";
type JobSource = "admin" | "manual" | "seed";
type Job = {
  id: string; driverId: string; driverName: string;
  date: string;            // YYYY-MM-DD
  pickup: string; dropoff: string; suburb: string; details: string;
  pay: number;             // dollars
  status: JobStatus; paymentStatus: PaymentStatus; source: JobSource;
  weekStart: string;       // Monday of `date`
  createdAt: string; acceptedAt: string | null; settledAt: string | null;
};
type Week = { weekStart: string; weekEnd: string; label: string; jobCount: number; total: number };
// label is "Week One", "Week Two", ... in chronological order of weekStart.
```

## Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | — | `{ ok: true, db: "d1", time }` |
| GET | `/api/drivers` | — | `{ drivers: Driver[] }` (creation order) |
| POST | `/api/drivers` | PIN | `{ name, phone?, vehicle?, notes? }` → `201 { driver }`. `name` required. |
| PUT | `/api/drivers/:id` | PIN | `{ name?, phone?, vehicle?, notes? }` → `{ driver }` |
| DELETE | `/api/drivers/:id` | PIN | `400` if the driver still has jobs; else `{ ok: true }` |
| GET | `/api/jobs?week=&status=&driverId=` | — | `{ jobs: Job[] }` sorted by date, then created order. `week` = weekStart. `status` = `posted` \| `accepted`. |
| POST | `/api/jobs` | PIN | `{ driverId, date, pickup?, dropoff?, suburb, details?, pay, status?, source? }` → `201 { job }`. `suburb` + `pay` required, `pay >= 0`. Default `status` is `"posted"` (Admin post). Estimate manual-add sends `status: "accepted", source: "manual"` (a manual entry is already-done work). `weekStart` is derived from `date`. |
| PUT | `/api/jobs/:id` | PIN | Edit any field except `id` → `{ job }` |
| DELETE | `/api/jobs/:id` | PIN | `{ ok: true }` (UI asks "delete?" first) |
| POST | `/api/jobs/:id/accept` | — | `posted` → `accepted` (sets `acceptedAt`). `409` if already accepted. → `{ job }` |
| POST | `/api/jobs/:id/payment` | PIN | `{ paymentStatus: "owed" \| "paid" }` → `{ job }` |
| POST | `/api/drivers/:id/settle` | PIN | Marks all that driver's `accepted` + `owed` jobs `paid` (sets `settledAt`). → `{ driverId, settledCount, settledTotal }` |
| GET | `/api/weeks` | — | `{ weeks: Week[] }` chronological. Weeks come from jobs in the DB. |
| GET | `/api/estimate?week=` | — | `{ weekStart, weekEnd, label, grandTotal, jobCount, dailyTotals: [{ date, jobs, total }], drivers: [{ driverId, name, suburb, jobs: Job[], total, owed, paid }] }`. Only `accepted` jobs. Drivers sorted by `total` desc. `suburb` = the driver's most recent job suburb (may be empty). `week` optional — defaults to the latest week. |
| GET | `/api/suburbs?q=` | — | `{ suggestions: [{ display: string, suburb: string }] }`. OpenStreetMap Nominatim proxy, biased to Australia/Sydney (the Google Maps key is browser-restricted and must NOT be used here). Empty `q` → `{ suggestions: [] }`. |

## Errors
`{ error: string }` with HTTP `400` (bad input), `401` (missing/wrong admin PIN),
`404` (unknown id), `409` (already accepted), `503` (admin PIN not configured).

## Flow (the whole point of the shared DB)
1. Admin posts a job (`POST /api/jobs`, status `posted`) → it appears in the
   Driver Portal for that driver.
2. Driver taps **Accept** (`POST /api/jobs/:id/accept`) → status `accepted`.
3. The job now appears in the Estimate Portal under that driver's name with
   its pay (the Estimate view reads only `accepted` jobs).
4. Faraz can also add jobs directly in Estimate (`POST /api/jobs` with
   `status: "accepted", source: "manual"`); those never pass through the
   Driver Portal. Seed jobs load the same way (`source: "seed"`).

## Frontend notes
- `VITE_API_URL` is the only backend setting. No Google Maps anywhere.
- Suburb field uses `GET /api/suburbs?q=` suggestions; typing free text is
  still allowed (a suburb need not come from the suggestion list).
- Money is displayed as `$65`, `$3,305` — never with cents for whole dollars.
- The `$0` job (Tahir, Kingsgrove) is real and must render as `$0`, not hidden.
