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
   jobCount `46`, 16 drivers, Ghuman first at `$485`. (Week One is the
   seed week and never changes; verify the totals the API itself reports
   and cross-check endpoints — do NOT hardcode the all-time totals, Faraz
   posts test jobs. Live DB: 46 jobs total (16 drivers, 46 seed jobs —
   Faraz's $65 Week Two test job is gone from live D1, most likely
   deleted by him after testing; nothing was wiped by the deploys).)
3. Open the Pages site → `/` shows the login screen (EK415 branding,
   Admin/Driver switch, User ID + PIN on both sides — Admin User ID is
   "fraz admin"). The live JS bundle filename must be NEW (different from
   the previous deploy) and contain the new markers — otherwise the Pages
   deployment did not pick up the push (see "Pages auto-deploy does NOT fire" below).
   `/driver` must show the SAME new-design login (portal hero: gold EK
   monogram, EK415, "Driver Jobs · Airport Runs", User ID + PIN) — never
   the old "Drivers Job Portal" page. A remembered login lands on the new
   driver board, never on an old page.
3b. Jobs tab (admin): an All Jobs / Drivers Jobs switch. Drivers Jobs lists
   every driver; tapping one opens their detail with a Daily / Weekly /
   Monthly pay summary (jobs count + $ each) and Weekly, Monthly and Daily
   Jobs sections with individual job rows. Post Job: typing a suburb shows
   the suggestion dropdown (type "Parramatta" — the list must visibly
   appear and tapping a suggestion fills the field).
4. `/admin`: the login screen appears (Admin side, User ID "fraz admin" +
   PIN); wrong PIN is rejected; the panel has six tabs (Home · Post Job ·
   Drivers · Jobs · Estimate · Messages) and the Estimate tab embeds the
   full pay summary. With the PIN, posting a test job (date + time, pickup,
   drop-off, suburb, pay, note — no driver) works, the Jobs view switches
   to the new job's week at once, and the job appears on
   the open board in `/driver` as "Not accepted yet".
5. `/driver`: login with the User ID Faraz set for that driver (Admin →
   Drivers tab) + the personal PIN, then Accept the test job → it leaves
   the board and appears in Admin → Estimate under that driver, and in
   Admin → Jobs as "Accepted by <name>" with its pay and time. The driver's
   My Jobs shows the job with a "JNF" badge (JNF = Job not fulfilled).
   Then delete the test job from Admin.
6. Fulfillment: in Admin → Jobs, the accepted test job shows the two
   options "JNF" / "Job fulfilled" next to the driver — tap "Job fulfilled"
   → the driver's My Jobs badge flips to "Fulfilled" within ~15s without
   reloading; tap "JNF" → it flips back. Totals do not change. The same
   Jobs tab has a PAY switch per accepted job (Paid / Unpaid) — tap Paid →
   the driver's My Jobs shows "Paid".
7. Silent refresh: leave both views open — jobs, weeks, estimate and
   messages update within ~15s with no loading flash, flicker or scroll
   jump. A new driver message still shows a badge and plays the "tun".
8. Profile menu + role separation: on `/driver` (logged in) there is NO
   Admin option anywhere — only the profile icon (top corner). Tap it →
   the side menu opens (name, My Jobs, Contact Us, Log out). Log out
   goes straight back to the FIRST login screen (landing, Admin/Driver
   switch). On `/admin` the same icon opens a menu with Sound On/Off
   (the new-message ding toggle) + Lock / Log out → also straight back
   to the first login screen. The admin header itself carries NO lock
   and NO sound control — both live only in the profile menu.
8b. Drivers search (7 Dec 2026): the search box is EMPTY, placeholder
   exactly "Search for driver" — no driver name inside it. Typing
   filters the drivers list as before.
8c. Recent Jobs (7 Dec 2026): tapping a Recent job on Home opens a full
   job-detail window (driver, date/time, pickup → drop-off, suburb,
   note, pay, Fulfilled/JNF + Paid/Unpaid). View only; changes happen
   in Jobs.
9. Chat: in `/driver` (logged in) tap Contact Us → the chat opens FULL
   SCREEN above the bottom menu bar, with a Back button. Send a test
   message → in `/admin` → Messages the driver shows a notification badge;
   tap the driver, the thread opens (the driver's message flips to "View"
   in their chat) and reply from the panel → the reply appears in the
   driver's Contact Us tab. Delete the test messages from D1 afterwards (no delete
   endpoint in v1). A new driver message while the admin panel is open
   plays a short "tun" ding (after a first tap on the page); the Sound
   On/Off toggle is in the admin header.
10. Mobile 375px: form fields all the same width (single column) and
    height, no overflow; the bottom menu bar is FIXED (7 Dec 2026 —
    Faraz's latest instruction, replacing the earlier auto-hide: the
    bar is stuck in one place at the bottom, always visible, never
    moving; NO Menu handle; all content sits above it via bottom
    padding on <main> equal to the bar's height, and the full-screen
    overlays end above the bar too); premium dark look throughout
    (flat cards, gold hairlines, readable text). NO glow anywhere.
10b. Driver detail (7 Dec 2026): tapping a driver in the Drivers tab or
    Jobs → Drivers Jobs opens a NEW full-screen detail window (in-app
    overlay): login strip on top (User ID + PIN, ✎ Edit / Reset PIN,
    auto-save, typed by Faraz), then TODAY / WEEK / MONTH tabs — each
    shows that period's jobs, job count, money total, and Paid vs Still
    owed split in ONE neat fitted summary card; every job row shows all
    four facts — which job (pickup → drop-off), which day (date/day +
    time, e.g. Mon 30 Nov · 06:30 AM), which suburb, how much amount ($)
    — plus its week label and Paid/Unpaid and Fulfilled/JNF pills. The
    Week tab groups jobs BY WEEK (Week One / Week Two / … with date
    ranges, newest first, each group headed with label + range + count
    + total + Paid vs Still owed). The detail is a FULL PAGE that fits:
    no overflow, no cut-off, no stretched layout (children get
    min-width: 0, no horizontal scroll). All numbers from that driver's
    real D1 jobs.
10d. Add Driver AND Post a Job behind buttons (7 Dec 2026 — Faraz's
    correction, REPLACES the earlier "Add Driver form at the top"
    instruction): the Drivers tab shows only ONE gold "+ Add Driver"
    button and the Post tab only ONE gold "+ Post a Job" button; tapping
    either opens the whole form FULL-SCREEN (same fields as before;
    Add Driver: Full Name, Phone, Vehicle, Home Suburb + chips, Notes,
    User ID + PIN typed by Faraz). On submit success the form closes and
    goes back to the list/jobs view; on failure it stays open with the
    typed values kept (DriverForm only resets after a real save;
    postJobs returns true/false). No big form is ever shown inline in
    either section. The Dashboard "+ Post a Job" button opens the
    full-screen form directly.
10e. JNF, not GNF (7 Dec 2026 — Faraz's correction): everywhere the app
    said "GNF" for a job not fulfilled it now says "JNF" — "Job Not
    Fulfilled". No "GNF" string remains in the built bundle (check the
    live bundle: grep for GNF must return nothing).
10f. Professional tables (7 Dec 2026): Estimate / Estimated Summary,
    Drivers list, driver detail job lists and the Jobs table all use the
    same clean standard — clear header row, even spacing, thin divider
    lines, amounts right-aligned, bold totals row/footer. Estimate day
    tables have a <tfoot> day-total row and a grand totals footer card
    (week total · jobs · Paid / Still owed). Drivers list rows show each
    driver's jobs + amount right-aligned, with a bold totals footer
    (footer always matches the search-filtered rows). Jobs cards are
    compact: date + time together in one line ("Mon 30 Nov · 06:30 AM"),
    Fulfil + Pay switches side by side on one wrapping row, tight even
    row height. Same data everywhere — only look and alignment changed.
10g. Print → PDF invoice (7 Dec 2026): a "Print" button next to the
    drivers' jobs in the driver detail panel AND in each Estimate driver
    card, with a Day / Week / Month period selector beside it (default
    = the period on screen). Tapping Print opens a professional
    print-friendly invoice and triggers the browser print dialog (Save
    as PDF): EK415 gold monogram + "EK415 Driver Jobs" header, driver
    name, User ID, period + date range, job table (day, pickup →
    drop-off, suburb, amount, Paid/Unpaid, Fulfilled/JNF), totals at the
    bottom (total jobs, total amount, Paid $X, Still owed $Y). Print CSS
    shows a clean white invoice on paper with all app chrome hidden;
    the invoice uses REAL data for that driver/period only.
10h. Chat fixed shell (7 Dec 2026): the full-screen chat (Admin Messages
    thread AND Driver Contact Us) is a FIXED 100svh shell — header at
    the top, message input at the bottom, both always visible and never
    moving. ONLY the messages list in the middle scrolls (flex: 1,
    min-height: 0, overflow-y: auto; the shell itself never scrolls),
    and it scrolls to the newest message when the thread loads or a new
    message arrives.
10i. Final professional polish (7 Dec 2026): whole portal reviewed with
    a professional eye — consistent spacing/padding, aligned columns
    and buttons, same font sizes/weights for the same kind of text, no
    cramped or stretched rows, no overlapping or cut-off text, no
    inconsistent gaps. Black-and-gold premium look, NO glow anywhere.
10j. Find Jobs = new jobs only; Earnings = all accepted jobs (7 Dec
    2026, Faraz's rule): the driver Find Jobs tab lists ONLY posted
    (unaccepted) jobs — today's open jobs in the timeline plus the other
    open jobs below. An accepted job leaves Find Jobs at once (the board
    API only returns status=posted; accept() also drops it from the
    board state immediately) and shows in the driver's Earnings instead.
    Earnings defaults to "All jobs": EVERY accepted job, all weeks,
    grouped by week (newest first) with week totals, total earnings at
    the top (Paid vs Still owed); a "This week" switch narrows it to
    the selected week. The driver greeting counts today's NEW jobs on
    Find Jobs and the driver's own accepted jobs today elsewhere.
10k. Range tab fix (7 Dec 2026): Faraz reported Range "not working" on
    his phone. The real broken step was the PRE-FILL: opening Range
    pre-filled "this week so far" (Mon 7 Dec – today), but all 46 real
    jobs are 30 Nov–6 Dec, so Range opened on 0 jobs / $0 for every
    driver. The tab, pickers and filter logic were all fine. Fix:
    opening Range now pre-fills the driver's most recent week WITH
    jobs (Week One, 30 Nov–6 Dec), so the list shows at once. The Range
    UI was also rebuilt professionally: From/To pickers + a "Show jobs"
    button on one neat row (stacked full-width, equal widths, at
    ≤400px), Today / This Week / This Month preset chips in a second
    row, filtered totals in the same summary card as the other tabs,
    same job-row table style. The pickers hold draft dates until "Show
    jobs" is tapped (presets apply at once). The invoice period picker
    next to Print has Day / Week / Month ONLY — no Range (Faraz's
    correction); on the Range tab, Print prints the invoice for the
    chosen range instead.
10l. Update #6 (7 Dec 2026 — one deploy): (a) Find Jobs = new jobs only,
    Earnings = all accepted jobs (10j above) — unchanged. (b) Range tab
    pre-fill + professional UI (10k above) — unchanged. (c) Post a Job in
    a classy frosted-glass frame (`.glass-frame`, Fragrances In style, no
    glow) and stuck — the overlay never moves, only the form scrolls
    inside it; Date + Time are one row of two equal halves, Pay full
    width, every field equal. Post a Job itself was NOT changed. (d) ADD
    JOB is its OWN form (`AddJobForm.jsx`), separate from Post a Job: the
    Drivers section's main button is now "Add Job" (it REPLACED
    "+ Add Driver" there; "+ Add Driver" moved to a small button by the
    "Drivers (N)" heading; the dashboard "+ Add Driver" still just opens
    the Drivers tab). The Add Job form shows the FULL driver list at the
    top — every driver as a two-line chip (name + home suburb), tap to
    pick one (required) — then pickup, drop-off, suburb, date + time,
    pay, note; submit posts the job straight to that driver (status
    "accepted") via the same `postJobs` path, so it shows in Jobs and
    Estimate at once. No "Add Admin" button exists anywhere. (e) Login
    background video: bundled royalty-free stock clip
    `frontend/public/login-cars.mp4` (Mixkit 35540, white sports car on
    a highway at sunset, 8s, 854×480, 262 KB) + poster
    `login-cars-poster.jpg`, muted/autoplay/loop/playsinline, dark tint
    overlay; the headless-Chromium check cannot decode H.264, so the
    poster shows there — real phones play the video. (f) Header logo —
    REVERTED 7 Dec 2026 (same day, Faraz's correction): the generated
    `frontend/public/ek415-logo.png` looked bad to Faraz and is NOT used
    in any header any more. Admin AND Driver headers are back to the
    ORIGINAL "Driver Jobs" title exactly as before update #6 (verified
    against commit 5921516); the gold EK monogram stays on the login hero
    (LoginPanel, unchanged). The PNG file still sits unused in
    `frontend/public/` — snapshot pushes cannot delete files, remove it
    from the GitHub web UI if wanted. Headers stay sticky
    (`position: sticky` on `.screen-head`). (g) All-forms standard: every form
    (Post/Add Job, Add/Edit Driver, Edit Job, login, PIN strip, chat
    input, Range filter) uses the same glass styling, equal full-width
    fields, 48px field/button heights, same label style; Add Driver
    overlay and Edit modals are stuck shells (form scrolls inside);
    chat send button is 48px to match its input; Range pickers/buttons
    are 48px. (h) Full-site stability: `overflow-x: hidden` on html,
    `touch-action: pan-y` on main, max-width guards, tables scroll
    inside their own cards; verified at 375px (landing + admin gate:
    docScrollWidth 360, zero sideways overflow). (i) Login: User ID
    placeholder is exactly "User ID" on both Admin and Driver sides;
    the landing is a fixed full-screen shell (panel never drifts,
    keyboard-safe via `interactive-widget=resizes-content`). (j) Call
    button in the chat header: Admin side already live — gold ☎, `tel:`
    to the driver's saved phone (hidden when a driver has no phone).
    Driver side: same button, dials `ADMIN_CONTACT_PHONE` in
    `Driver.jsx` — currently EMPTY, so the button is hidden there by
    design (the build even strips it); set the number and it appears.
    Never invent the number.
10m. Button placement correction (7 Dec 2026, same day as #6, one more
    deploy with the logo revert above): Post Job tab now has "+ Post a
    Job" AND "Add Job" side by side (equal gold buttons, `dash-actions`
    row); "Add Job" opens the separate Add Job form. Drivers section is
    back to "+ Add Driver" ONLY as the main gold button (opens the Add
    Driver form, as before update #6) — no "Add Job" button in the
    Drivers section, no "Add Admin" button anywhere. Post a Job itself
    was not changed.
10n. Live homepage fix (7 Dec 2026, evening — commit `6de8472`,
    deployment `b4418c72-79ad-4377-b0e8-ee9edd4f9a2d`): (a) Admin
    homepage now has "+ Add a Job" beside "+ Post a Job" (same outline
    button style, same position) — it opens the separate manual Add Job
    form; "+ Add Driver" is no longer on the homepage, it stays in the
    Drivers section only. (b) Add Job driver picker is a DROPDOWN menu
    inside the field ("— Pick a driver —", name + home suburb) — no
    button shapes / chips anywhere in Add Job. (c) Date and Time are on
    SEPARATE full-width rows in Post a Job and Add Job — Date on its own
    row above, Time on its own row below, each aligned with Pickup /
    Drop-off / Suburb (Faraz, iPhone 12 Pro Max, 7 Dec 2026 — he said
    icons-only OR separate rows; separate rows was chosen so the
    date/time inputs still work — icons-only would have removed the
    fields). The Edit Job form stacks the same way via CSS
    (`.datetime-row { flex-direction: column }`). No glow. Verified
    live: new bundle `index-B0MnSalW.js` (old `index-Dce9PDHR.js`)
    contains "+ Add a Job" and "Pick a driver", zero
    `driver-pick-chip`; live CSS has `.datetime-row` column; Week One
    still 46 jobs / $3,305 via the API after deploy.
10o. Bottom-bar round + Post opens the form directly (7 Dec 2026,
    evening — commit `83abc2c`, deployment
    `933685a6-853e-46e4-98fe-689c24b4ced6`): the round gold + Post
    button in the middle of the bottom bar used to only switch to the
    Post tab — Faraz then had to tap "+ Post a Job" again. Now its
    onClick does `goTab('post'); openPostForm()`, so the full-screen
    Post a Job form opens at once (same luxury glass overlay as the
    homepage button, same fields: Pickup, Drop-off, Suburb, Date,
    Time, Pay — Date/Time on separate rows per 10n). Verified: the
    committed file at `83abc2c` contains the new onClick; deployment
    all stages success; new live bundle `index-Bsx4ib14.js` (old
    `index-B0MnSalW.js`) still contains "+ Add a Job", "Pick a
    driver", `post-round-btn`; Week One still 46 jobs / $3,305 via
    the API after deploy. The tap itself needs Faraz's phone check
    (admin PIN session) — no live-browser tap was possible from here.
10p. Date/Time fields never overflow the screen (7 Dec 2026, evening —
    Faraz, iPhone 12 Pro Max: "fields set nahi hain, Date aur Time
    screen se bahar ja rahi hain", then "Time field har taraf aise hi
    hai" and "sabhi forms mein aisa hi hai", incl. the Range From
    Nov 30 / To Dec 6 fields going out on the right). Root cause:
    native date/time pickers have a large intrinsic width on iOS
    Safari, and a grid item / fieldset / flex child without
    `min-width: 0` refuses to shrink below it, pushing its row wider
    than the phone (the page hides sideways scroll, so the field just
    stuck out / got cut off). Fix is CSS-only (`index.css`, no JSX
    behaviour change): `.form-grid > *`, `.job-form fieldset`,
    `.job-form`, `.glass-frame` and `label > input/select/textarea`
    all get `min-width: 0`; `input[type=date], input[type=time]` get
    `min-width: 0; max-width: 100%`. Covers every form at once —
    Post a Job (JobForm), Add Job (AddJobForm), Edit Job
    (Admin.jsx `.datetime-row`, stale "side by side" comment
    corrected), and the driver-detail Range filter, whose From/To
    now stack full-width at ≤520px (was ≤400px, so the 428px iPhone
    12 Pro Max missed it). Date and Time stay on separate full-width
    rows in every form, same left gutter and padding as Pickup /
    Drop-off / Suburb / Pay, no glow. Verified BEFORE pushing with
    headless Chromium at 375 / 390 / 428px using the real built CSS
    and the exact markup of all four forms: zero elements stick out,
    zero document horizontal overflow, and every date/time input's
    left edge equals its form's Pickup left edge (Range From/To both
    full-width, right edge inside the screen). Final check still
    needs Faraz's iPhone (WebKit renders the native pickers; the
    headless check is Blink).
10q. Print option in All Jobs (7 Dec 2026, evening — Faraz: "when I
    open All Jobs there should be a Print option" with daily totals,
    per-week total and each driver's total, each driver in a separate
    column/section, printable). Commit `c6d491f`, deployment
    `6970b4d6-023b-435f-9ef6-2f856eabca71` (all stages success). A gold
    "🖨 Print all jobs" button now
    sits under the week summary in the All Jobs view (disabled when
    the week has no jobs). Tapping it opens a print-only weekly
    report (new `frontend/src/components/AllJobsPrint.jsx`, same
    portal + window.print() pattern as the driver invoice, so the app
    chrome is hidden on paper): EK415 gold monogram + "EK415 Driver
    Jobs" on top, week label + range + job count + week total, then
    (1) a Daily totals table (Day | Jobs | Total, footer = week
    total), (2) a Driver totals table (Driver | Jobs | Total | Paid |
    Still owed), (3) one separate section per driver with that
    driver's own jobs table (Day, Job, Suburb, Amount, Paid,
    Fulfilled/JNF) and section total, plus a "Not accepted yet"
    section only when the week has open jobs. All numbers come from
    the jobs already loaded for the selected week — nothing
    hardcoded: verified against the live API for Week One (46 jobs /
    $3,305, 16 drivers) that the day totals add to $3,305 and the
    driver sections (+ unaccepted, 0 that week) add to the same
    $3,305; top drivers Ghuman 7 jobs / $485, Shahzaib 7 / $475,
    Tahir 5 / $400. Print CSS in `index.css` (`print-alljobs`,
    compact tables, gold header rule, page-break-safe rows). The
    Date/Time fix (10p), homepage "+ Add a Job" and the round +
    Post wiring are untouched — verified in the new live bundle
    (`index-BqKUF3Jp.js`, CSS `index-DAbzosNN.css` — the CSS hash
    matches the local build exactly): "Print all jobs", "+ Add a
    Job", "Pick a driver", `post-round-btn` all present, zero "GNF".
    Week One still 46 jobs / $3,305 via the API after deploy. The
    tap itself needs Faraz's phone check (admin PIN session) — the
    button opens the browser print dialog / Save as PDF.
10r. iOS Safari centres Date/Time values (7 Dec 2026, evening — Faraz:
    "same issue, Date/Time wala nahi set ho raha"). The overflow fix
    (10p) IS live — live CSS `index-C-fARpNM.css` has the min-width:0
    rules, single CSS bundle, Cache-Control max-age=0 so no stale
    cache, all four usages covered — and headless Chromium measured
    zero overflow. The remaining defect is WebKit-only, not width:
    Safari's UA stylesheet sets
    `::-webkit-date-and-time-value { text-align: center; width: 100% }`
    and text-align on the input cannot override it, so "Dec 7, 2026"
    sat in the middle of its box while Pay / Suburb etc are
    left-aligned (exactly Faraz's Add Job screenshot); WebKit also
    adds its own padding on `::-webkit-datetime-edit` /
    `fields-wrapper`, so the boxes render a different height from the
    48px text fields. Live CSS had zero rules for either pseudo-element.
    Fix is CSS-only (`index.css`, right after the
    calendar-picker-indicator rule): the date-and-time-value is forced
    left-aligned with min-height 1.5em, and the datetime-edit /
    fields-wrapper padding is stripped to 0. Time still starts empty
    by design (`time: ''` in both forms) — no default time invented.
    Date/Time stay on separate full-width rows in every form, same
    left gutter/padding as Pickup / Drop-off / Suburb / Pay, no glow;
    drivers part, homepage "+ Add a Job" and the round + Post wiring
    untouched. Final visual check still needs Faraz's iPhone 12 Pro
    Max (no WebKit test available here; Blink only).
10s. All Jobs Print — proper driver column per driver (7 Dec 2026,
    evening — Faraz clarified: in the print, every driver must have
    his own proper column/section showing at a glance how many jobs
    he did and how much he earned, and each driver's section must
    list every job — date, route/suburb, amount — with his total
    below). Commit `c077f98`, deployment
    `d3c1457a-3189-4741-818b-02d6c3149d6b` (all stages success). Each
    driver section now starts with its own at-a-glance
    summary strip — Jobs performed | Total earned | Paid | Still
    owed — then lists that driver's jobs (Date, Route
    pickup → drop-off, Suburb, Amount, Paid, Fulfilled/JNF) with the
    driver's total underneath; the "Not accepted yet" section has
    the same strip. Daily totals and the per-week total are
    unchanged. Verified against the live API for Week One (46 jobs /
    $3,305, 16 drivers): sections add to $3,305, and per section
    Paid + Still owed = Total and the strip total = sum of the
    listed jobs (Ghuman 7 jobs / $485, Shahzaib 7 / $475, Tahir 5 /
    $400 — all Owed). The Date/Time fix (10p/10r), homepage
    "+ Add a Job" and the round + Post wiring are untouched —
    verified in the new bundle (live CSS `index-BG1PwsUh.css`
    matches the local build exactly).
10t. Admin delete syncs to the driver panel (7 Dec 2026, evening —
    Faraz: "jo job hum Admin Panel se delete karein wo driver panel se
    bhi delete ho jaye"). Root cause: the backend DELETE already
    hard-deletes the row from the shared D1 jobs table, and the driver's
    Find Jobs / week My Jobs lists re-fetch every 15s, so those updated —
    but Earnings is built from `acceptedAll`, which was loaded ONCE per
    login and never refreshed, so a deleted accepted job stayed in
    Earnings and in its totals (total, Paid / Still owed, today / month)
    until the driver logged out and back in. Fix is frontend-only
    (`Driver.jsx`): the 15s poll now also fetches
    `listJobs({ status: 'accepted', driverId })` (all weeks) and replaces
    `acceptedAll` when it changed (sameJSON guard, no flicker). No backend
    change; delete stays admin-only (X-Admin-PIN). No jobs were deleted as
    a test — Week One still 46 jobs / $3,305 via the live API after
    deploy. Commit `75c63c7`, deployment
    `2d5a0de1-0d56-4fb5-83c8-e01b1e87e4e8` (all stages success). Verified
    live: new bundle `index-BQFdwVEc.js` (CSS `index-BG1PwsUh.css`)
    contains the new poll call (`listJobs({status:'accepted',driverId})`
    twice — login load + poll — vs once before) and still contains
    "Print all jobs", "+ Add a Job", `post-round-btn`, zero "GNF"; CSS
    still has the WebKit date-and-time-value rules and `print-alljobs`.
    Final check needs Faraz's phone: delete a test job in Admin and watch
    it leave the driver's Earnings + totals within ~15s.
10u. In-chat Call buttons, both sides (7 Dec 2026, evening — Faraz:
    the Call button is the in-chat one, inside the chat; a driver
    taps Call in his Contact Us chat and the call goes to admin; admin
    taps Call in a driver's chat and the call goes to that driver's
    saved number). Admin → driver was already wired and verified, no
    change needed: the Add Driver form saves the phone (POST/PUT
    /api/drivers store it; driverOut always returns phone), the admin
    chat header finds the driver in the admin driver list and renders
    a tel: link from the saved number. Driver → admin was wired but
    hidden: the driver's Contact Us chat header only shows the Call
    button when ADMIN_CONTACT_PHONE is set, and it was '' with a
    "never invent a number" note. It is now set to the admin number
    Faraz gave on 7 Dec 2026 (used only for that in-chat Call button,
    shown nowhere else). Verified in the new live bundle
    (index-DHYILRLc.js, CSS index-BG1PwsUh.css): the driver chat
    tel: link resolves to the admin number, the admin chat tel: link
    uses the driver's saved phone, "+ Add a Job", "Pick a driver" and
    post-round-btn all present, zero "GNF". The same deploy also
    carries the 10r WebKit Date/Time fix (live CSS has the
    date-and-time-value rules). Week One still 46 jobs / $3,305 via
    the API after deploy; Worker health ok. The tap itself needs
    Faraz's phone check — the button opens the phone dialler.
    Commit 5277d0f, deployment df5472a1-f624-467f-8cb7-b8604024b0e7
    (all stages success).
10v. All Jobs Print — one table per day + one table per driver (7 Dec
    2026, evening — Faraz: "har driver ka alag table ho, aur har din
    ki alag table bane — Monday ko 3 jobs hui hain to un 3 jobs ki alag
    table bane: pehle Day aaye, phir Suburb, phir Amount, phir neeche
    us din ka Total"). The print report now reads: (1) Daily breakdown
    — one table per day of the week (Day | Suburb | Amount, then that
    day's total below), all 7 days listed even a day with no jobs ($0);
    (2) Driver totals summary table (unchanged); (3) one separate
    section/table per driver with that driver's jobs (Date, Route,
    Suburb, Amount, Paid, Fulfilled/JNF) and the driver's total below
    (unchanged from 10s); (4) Not accepted yet section when present;
    (5) a Week total box at the end — Jobs this week, Week total ·
    Grand total, Paid, Still owed. All numbers come from the jobs
    already loaded for the selected week — nothing hardcoded: verified
    against the live API for Week One (46 jobs / $3,305, 16 drivers)
    that the 7 day tables add to $3,305 (Mon 3 jobs / $200 —
    Paddington $65, Sydney $65, Ashfield $70; Tue 6 / $455; Wed 11 /
    $770; Thu 13 / $895; Fri 4 / $440; Sat 8 / $475; Sun 1 / $70), the
    16 driver sections add to the same $3,305, and per section Paid +
    Still owed = Total (Ghuman 7 jobs / $485, Shahzaib 7 / $475, Tahir
    5 / $400 — all Owed). The Date/Time fix (10p/10r), admin delete
    sync (10t), in-chat Call buttons (10u), homepage "+ Add a Job" and
    the round + Post wiring are untouched — verified in the new live
    bundle (JS index-UJ04bI6L.js — Cloudflare build hash; CSS
    index-BxOLngKh.css matches the local build exactly): "Daily
    breakdown — one table per day", "Week total · Grand total", "Print
    all jobs", "+ Add a Job", "Pick a driver", `post-round-btn` all
    present, zero "GNF", CSS has `aj-day-section`, `aj-week-total`,
    `print-alljobs` and the WebKit date-and-time-value rules. Week One
    still 46 jobs / $3,305 via the API after deploy. The Print tap
    itself needs Faraz's phone check (admin PIN session) — the button
    opens the browser print dialog / Save as PDF.
    Commit e274dc1d11df08a79b17287e7794c49052366695, deployment
    a7dd6959-8812-41d8-8fb3-8f822ee0da68 (all stages success).
10w. False "New job posted" notification — root cause + fix (7 Dec
    2026, evening — Faraz: "New Job Posted notification aa raha hai
    even though maine koi new job post hi nahi ki"). Root cause: the
    10t delete-sync change (75c63c7) inserted a new fetch as the 3rd
    item of the driver poll's Promise.all but appended `accAll` LAST
    in the destructure, so every variable from position 3 on shifted
    by one: `ws` got the accepted-jobs list (not weeks), `ms` got the
    weeks list (not the chat thread), `postedAll` got the CHAT THREAD
    (not posted jobs), and `accAll` got the posted-jobs list (not
    accepted jobs). So the new-job banner compared chat-message ids
    against a message-id baseline — ANY new chat message (either
    side) popped a banner titled "New job posted" with body
    "undefined — $0" — and the real "New message from Faraz" banner
    never fired (weeks have no senderRole). The same shift also made
    the week pills render the driver's accepted jobs (Abdul Sami: 4
    empty oval pills = his 4 accepted jobs, $260 owed) and Earnings
    read the posted-jobs list. Fix is one line in `Driver.jsx`: the
    destructure is now `[p, a, accAll, ws, ms, postedAll]`, matching
    the Promise.all array order exactly (plus a comment so it is not
    shifted again). Verified by parsing the fixed file (all 6
    positions match) and by simulating the toast logic: first load
    fires nothing, a chat message fires nothing, a genuinely new
    posted job fires exactly one banner, a repeat poll re-fires
    nothing, re-login fires nothing. Live data confirms no job was
    created since the seed (all 46 jobs created_at 2026-12-06T12:00Z,
    0 posted jobs) — the notification was purely this frontend bug,
    not a backend/push issue. Date/Time fix (10p/10r), Print (10s/10v),
    delete sync (10t), in-chat Call buttons (10u), homepage "+ Add a
    Job" and the round + Post wiring are untouched. Week One still 46
    jobs / $3,305 via the API after deploy. Final check needs Faraz's
    phone: send a chat message and confirm NO "New job posted"
    banner appears; post a real job and confirm exactly one appears.
    Commit c968dd60cc8c7a91a2781766b2ae4d58f48f7c81, deployment
    1ffbdb7c-0833-4073-881f-99d100dcd48a (all stages success). NOTE on
    that deploy: it was triggered for c968dd60, but two sibling agents
    pushed to main in between (Date/Time icon pickers f3ef130, docs
    3cda38c), and the build that went live is from HEAD 3cda38c — which
    contains this fix as an ancestor. Verified in the LIVE bundle
    (JS index-CFbBoC-R.js, CSS index-Cb_tU8u5.css): the poll effect
    now reads the new-job banner from the posted-jobs list, the
    message banner from the chat thread, Earnings from the accepted
    list and weeks from listWeeks — all six positions correct;
    "Print all jobs", "+ Add a Job", `post-round-btn` present, zero
    "GNF"; Worker health ok, Week One still 46 jobs / $3,305. The
    currently active deployment is dc7dcca8 (same commit 3cda38c).
10x. Admin header branding — EK415 instead of "Driver Jobs" (7 Dec
    2026, evening — Faraz, confirmed twice: "Admin Panel mein jahan
    Drivers Jobs likha hai, wahan EK415 aana chahiye"). The mobile
    Admin header now shows the gold EK monogram + "EK415" in the
    ORIGINAL login-hero style (gold EK circle, same as the login
    screen) — no new logo variant, no glow, header stays stuck and
    the same height/layout, F avatar untouched. The driver header
    keeps the original "Driver Jobs" title (Admin only). Verified in
    the new live bundle (JS index-B1IiE5tG.js, CSS
    index-DlvoNyS4.css — the CSS hash matches the local build
    exactly): `head-monogram` and `head-brand-text` present in the
    live JS and CSS, "Driver Jobs" still present for the driver
    header/login tagline, "+ Add a Job", "Pick a driver" and
    `post-round-btn` present, zero "GNF", CSS still has
    `print-alljobs` and the WebKit date-and-time-value rules (Print
    10v, Date/Time 10r untouched). Week One still 46 jobs / $3,305
    via the API after deploy; Worker health ok. Faraz to check on
    his phone.
    Commit 48eb39f, deployment 58f65249-a85f-4b6d-a68f-410fe28361aa
    (all stages success).
10y. Date/Time icon pickers (7 Dec 2026, evening — Faraz: "Date aur
    Time par icons laga do — main icons laga ke set kar liya karun").
    The native date/time boxes are gone from every form: the visible
    control is now an icon-picker row — gold calendar icon for Date,
    gold clock icon for Time, with the chosen value as left-aligned
    text (Date e.g. "Mon, 7 Dec 2026", Time e.g. "06:30 AM"; empty
    Time shows muted "Pick a time", empty date "Pick a date"). The
    native input stays in the DOM, fully transparent and covering the
    whole row, so tapping the row opens the native iOS Safari picker
    and the value flows back through the same onChange. Submitted
    data unchanged (date YYYY-MM-DD, time HH:MM); Date still defaults
    to today, Time still starts empty by design — no default invented.
    Applied in all 4 places: Post a Job (JobForm.jsx), Add Job
    (AddJobForm.jsx), Edit Job (Admin.jsx .datetime-row) and Range
    From/To (Admin.jsx). New component
    frontend/src/components/IconPickerField.jsx; CSS .icon-picker
    block in index.css. The WebKit alignment rules (10r) are NOT
    removed — this sits on top of them. Same 48px box/gutter as the
    other fields, no glow. Verified in the new live bundle (JS
    index-CFbBoC-R.js, CSS index-Cb_tU8u5.css): "icon-picker",
    "icon-picker-native", "Pick a date", "Pick a time", "+ Add a
    Job", "Pick a driver" and `post-round-btn` all present, zero
    "GNF", CSS has `.icon-picker` and the WebKit
    date-and-time-value rules, `print-alljobs` and `aj-day-section`
    intact (Print 10v, delete sync 10t, Call buttons 10u, header
    10x untouched). Worker health ok; Week One still 46 jobs /
    $3,305 via the live API. The tap itself needs Faraz's phone
    check — open Post a Job, tap the gold calendar/clock icon, set a
    date/time, and confirm the value shows left-aligned.
    Commit f3ef130b506ab3a479ad39667ea536443231fa53, deployment
    60c56dd5-410b-48ed-8476-180acaf58f55 (all stages success; the
    deployment built branch HEAD 3cda38c2, a docs-only commit on top
    of f3ef130b, so the live bundle includes this change — verified
    by the icon-picker markers in the served JS/CSS).
10z. Driver profile from Admin chat (7 Dec 2026, evening — Faraz:
    "chat mein driver ke profile icon par click karoon to uski profile
    khule, phone number add/edit kar sakoon"). The driver's avatar in
    the Admin chat thread header is now a tappable button — tapping it
    opens the Edit driver profile (same form as Add Driver: Full Name,
    Phone, Vehicle, Home Suburb, Notes) for that driver. Saving goes
    through the existing PUT /api/drivers/:id, so the in-chat Call
    button dials the new number straight away. The Edit-driver modal
    moved from inside the Drivers tab to the page root, so it opens
    from the chat header (and the Jobs tab) too, not just Drivers.
    Gold handset beside the phone number in the profile (Faraz's
    follow-up, same evening): in the driver profile panel header and
    in the Edit driver form next to the Phone field, a gold (#e8b93a)
    handset icon appears beside the number — tapping it dials that
    driver via tel:. No icon shows when no number is saved; it appears
    as soon as a number is typed/saved. It reuses the shared BarIcon
    "phone" handset (same as the in-chat Call button, 10aa), so the
    icon matches everywhere. Chat itself unchanged; no glow. Verified
    in the new live bundle (JS index-C-gs9-tR.js, CSS
    index-Bc1qiKNt.css — CSS hash matches the local build exactly):
    "chat-head-avatar", "profile-call" and "View and edit" present in
    the live JS, `.chat-head-avatar` / `.profile-call` /
    `.phone-field-row` present in the live CSS, "+ Add a Job",
    `post-round-btn`, "icon-picker", "Print all jobs" and
    `head-monogram` present, zero "GNF", Worker health ok, Week One
    still 46 jobs / $3,305 via the live API. The tap itself needs
    Faraz's phone check — open a driver chat, tap the profile icon,
    add/edit the phone number, and tap the gold handset beside it to
    call.
    Commit 53622207b0da1415da9452a2bc5fe2964ecfcba3, deployment
    b9f564a1-52fc-4d9f-a6b5-d0fcc5200063 (all stages success).
10aa. In-chat Call button phone icon — gold, not red (7 Dec 2026,
    evening — Faraz: "usmein na yellow color ka phone icon hai...
    ye to tumne red icon laga diya"). Root cause: both in-chat Call
    buttons rendered a text-glyph phone (U+260E), which iOS renders
    as a RED emoji handset, ignoring the gold CSS color on
    .chat-head-call. Fix: new `phone` case in BarIcon (Admin.jsx) —
    an inline SVG handset stroking in currentColor, so it takes the
    gold (#f0c040, --gold-bright) from .chat-head-call; both Call
    buttons now render <BarIcon name="phone" /> instead of the glyph,
    plus a `.chat-head-call svg` sizing rule in index.css. Call
    behaviour unchanged: Admin still dials the driver's saved number,
    driver still dials the admin number. Verified in the new live
    bundle (JS index-BoEza4T3.js, CSS index-9iwTwLfM.css): phone SVG
    path "M22 16.92" present, "Call Faraz" present, tel: x3, zero
    phone glyph, zero "GNF", "+ Add a Job", "Pick a driver" and
    `post-round-btn` present, CSS has `.chat-head-call svg`, the
    WebKit date-and-time-value rules and `print-alljobs` intact
    (Date/Time 10r/10y, Print 10v, delete sync 10t, Call buttons 10u,
    header 10x untouched). Worker health ok; Week One still 46 jobs
    / $3,305 via the live API. Faraz to check the icon colour on his
    phone.
    Commit 4fbafb7ac07ea6bc00e2aa1dd9737b841cedb9f7, deployment
    e52f336a-d6a0-44e7-a128-63cd2f2e254e
10ab. In-chat Call button phone icon — Faraz's exact handset shape in
    gold #e8b93a (7 Dec 2026, evening — Faraz sent a screenshot of the
    icon he wants: a classic tilted handset, and then clarified the
    colour is YELLOW/gold, not black). The gold OUTLINE handset from
    10aa was replaced with a SOLID FILLED handset matching his
    screenshot's shape (Material "call" path), with fill #e8b93a baked
    into the SVG so the colour is exact on both in-chat Call buttons
    (Admin chat → driver, driver chat → admin); the driver-profile
    handsets (10z) use the same BarIcon phone, so they match too.
    Call behaviour unchanged: Admin still dials the driver's saved
    number, driver still dials the admin number. Verified in the new
    live bundle (JS index-v0N_rTii.js, CSS index-Bc1qiKNt.css):
    filled handset path "M6.62 10.79" present, old outline path "M22
    16.92" gone, "#e8b93a" present, "Call Faraz" present, tel: x5,
    zero phone glyph, zero "GNF", "+ Add a Job", "Pick a driver" and
    `post-round-btn` present, CSS has `.chat-head-call svg`, the
    WebKit date-and-time-value rules and `print-alljobs` intact
    (Date/Time 10r/10y, Print 10v, delete sync 10t, Call buttons 10u,
    header 10x, profile 10z untouched). Worker health ok; Week One
    still 46 jobs / $3,305 via the live API. Faraz to check the icon
    on his phone.
    Commit fb09510604d095dbdbab95166989d9f665903ca5, deployment
    56ce27ce-81f5-40a0-97fd-ed77bcfbf9f8
10ac. Mobile push notifications — iPhone actually receiving them (7 Dec
    2026, evening — Faraz: "jo maine mobile pe on kiya hua hai, uspe
    bhi mujhe notification aayenge?"). What was already live and working:
    full Web Push (service worker /sw.js, manifest, VAPID keys as Worker
    secrets, push_subscriptions in D1, Worker sends encrypted push on job
    post and on chat messages, one-time Allow prompt + on/off toggle in
    the profile menu). What was actually wrong, found by checking live
    D1: exactly ONE subscription exists — role admin, created 7 Dec
    14:52 PKT, endpoint fcm.googleapis.com (a Chrome/Android device, NOT
    an iPhone: iPhone push endpoints are web.push.apple.com). So the
    pipeline worked, but Faraz's iPhone was never subscribed. Root cause
    on iPhone: in a Safari tab PushManager does not exist, so the Allow
    prompt never appeared at all and Settings just said "unsupported"
    with no way forward — iOS only delivers web push to a PWA installed
    via Add to Home Screen (iOS 16.4+). Fixes: (1) NotificationPrompt now
    shows an iPhone install card when on iOS and not installed — "Get
    notifications on your iPhone?" with the 3 steps (Share → Add to Home
    Screen, open from the Home Screen icon, tap Allow) — instead of
    showing nothing; (2) NotificationSettings now shows the same iPhone
    hint when state is "unsupported" on iOS, instead of the dead end;
    (3) NEW: when a driver accepts a job, the Worker now pushes Faraz's
    admin devices ("Job accepted — <driver> accepted <suburb> — $<pay>");
    before this, accept sent NO push to admin at all (job posts and chat
    messages already did); (4) NEW admin-only POST /api/push/test +
    "Send test notification" button in the Admin profile menu, so Faraz
    can prove his phone receives pushes without waiting for a real
    event; (5) apple-touch-icon added to index.html pointing at the
    existing /ek415-logo.png (256x256), so the Home Screen icon is the
    real EK415 logo. No change to the in-app banner (10w), Date/Time
    icon pickers, Print, delete sync, Call buttons, header EK415 or
    chat-profile edit; no glow. Worker uploaded via the Cloudflare API
    (PUT workers/scripts, D1 binding only — ADMIN_PIN and VAPID secrets
    untouched and still serving). Verified live: Worker health ok,
    GET /api/push/vapid-key serves the public key, POST /api/push/test
    without PIN returns 401 "Wrong or missing admin PIN", Pages
    deployment all stages success, live bundle JS index-RnhEcHtq.js /
    CSS index-Bc1qiKNt.css contains "Send test notification", "Get
    notifications on your iPhone", "Tap Share", sw.js + manifest 200,
    "icon-picker", `head-monogram`, "Print all jobs", "+ Add a Job",
    `post-round-btn` present, zero "GNF", Week One still 46 jobs /
    $3,305 via the live API. NOT yet proven on Faraz's phone — he must
    still do the iPhone steps himself: (1) in Safari, Share → Add to
    Home Screen, (2) open EK415 from the Home Screen icon, (3) tap
    Allow notifications, (4) tap "Send test notification" in the Admin
    profile menu and watch the phone alert arrive. Until he does that,
    do NOT claim phone push works.
    Code commit 786f02ea2d5f382c87a845b9442d36534d5eae35, Worker
    deployment e7957ad63ea841e89316085e4b2a8cd9 (API upload), Pages
    deployment 65b89153-6ce2-4c99-9e37-1b42c343653b (all stages success).
10ad. Automatic "I accept this job" chat message (7 Dec 2026, evening —
    Faraz: "jab bhi koi driver job accept kare to uski chat se Admin
    Panel par automatic message aana chahiye — 'I accept this job' aur
    us job ki saari details"). Backend-only change in the accept
    handler (`POST /api/jobs/:id/accept`): on a successful accept the
    Worker inserts ONE message into that driver's chat thread
    (sender_role 'driver', is_read 0) — "I accept this job" + pickup →
    drop-off, suburb, date ("Mon 7 Dec 2026"), time ("09:30 AM"),
    pay ("$90") — so it appears INSIDE the in-app chat box on both
    sides: Admin sees it in that driver's thread, the driver sees it in
    Contact Us. It is a plain unread driver message, so the Messages
    unread badge and the "tun" ding fire through the normal 15s poll,
    and the existing "Job accepted" push already notifies Faraz's phone
    — no second push is fired for the message (one acceptance, one
    message, one push). Exactly-once is enforced in the DB: the accept
    UPDATE is now conditional (`WHERE id = ? AND status = 'posted'`)
    and the message is inserted only when that update actually took the
    job, so a double-tap, a retry, or two drivers accepting at the same
    instant can never create a second message (the loser gets 409).
    No frontend change — chat bubbles already render multi-line text
    (`.chat-body` is `pre-wrap`). Verified with the real Worker code
    against in-memory SQLite (`node scripts/test-worker.mjs`, full suite
    passes): accept posts exactly one message, from the driver, unread,
    with all four details; the admin thread list shows it unread (1/1);
    a re-accept (409) adds no second message. Manual/chip-assigned jobs
    never pass through accept, so they post no message.
    Code commit 2ae8c429084c5b0f1d04c3dd9cafb6af441b0fa7, Worker
    deployment via Cloudflare API (PUT workers/scripts, D1 binding
    only — ADMIN_PIN and VAPID secrets untouched). Verified live by
    reading the deployed script back from Cloudflare: 55,633 bytes,
    contains `acceptMessageBody`, the conditional update
    (`AND status = 'posted'`) and the message INSERT; health ok, Week
    One still 46 jobs / $3,305. No Pages deploy needed (backend only).
11. `/estimate` redirects to `/admin` — there is no standalone Estimate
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
- `jobs.client_key` added 7 Dec 2026 (`ALTER TABLE jobs ADD COLUMN
  client_key TEXT` + `CREATE UNIQUE INDEX idx_jobs_client_key ON
  jobs (client_key)` — idempotency key for safe POST retries; SQLite
  UNIQUE allows many NULLs, so the 47 existing rows are unaffected). Also
  in `backend/schema.sql`.
- `jobs.fulfilled` added 7 Dec 2026 (`ALTER TABLE jobs ADD COLUMN
  fulfilled INTEGER NOT NULL DEFAULT 0` — admin-controlled done/not-done
  marker on accepted jobs; 0 = "Job not fulfilled"). Also in
  `backend/schema.sql`. See API.md.
- `drivers.username` added 7 Dec 2026 (`ALTER TABLE drivers ADD COLUMN
  username TEXT` + `CREATE UNIQUE INDEX idx_drivers_username ON drivers
  (username)` — the driver User ID Faraz allots, typed by him, never
  auto-generated; NULL = not set yet, the driver then logs in with name +
  PIN. SQLite UNIQUE allows many NULLs, so the 16 existing drivers are
  unaffected; case-insensitive uniqueness is enforced in the Worker).
  Also in `backend/schema.sql`. Apply on the live DB with the same
  `wrangler d1 execute ... --remote` route (or the D1 query API) — the
  Worker deploy below does NOT run migrations. Do NOT re-run it after
  it is applied.
- `drivers.home_suburb` added 7 Dec 2026 (`ALTER TABLE drivers ADD COLUMN
  home_suburb TEXT` — the driver's home base, picked in Add Driver with
  quick-pick chips; NULL = not set yet). In `backend/schema.sql`; applied
  to live D1 via the D1 query API the same day (verified: still 16
  drivers, 46 jobs after the step). Do NOT re-run it after it is applied.
- `presence` added 7 Dec 2026 (real Online / Offline: one row per connected session — key 'admin' or a driver id, `last_seen` ms; Online = seen within 60s). In `backend/schema.sql`; applied to live D1 via the D1 query API the same day. Do NOT re-run it after it is applied.
- `push_subscriptions` added 7 Dec 2026 (Web Push: one row per device that
  allowed notifications — endpoint, p256dh, auth, role 'driver'|'admin',
  driver_id). In `backend/schema.sql`; applied to live D1 via the D1
  query API the same day. VAPID keys are Worker secrets
  (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`, set via the Workers secrets
  API — never in code or git). The public key is served by
  `GET /api/push/vapid-key`. iPhone needs Add to Home Screen (iOS 16.4+)
  before web push works — the portal says so in the UI; Android works
  from the browser. Do NOT re-run this migration after it is applied.
- Do NOT re-run any of these migrations on the live DB — all are already
  applied (verified: still 16 drivers, 46 jobs after the Dec 7 step —
  46 seed jobs; Faraz's $65 Week Two test job was deleted from live D1,
  most likely by him after testing).

## Pages auto-deploy does NOT fire (important)
GitHub pushes do NOT trigger a Cloudflare Pages deployment for this
project: the deployments list only ever shows the original ad-hoc build,
and the live bundle stays old after a push. The project config itself is
correct (production branch `main`, GitHub source `fazi-uv/ek415-driver-jobs`,
deployments enabled, `VITE_API_URL` set) — the trigger type of the
original deployment is `ad_hoc`, i.e. it was manually triggered, never by
a GitHub push webhook. Most likely the Cloudflare GitHub App installation
does not cover this repo for push events (check in Faraz's browser:
GitHub repo Settings → Webhooks / Cloudflare dashboard). **Until that is
fixed, every push needs a deployment created directly via the Cloudflare
API** (`deployment_trigger` with the new commit hash — see the deploy
script / previous run notes) or the dashboard's "Create deployment".
Always verify the live bundle filename changed before telling Faraz it
is live.

## Driver logins — User ID + PIN (Faraz sets them — no deploy step)
Each driver logs in with their **User ID + personal PIN**. Faraz sets both
in the Admin panel, Drivers tab: tap a driver to open their panel — the
login strip at the top shows the allotted User ID (✎ Edit) and the PIN
pre-filled below it; editing either updates automatically (auto-save, no
Save button). A User ID and PIN can also be set when adding a driver. Faraz
then gives each driver their User ID + PIN personally — the system sends no
SMS or email. A driver with no User ID set yet can still log in with their
name + PIN. A driver with no PIN set sees "ask Faraz for your login PIN"
when they try to log in. PINs are stored in plain text in D1
(`drivers.pin`) so Faraz can see them; they are only ever returned to a
request carrying a valid admin PIN, and open reads never include them. The
User ID (`drivers.username`) is public, like the name. Do NOT invent User
IDs or PINs for the 16 seed drivers — Faraz sets each one himself. The
admin signs in with User ID **"fraz admin"** + the admin PIN.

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
