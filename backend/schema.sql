-- EK415 Driver Jobs — D1 schema (SQLite)
-- One shared database for both portals: Admin and Drivers Job Portal.
-- (Estimate lives only as a tab inside the Admin panel.)
-- Money is stored as integer cents (pay_cents) to avoid float errors; the API
-- converts to/from dollars. Dates are TEXT 'YYYY-MM-DD'. Weeks start Monday.

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT,                  -- driver User ID, allotted by Faraz in
                                  -- Admin → Drivers (typed by him, never
                                  -- auto-generated; NULL = not set yet).
                                  -- Drivers without a User ID keep logging
                                  -- in with their name + PIN, so nobody is
                                  -- locked out. A User ID is not secret
                                  -- (like the name), but the PIN is:
                                  -- NEVER returned in open reads — only to
                                  -- a verified admin request.
  phone TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  home_suburb TEXT,               -- driver's home base, picked in Add
                                  -- Driver (screenshot 04: HOME SUBURB with
                                  -- quick-pick chips). NULL = not set yet.
                                  -- Shown in the driver panel + chat header.
  pin TEXT,                       -- driver's personal login PIN (plain text, so
                                  -- Faraz can see it in the Admin panel and give
                                  -- it to the driver; NULL = no PIN set yet, the
                                  -- driver cannot log in). NEVER returned in open
                                  -- reads — only to a verified admin request.
  created_at TEXT NOT NULL
);
-- One driver per User ID. SQLite UNIQUE allows many NULLs, so drivers
-- without a User ID are unaffected. Uniqueness is enforced
-- case-insensitively in the Worker (lower(username)) — the index covers
-- the exact value; the Worker checks the lowercased value before insert.
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_username ON drivers (username);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  driver_id TEXT REFERENCES drivers(id), -- NULL = unassigned (open-board job, waiting for any driver to accept)
  date TEXT NOT NULL,              -- YYYY-MM-DD, the day the job was done
  time TEXT,                       -- pickup time, HH:MM (24-hour), NULL when not set
  pickup TEXT NOT NULL DEFAULT '',
  dropoff TEXT NOT NULL DEFAULT '',
  suburb TEXT NOT NULL,            -- drop-off suburb (what the source sheet lists)
  details TEXT NOT NULL DEFAULT '',
  pay_cents INTEGER NOT NULL DEFAULT 0,   -- pay in cents; 0 is a real value (e.g. Kingsgrove)
  status TEXT NOT NULL DEFAULT 'posted',  -- 'posted' | 'accepted'
  payment_status TEXT NOT NULL DEFAULT 'owed', -- 'owed' | 'paid'
  source TEXT NOT NULL DEFAULT 'admin',   -- 'admin' | 'manual' | 'seed'
  week_start TEXT NOT NULL,               -- Monday of `date`, YYYY-MM-DD
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  settled_at TEXT,
  client_key TEXT,                     -- idempotency key: the frontend sends
                                       -- one UUID per form submission; a
                                       -- retried create with the same key
                                       -- returns the existing job instead of
                                       -- inserting a duplicate. NULL for seed
                                       -- rows and jobs created before this
                                       -- column existed.
  fulfilled INTEGER NOT NULL DEFAULT 0 -- job-fulfillment marker, set by Faraz
                                       -- in the Admin Jobs tab (0 = "Not
                                       -- fulfilled", 1 = "Fulfilled"). Only
                                       -- accepted jobs can be marked.
                                       -- Independent of pay / owed / paid.
);

CREATE INDEX IF NOT EXISTS idx_jobs_week ON jobs (week_start, date);
CREATE INDEX IF NOT EXISTS idx_jobs_driver ON jobs (driver_id, week_start);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status, week_start);
-- One job per idempotency key: the UNIQUE index is what makes a retried
-- create safe (the second insert fails and the server returns the job
-- that already exists). NULL keys (seed rows, old jobs) are exempt — a
-- UNIQUE index in SQLite allows many NULLs.
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_client_key ON jobs (client_key);

-- Driver ↔ admin chat (Contact Us). Two-way: one thread per driver.
-- sender_role 'driver' | 'admin'. is_read 0 = unread by the other side
-- (admin reads driver messages when opening the thread; the driver reads
-- admin replies when opening Contact Us). A driver only ever sees their
-- own thread.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  sender_role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_driver ON messages (driver_id, created_at);

-- Web Push subscriptions (Dec 2026): one row per device/browser that
-- allowed notifications. role 'driver' (+ driver_id) = that driver's
-- phone; role 'admin' = Faraz's admin devices. endpoint is the push
-- service URL (unique per subscription); p256dh/auth are the browser's
-- encryption keys for that subscription. The VAPID keys themselves are
-- Worker secrets, never stored here. A dead endpoint (404/410 from the
-- push service) is deleted by the Worker on send.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  role TEXT NOT NULL,               -- 'driver' | 'admin'
  driver_id TEXT REFERENCES drivers(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_role ON push_subscriptions (role, driver_id);

-- Presence (Dec 2026): real Online / Offline. One row per connected
-- session: key 'admin' = Faraz's admin panel, otherwise a driver id.
-- last_seen is ms since epoch, refreshed by the app's 15s heartbeat;
-- Online = seen within 60s. The Worker prunes rows long dead on read.
-- A person with no fresh heartbeat is Offline — presence is never faked.
CREATE TABLE IF NOT EXISTS presence (
  key TEXT PRIMARY KEY,
  role TEXT NOT NULL,               -- 'admin' | 'driver'
  last_seen INTEGER NOT NULL        -- ms since epoch
);
