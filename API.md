# EK415 Driver Jobs — API Contract (v1)

Base URL: `VITE_API_URL` (production: the Worker URL, e.g.
`https://ek415-driver-jobs-api.<account>.workers.dev`; local dev: `http://localhost:8787`).
All requests/responses are JSON. Money is **dollars as a number** in the API
(pay `65` = $65, `0` allowed); the backend stores cents in D1.
Dates are `YYYY-MM-DD`. Weeks start on **Monday**; `weekStart` is that Monday.

## Auth (v1 — simple, to be hardened only if Faraz asks)
- **Reads** (`GET`) are open — drivers need to see jobs without a login.
- **Admin writes** (`POST`/`PUT`/`DELETE` on drivers & jobs, `POST .../settle`)
  require header `X-Admin-PIN` equal to the Worker's `ADMIN_PIN` secret.
  Without it the Worker returns `401`. If `ADMIN_PIN` is not set at all,
  admin writes fail closed (`503`, "admin PIN not configured").
- **Driver accept** (`POST /api/jobs/:id/accept`) needs no admin PIN — the
  driver proves who they are by logging in on the Drivers tab (User ID +
  their personal PIN). The body carries `{ driverId }` of the accepting driver.
- **Driver login** (`POST /api/drivers/login`) is open — no admin PIN. A
  driver logs in with their **User ID + personal PIN**. The User ID is the
  one Faraz allotted that driver in the Admin Drivers tab (typed by him,
  never auto-generated); a driver with no User ID set yet can still log in
  with their **name + PIN** (the server falls back to the name), so nobody
  is locked out while Faraz rolls the User IDs out. Faraz sets a different
  PIN for every driver in the Admin Drivers tab — tap a driver to open
  their panel: the login strip at the top shows the allotted User ID (✎ Edit)
  and the PIN pre-filled below it; editing either updates automatically
  (auto-save, no Save button) — and gives each driver their User ID + PIN
  personally. A driver with no PIN set yet cannot log in — the API answers
  `401` "ask Faraz for your login PIN". Wrong PIN is `401`; unknown User ID
  is `401`. There is no self-registration and no OTP: driver creation stays
  admin-only. The admin signs in with User ID **"fraz admin"** + the admin
  PIN (validated by a `GET /api/drivers` with `X-Admin-PIN`).
- **Driver PINs** are stored in plain text in D1 (column `drivers.pin`) so
  Faraz can see each PIN in the Admin panel and hand it to that driver.
  They only let a driver accept jobs — they cannot change pay or anything
  else. The PIN **never appears in an open read**: `GET /api/drivers`
  includes `pin` only when the request carries a valid `X-Admin-PIN`;
  the login response never includes it; create/update responses include it
  because those are admin-only calls. The **User ID is not secret** (like
  the name) — `drivers.username` appears in every driver read, open or
  admin; only the PIN is protected.
- The frontend keeps the admin PIN only in `sessionStorage`, never in code.
  The driver login is kept in `localStorage` when "Remember me" is on
  (sessionStorage when it is off) so a driver stays logged in on their own
  phone. The login PIN itself is never stored in the browser.

## Types
```ts
type Driver = { id: string; name: string; username: string | null; phone: string; vehicle: string; notes: string; homeSuburb: string | null; createdAt: string; pin?: string | null };
// `username` is the driver User ID Faraz allotted (NULL = not set yet —
// the driver then logs in with their name + PIN). It is public, like the
// name. `homeSuburb` is the driver's home base (Add Driver, HOME SUBURB
// with quick-pick chips; NULL = not set yet) — public, like the name.
// `pin` appears ONLY in admin responses (GET /api/drivers with a valid
// X-Admin-PIN, and the admin create/update responses). Open reads never
// include it. `pin: null` = no PIN set yet, the driver cannot log in.
type ChatMessage = { id: string; driverId: string; senderRole: "driver" | "admin"; body: string; createdAt: string; isRead: boolean };
// isRead drives the read receipt in the driver's chat: a driver's own
// message shows "Sent" until Faraz opens that driver's thread, then
// "View". Admin messages carry no status in v1.
type DriverThread = { driverId: string; driverName: string; lastBody: string | null; lastAt: string | null; unreadCount: number; messageCount: number };
type JobStatus = "posted" | "accepted";          // posted = open board (no driver yet); accepted = a driver accepted it
type PaymentStatus = "owed" | "paid";
type JobSource = "admin" | "manual" | "seed";
type Job = {
  id: string; driverId: string | null; driverName: string | null; // null = unassigned, not accepted yet
  date: string;            // YYYY-MM-DD
  time: string | null;     // pickup time, "HH:MM" (24-hour), null when not set
  pickup: string; dropoff: string; suburb: string; details: string;
  pay: number;             // dollars
  status: JobStatus; paymentStatus: PaymentStatus; source: JobSource;
  fulfilled: boolean;      // admin marks an ACCEPTED job done (default
                           // false = "Job not fulfilled"). A done/not-done
                           // marker only — it NEVER changes pay, owed/paid,
                           // or estimate totals.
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
| POST | `/api/drivers` | PIN | `{ name, username?, phone?, vehicle?, notes?, homeSuburb?, pin? }` → `201 { driver }`. `name` required. `username` (optional) is the User ID Faraz allots — 3–40 chars, letters/digits/spaces/dots/dashes/underscores, unique case-insensitively (`409` if taken). `homeSuburb` (optional) is the driver's home base, free text, max 80 chars. `pin` (optional) sets the driver's personal login PIN. |
| POST | `/api/drivers/login` | — | Driver login: `{ username, pin }` → `{ driver }`. `username` takes the User ID Faraz allotted, or the driver's name (fallback for drivers with no User ID yet). Matched trimmed, case-insensitive. `401` if the User ID/name is unknown, the PIN is wrong, or no PIN is set yet ("ask Faraz for your login PIN"). |
| PUT | `/api/drivers/:id` | PIN | `{ name?, username?, phone?, vehicle?, notes?, homeSuburb?, pin? }` → `{ driver }`. `username`: absent = keep; empty string = clear it (driver falls back to name + PIN login); otherwise validated and checked for duplicates (`409`). `homeSuburb`: absent = keep; empty string = clear it; otherwise stored trimmed (max 80 chars). `pin`: absent = keep the current PIN; non-empty string = set/change it; empty string = clear it. |
| DELETE | `/api/drivers/:id` | PIN | `400` if the driver still has jobs; else `{ ok: true }` |
| GET | `/api/jobs?week=&status=&driverId=` | — | `{ jobs: Job[] }` sorted by date, then created order. `week` = weekStart. `status` = `posted` \| `accepted`. `posted` = the open board (all unassigned jobs). |
| POST | `/api/jobs` | PIN | `{ driverId?, date, time?, pickup?, dropoff?, suburb, details?, pay, status?, source?, clientKey? }` → `201 { job }`. `driverId` is optional — absent/null = unassigned open-board job. `suburb` + `pay` required, `pay >= 0`. `time` is `"HH:MM"` when set. An `accepted` job MUST have a driver (`400` otherwise). Default `status` is `"posted"` (Admin post). Estimate manual-add sends `status: "accepted", source: "manual"` (a manual entry is already-done work). `weekStart` is derived from `date`. `clientKey` is the idempotency key (a UUID the frontend generates per form submission): a second POST with the same key returns the existing job with `200` instead of inserting again, so a network retry can never double-post a job. |
| PUT | `/api/jobs/:id` | PIN | Edit any field except `id` → `{ job }`. `driverId: null` unassigns the job (only while it is still `posted` — an `accepted` job needs a driver). |
| DELETE | `/api/jobs/:id` | PIN | `{ ok: true }` (UI asks "delete?" first) |
| POST | `/api/jobs/:id/accept` | — | `{ driverId }` (required, must be an existing driver) → `posted` becomes `accepted` under that driver's name (sets `driver_id`, `acceptedAt`). `400` if `driverId` is missing/unknown, `409` if already accepted. → `{ job }`. Accepting ALSO posts one automatic message into that driver's chat thread (sender `driver`, unread): "I accept this job" + pickup → drop-off, suburb, date, time, pay — so Admin sees it right in the chat box (unread badge + "tun" ding via the normal poll; the driver sees it in Contact Us too). Exactly one message per acceptance: the accept update is conditional on the job still being `posted`, so a double-tap / retry / second driver can never insert a second one. The "Job accepted" push to Faraz's phone already covers the push for this event — no second push is fired for the message. |
| POST | `/api/jobs/:id/payment` | PIN | `{ paymentStatus: "owed" \| "paid" }` → `{ job }` |
| POST | `/api/jobs/:id/fulfill` | PIN | `{ fulfilled: true \| false }` → `{ job }`. Marks an ACCEPTED job fulfilled / not fulfilled (admin only). `400` if the job is still `posted` (only accepted jobs can be marked). Fulfillment is a done/not-done marker only — it never changes pay, owed/paid, or estimate totals. The driver's My Jobs view shows a "Fulfilled" badge or a short "JNF" badge (JNF = Job not fulfilled) on every accepted job. |
| POST | `/api/jobs/:id/fulfill-driver` | — | `{ driverId }` → `{ job }`. The driver taps "Mark as Done" in My Jobs after the drop — marks THEIR OWN accepted job fulfilled (one-way: only Faraz can un-mark it from Admin Jobs). `400` if the job is still `posted` or `driverId` is missing; `403` if the job belongs to another driver; `404` if the job does not exist. No admin PIN — the driver proves it is their job by sending their own driverId. |
| POST | `/api/drivers/:id/settle` | PIN | Marks all that driver's `accepted` + `owed` jobs `paid` (sets `settledAt`). → `{ driverId, settledCount, settledTotal }` |
| GET | `/api/weeks` | — | `{ weeks: Week[] }` chronological. Weeks come from jobs in the DB. |
| GET | `/api/estimate?week=` | — | `{ weekStart, weekEnd, label, grandTotal, jobCount, dailyTotals: [{ date, jobs, total }], drivers: [{ driverId, name, suburb, jobs: Job[], total, owed, paid }] }`. Only `accepted` jobs. Drivers sorted by `total` desc. `suburb` = the driver's most recent job suburb (may be empty). `week` optional — defaults to the latest week. The Estimate view is embedded in the Admin panel (Estimate tab) — there is NO standalone `/estimate` route. |
| POST | `/api/messages` | — | Send a chat message in a driver's thread: `{ driverId, body }` → `201 { message: ChatMessage }`. The sender is decided by the request: a valid `X-Admin-PIN` sends as `senderRole: "admin"` (Faraz replying), anything else sends as `"driver"`. `driverId` must exist, `body` non-empty (max 2000 chars). |
| GET | `/api/messages?driverId=` | — | One driver's thread, oldest first → `{ messages: ChatMessage[] }`. Open for the driver (they only ever request their own thread). |
| GET | `/api/messages` | PIN | Admin-only: ALL drivers with their chat stats → `{ threads: DriverThread[], unreadCount }`. Drivers with unread messages carry the notification (`unreadCount` > 0); drivers with no messages yet show `lastBody: null`, `messageCount: 0`. |
| POST | `/api/messages/:driverId/read` | — | Mark a thread read. With a valid admin PIN it marks the DRIVER's messages read (Faraz opened the thread — this flips their status to "View" in the driver's chat); without one it marks the ADMIN's replies read (the driver opened Contact Us). → `{ ok: true }` |
| GET | `/api/suburbs?q=` | — | `{ suggestions: [{ display: string, suburb: string }] }`. OpenStreetMap Nominatim proxy, biased to Australia/Sydney (the Google Maps key is browser-restricted and must NOT be used here). Empty `q` → `{ suggestions: [] }`. |
| GET | `/api/push/vapid-key` | — | `{ publicKey }` — the VAPID public key the browser subscribes with. `503` until the VAPID keys are set as Worker secrets. |
| POST | `/api/push/subscribe` | driver: open, admin: PIN | Store a push subscription: `{ endpoint, keys: { p256dh, auth }, role: "driver" \| "admin", driverId? }` → `{ ok: true }`. Driver role needs an existing `driverId`; admin role needs the admin PIN. Upserts by endpoint (re-subscribing the same device updates it, never duplicates). |
| DELETE | `/api/push/subscribe` | — | Remove a subscription: `{ endpoint }` → `{ ok: true }`. Open — the endpoint URL itself is the credential. |
| GET | `/api/push/status` | PIN | `{ drivers, admins, total, vapidConfigured }` — how many devices are subscribed. |
| POST | `/api/presence` | driver: open, admin: PIN | Heartbeat — the app is open: `{ role: "driver" \| "admin", driverId? }` → `{ ok: true }`. Driver role needs an existing `driverId`; admin role needs the admin PIN. Records `last_seen` (ms) in D1 (`presence`). |
| GET | `/api/presence` | — | Who is online right now: `{ admin: bool, drivers: { [driverId]: true } }`. Online = heartbeat within the last 60s. Only booleans are returned, never timestamps. |

## Presence — real Online / Offline (Dec 2026)
- **Rule (Faraz):** only a person who is ACTUALLY connected may show "Online". The app heartbeats every 15s while open (piggybacked on the existing polls); the Worker records `last_seen` in D1 (`presence` table). Online = seen within 60s; anyone else is Offline (grey dot + "Offline"). Presence is never faked — a driver who closed the app flips to Offline within a minute.
- **Where it shows:** chat headers (admin sees each driver's real status; the driver sees Faraz's real status), the Admin Messages list, the Drivers list, and the driver detail panel. Admin heartbeats need the PIN; driver heartbeats need their driver id.

## Push notifications (Dec 2026)
- **What the driver/admin gets:** a real phone notification (service worker + Web Push, VAPID, AES-128-GCM encrypted) when a job is posted or a chat message arrives (driver → Faraz's admin devices; Faraz → that driver's devices), even with the portal closed or the phone locked. A dead endpoint (404/410 from the push service) is deleted automatically. **Every posted job notifies drivers (7 Dec 2026):** an open-board job ("New job posted: `<suburb>` — `$<pay>` · `<pickup> → <dropoff>`") goes to ALL subscribed driver devices; a job assigned to one driver via a chip in Post a Job goes ONLY to that driver's devices, same message; assigning an open-board job to a driver via Edit notifies only that driver too. Manual Estimate entries are already-done work and never push. Push is best-effort — a push failure never fails the post itself.
- **In-app banners (always work):** the portal polls every 15s, so a new job or message also pops a banner at the top of the screen while the app is open — driver side (new job / new Faraz reply) and admin side (a driver message pops up on ANY admin tab, with the driver's name + message preview and an "Open chat" button), plus the existing badge and "tun" ding. Banners are the fallback where real push cannot run.
- **Setup:** VAPID keys are Worker secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) — never in code or git. Subscriptions live in D1 (`push_subscriptions`). The portal asks once per device ("Get notifications on your phone?") after login, with an on/off toggle in the profile side menu.
- **iPhone reality:** iOS Safari only delivers web push to a PWA installed via Add to Home Screen, iOS 16.4+. The portal says this in the UI — on an iPhone the driver must add the site to the Home Screen first, open it from there, and then turn notifications on. Android/Chrome works straight from the browser. Without the install step, iPhone users still get the in-app banners.

## Errors
`{ error: string }` with HTTP `400` (bad input), `401` (missing/wrong admin PIN),
`404` (unknown id), `409` (already accepted), `503` (admin PIN not configured).

## Flow (the whole point of the shared DB)
1. Admin posts a job (`POST /api/jobs`, status `posted`, no driver) → it
   appears on the **open board** in the Driver Portal for every driver.
2. A driver logs in on the Drivers tab (name + the personal PIN Faraz gave
   them — `POST /api/drivers/login`) and taps **Accept**
   (`POST /api/jobs/:id/accept` with their `driverId`) → the job leaves the
   board and is saved under that driver's name (`status: "accepted"`,
   `driver_id` set).
3. The job now appears in the Admin panel under that driver's name with its
   pay, date and time — in the Estimate tab (the Estimate view is embedded
   in Admin; there is no standalone `/estimate` portal) and in the Jobs tab
   as "Accepted by <name>" (open jobs show "Not accepted yet"). The
   Estimate view reads only `accepted` jobs.
4. Faraz can also add jobs directly in Estimate (`POST /api/jobs` with
   `status: "accepted", source: "manual"` and a driver); those never pass
   through the Driver Portal. Seed jobs load the same way (`source: "seed"`).
5. Chat: a driver opens Contact Us in the Drivers tab and sends a message
   (`POST /api/messages`, sender `driver`); it appears in the Admin
   panel's Messages section — ALL drivers listed, with a notification badge
   on any driver with unread messages. Faraz taps the driver, the thread
   opens (which marks the driver's messages read — their status flips from
   "Sent" to "View" in the driver's chat), and replies (`POST
   /api/messages` with the admin PIN, sender `admin`). Both sides see the
   full conversation; a driver only ever sees their own thread. While the
   admin panel is open, a new driver message also plays a short two-tone
   "tun" ding (Web Audio, no audio file) — only when the unread count
   rises, never on every poll; a Sound On/Off toggle sits in the admin
   header (remembered on the device). Sound needs a first tap on the page
   first (browser rule).
6. Silent auto-refresh (both views): jobs, weeks, estimate and threads poll
   every 10–15s in the background. The refresh is SILENT — no loading
   spinner or "Loading…" flash on a poll, no flicker, no scroll jump: the
   frontend only updates state when the fetched data actually changed
   (compare before setting state), and a failed poll just tries again next
   cycle. New messages still stand out — the notification badge and the
   "tun" sound keep working. After the admin posts a job, the Admin Jobs
   view switches to that job's week so the new job is visible at once.
   A failed `createJob` POST (network error only, never a 4xx) retries
   ONCE after ~2s, with the `clientKey` idempotency key so the retry can
   never double-post.
7. Fulfillment: every ACCEPTED job has a fulfillment status, default "Not
   fulfilled". In the Admin Jobs tab each accepted job shows two options
   next to the driver who accepted it — "JNF" (short for "Job not fulfilled",
   the full wording would overflow the cell on a phone) and "Job fulfilled"
   — and the admin taps one to set it (the current one is highlighted; the
   screen's legend spells out "JNF = Job not fulfilled"). The driver sees
   it too: in My Jobs every accepted job carries a "JNF" badge until the
   admin marks it, then it switches to "Fulfilled" — the silent refresh
   carries the change to the driver's screen without reloading. Fulfillment
   never changes pay, owed/paid, or estimate totals. The same Jobs tab has
   a PAY switch per accepted job (Paid / Unpaid, auto-save on tap) — the
   driver sees the same state in My Jobs.

## Frontend notes
- `VITE_API_URL` is the only backend setting. No Google Maps anywhere.
- Suburb field uses `GET /api/suburbs?q=` suggestions; typing free text is
  still allowed (a suburb need not come from the suggestion list). Pickup
  and Drop-off use the same suggestions and fill with the full address
  line when tapped.
- Login screen (design screen 00) is the landing page: EK415 branding, an
  Admin/Driver switch, User ID + PIN on both sides. Admin User ID is
  "fraz admin"; a driver signs in with the User ID Faraz allotted (or
  their name until one is set). Show/Hide reveals the PIN actually typed.
  No note text under Sign In.
- The Admin panel opens on a Dashboard (Home) tab: Today / This Week /
  This Month / Still Owed, quick Post a Job / Add Driver buttons, recent
  jobs, and week cards that jump to Jobs. The mobile bottom bar is Home ·
  Drivers · Post (a round gold + button, raised in the centre) · Jobs ·
  Chat.
- Stable shell: the page itself never scrolls — the app is exactly one
  viewport tall (`100svh`) and only `<main>` scrolls internally, so front
  panels never move, shake or shift when the content inside them scrolls.
- Money is displayed as `$65`, `$3,305` — never with cents for whole dollars.
- The `$0` job (Tahir, Kingsgrove) is real and must render as `$0`, not hidden.
- The Admin post form has no driver field — just date, time, pickup,
  drop-off, suburb, pay and "Additional note". The Admin panel is tabbed
  (Home · Post Job · Drivers · Jobs · Estimate · Messages) and the Estimate view
  is embedded there; there is no standalone `/estimate` route (an old link
  redirects to `/admin`).
- Every job list shows who accepted it ("Accepted by <name>") or
  "Not accepted yet" on open jobs, and the pickup time where set.
- The Drivers tab starts with a small login (name + personal PIN — Faraz
  sets each PIN in the Admin Drivers tab and gives it to the driver
  personally). Accept uses the logged-in driver. The driver menu bar has
  Open Jobs / My Jobs / Contact Us (chat with Faraz). Black & gold
  throughout; Admin and Drivers look distinct but in the same family.
  Mobile-first at 375px: tab row scrolls, tables scroll inside their card,
  Accept buttons are 48px tall.
- The home page (`/`) is a clean landing: just two big options, Admin and
  Driver. Driver goes to the driver login; Admin goes to the admin panel
  (ADMIN_PIN gate). TWO portals only — `/admin` and `/driver`. Estimate
  lives only as a tab inside the admin panel; an old `/estimate` link
  redirects to `/admin`.
- In the Admin Drivers tab, every driver row has a PIN box in front of it:
  the current login PIN is shown next to the driver, with an input and a
  Set PIN button to set or change it (Clear removes it). That box is the
  only place driver PINs are managed — Faraz sends each driver their name +
  PIN himself, personally; the system sends no SMS or email.
- The Admin panel has a Messages tab: ALL drivers listed, a notification
  badge on any driver with unread messages, tap a driver to open the
  two-way chat and reply. The driver's own messages show "Sent" until
  Faraz opens the thread, then "View" (read receipt, from the messages
  table's read flag).
- Role separation (strict): there is NO Admin/Drivers switcher on a portal
  page. A logged-in driver sees no Admin option anywhere — not even on the
  landing page (a logged-in driver opening `/` is sent straight to
  `/driver`). Each portal has a PROFILE icon in the top corner instead: it
  opens a slide-in side menu with that role's own options only. Driver
  menu: their name, My Jobs, Contact Us, Log out (clears the driver login
  and returns to the driver login screen). Admin menu: Lock / Log out
  (clears the admin PIN from sessionStorage and returns to the PIN gate).
  The driver menu never contains anything admin-related.
- Driver Contact Us opens FULL SCREEN, above the bottom menu bar, with its
  own header and a Back button; the page behind is scroll-locked while it
  is open. The chat input stays pinned at the bottom of the screen.
- Mobile forms are equal and even: every field the same width (full width,
  single column) and the same 48px height, consistent spacing, labels
  aligned the same way — Post Job form, add-driver form, driver login,
  admin PIN gate, chat input, PIN boxes. Checked at 375px.
- The mobile bottom menu bar is completely STUCK: fixed to the bottom with
  a compositor layer, it never moves, shifts, bounces or scrolls away, and
  its items are evenly spaced, centred, same size, labels on one line; the
  unread badge is absolutely positioned so it never reflows the bar.
  Content has bottom padding (including the safe area) so the bar never
  covers buttons or text.
- Premium glass, luxury-smooth design (mobile first, both views): frosted
  translucent glass surfaces with soft blur, subtle light borders, gentle
  shadows, gold accents on the dark black-and-gold theme — cards, panels,
  forms, bottom bar, side menu, chat, buttons, badges. Text stays crisp
  and high-contrast on the glass. Tabs and views change with a gentle
  fade/slide; new data arriving never jumps or flickers. The viewport meta
  carries `interactive-widget=resizes-content` so the keyboard on Android
  keeps fixed bars glued to the bottom.
