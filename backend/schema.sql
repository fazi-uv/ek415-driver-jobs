-- EK415 Driver Jobs — D1 schema (SQLite)
-- One shared database for all three portals: Admin, Drivers Job Portal, Estimate.
-- Money is stored as integer cents (pay_cents) to avoid float errors; the API
-- converts to/from dollars. Dates are TEXT 'YYYY-MM-DD'. Weeks start Monday.

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  date TEXT NOT NULL,              -- YYYY-MM-DD, the day the job was done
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
  settled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_week ON jobs (week_start, date);
CREATE INDEX IF NOT EXISTS idx_jobs_driver ON jobs (driver_id, week_start);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status, week_start);
