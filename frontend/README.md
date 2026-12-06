# EK415 Driver Jobs — Frontend

Vite + React SPA with three portals, all talking to the Worker API defined in
`../API.md`. No seed data is embedded — every driver and job comes from the API.

## Routes

| Route | Portal |
|---|---|
| `/admin` | Admin Portal (Faraz only) — PIN gate, add drivers, post jobs, week-wise view of all jobs, edit/delete jobs |
| `/driver` | Drivers Job Portal — driver picks their own name, sees only their jobs, Accept only |
| `/estimate` | Estimate Portal — Faraz's pay view: accepted jobs only, per-driver tables grouped by day, header totals, search, Owed/Paid, settle, manual add |

The top switcher links the three sections. Deep links work on static hosts
thanks to `public/_redirects` (`/* /index.html 200`, Cloudflare Pages).

## Run

```bash
npm install
npm run dev      # http://localhost:5173 — /api is proxied to http://localhost:8787
npm run build    # output in dist/
npm run preview  # serve the production build locally
```

## Backend URL

Set `VITE_API_URL` to the Worker URL:

```bash
# .env (do not commit secrets; this is only a URL, not a credential)
VITE_API_URL=https://ek415-driver-jobs-api.<account>.workers.dev
npm run build
```

Default when unset: `http://localhost:8787`. In `npm run dev` the vite proxy
forwards relative `/api` calls to `localhost:8787` anyway, so local dev works
with no env var at all.

## Admin PIN

The admin PIN is **never in code**. Faraz enters it once on `/admin` (or on
`/estimate` to mark paid / settle); it is kept in `sessionStorage` only and
sent as the `X-Admin-PIN` header on admin writes. Closing the tab forgets it.
A `401` from the API drops back to the PIN prompt.

## Notes

- Money: dollars as a number; displayed as `$65` / `$3,305` (no cents for
  whole dollars). A `$0` job renders as `$0`, never hidden.
- Weeks start Monday; week tabs are labelled "Week One", "Week Two", …
  with their Mon–Sun date range, from `GET /api/weeks`.
- Suburb auto-suggestion uses `GET /api/suburbs?q=` only — never Google
  Maps. Free-text suburb entry is always allowed.
- Estimate manual add posts with `status: "accepted", source: "manual"`,
  so entries appear in the totals immediately.
- Driver Portal: no PIN in v1 (per API.md) — a driver proves who they are by
  picking their own name. Drivers can only Accept; they cannot edit pay or
  any job field.
