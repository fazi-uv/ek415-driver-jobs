// Tests the real schema + seed SQL against an in-memory SQLite database
// (Node's built-in node:sqlite) and replays the same queries the Worker uses,
// checking the Estimate totals match the verified weekly report exactly.
// Run: node scripts/test-db.mjs  (run build-seed-sql.mjs first)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(path.join(root, 'backend', 'schema.sql'), 'utf8'));
db.exec(readFileSync(path.join(root, 'backend', 'seed.sql'), 'utf8'));

let failures = 0;
// Canonical comparison: object key order is not significant.
const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}`;
  }
  return JSON.stringify(v);
};
const check = (label, actual, expected) => {
  const ok = canon(actual) === canon(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
  if (!ok) failures++;
};

// Same totals the Worker computes for /api/estimate?week=2026-11-30
const week = db.prepare(
  `SELECT COUNT(*) AS jobs, COALESCE(SUM(pay_cents), 0) AS cents FROM jobs
    WHERE week_start = '2026-11-30' AND status = 'accepted'`
).get();
check('estimate week jobs', week.jobs, 46);
check('estimate week total $', week.cents / 100, 3305);

const daily = db.prepare(
  `SELECT date, COUNT(*) AS jobs, SUM(pay_cents) / 100.0 AS total FROM jobs
    WHERE week_start = '2026-11-30' AND status = 'accepted' GROUP BY date ORDER BY date`
).all();
check('daily totals', daily.map((d) => [d.date, d.jobs, d.total]), [
  ['2026-11-30', 3, 200], ['2026-12-01', 6, 455], ['2026-12-02', 11, 770],
  ['2026-12-03', 13, 895], ['2026-12-04', 4, 440], ['2026-12-05', 8, 475], ['2026-12-06', 1, 70],
]);

const perDriver = db.prepare(
  `SELECT d.name, COUNT(*) AS jobs, SUM(j.pay_cents) / 100.0 AS total FROM jobs j
    JOIN drivers d ON d.id = j.driver_id WHERE j.status = 'accepted'
    GROUP BY d.id ORDER BY total DESC`
).all();
// Order among equal totals is not significant — compare as name-keyed values.
const perDriverMap = Object.fromEntries(perDriver.map((r) => [r.name, [r.jobs, r.total]]));
check('per-driver totals', perDriverMap, {
  Ghuman: [7, 485], Shahzaib: [7, 475], Tahir: [5, 400], 'Abdul Sami': [4, 260],
  Saani: [3, 255], 'Irfan bhai': [3, 250], 'Shahid Bhai HC': [3, 210], 'Asad Ali': [3, 180],
  Wasim: [2, 160], Antol: [2, 140], Awez: [2, 135], Hassen: [1, 80],
  'Imran Ch': [1, 80], Saad: [1, 65], 'Usama EK': [1, 65], Vlad: [1, 65],
});

// Driver User ID (username) — allotted by Faraz, never auto-generated.
const cols = db.prepare('PRAGMA table_info(drivers)').all().map((c) => c.name);
check('drivers has username column', cols.includes('username'), true);
check('presence table exists', !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'presence'").get(), true);
const idxs = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'drivers'").all().map((r) => r.name);
check('username unique index exists', idxs.includes('idx_drivers_username'), true);
const seedUsernames = db.prepare('SELECT COUNT(*) AS n FROM drivers WHERE username IS NOT NULL').get();
check('seed drivers have no User ID yet', seedUsernames.n, 0);
db.prepare("INSERT INTO drivers (id, name, username, phone, vehicle, notes, created_at, pin) VALUES ('u1', 'U One', 'u.one', '', '', '', '2026-12-07T00:00:00Z', '1111')").run();
const dup = (() => { try { db.prepare("INSERT INTO drivers (id, name, username, phone, vehicle, notes, created_at, pin) VALUES ('u2', 'U Two', 'u.one', '', '', '', '2026-12-07T00:00:00Z', '2222')").run(); return 'inserted'; } catch { return 'rejected'; } })();
check('duplicate exact User ID rejected by index', dup, 'rejected');
db.prepare("DELETE FROM drivers WHERE id IN ('u1')").run();
const zero = db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE pay_cents = 0`).get();
check('$0 jobs (Tahir Kingsgrove)', zero.n, 1);

// Posted jobs must NOT leak into the Estimate view (flow check)
db.prepare(
  `INSERT INTO jobs (id, driver_id, date, pickup, dropoff, suburb, details, pay_cents, status, payment_status, source, week_start, created_at, accepted_at)
   VALUES ('flow1', 'ghuman', '2026-12-07', '', 'Parramatta', 'Parramatta', '', 9000, 'posted', 'owed', 'admin', '2026-12-07', '2026-12-07T00:00:00Z', NULL)`
).run();
const afterPost = db.prepare(
  `SELECT COUNT(*) AS n FROM jobs WHERE week_start = '2026-12-07' AND status = 'accepted'`
).get();
check('posted job NOT in estimate until accepted', afterPost.n, 0);
db.prepare(`UPDATE jobs SET status = 'accepted', accepted_at = '2026-12-07T00:00:00Z' WHERE id = 'flow1'`).run();
const afterAccept = db.prepare(
  `SELECT COUNT(*) AS n, SUM(pay_cents) / 100.0 AS total FROM jobs WHERE week_start = '2026-12-07' AND status = 'accepted'`
).get();
check('accepted job appears in estimate', [afterAccept.n, afterAccept.total], [1, 90]);

// Settle marks owed -> paid
const settled = db.prepare(
  `UPDATE jobs SET payment_status = 'paid', settled_at = '2026-12-07T00:00:00Z'
    WHERE driver_id = 'ghuman' AND status = 'accepted' AND payment_status = 'owed'`
).run();
check('settle Ghuman rows changed', settled.changes, 8); // 7 seed + 1 flow job
const owedLeft = db.prepare(
  `SELECT COUNT(*) AS n FROM jobs WHERE driver_id = 'ghuman' AND payment_status = 'owed'`
).get();
check('Ghuman owed left after settle', owedLeft.n, 0);

console.log(failures === 0 ? '\nDB TESTS PASSED: schema + seed + flow (post → accept → estimate → settle) all correct.' : `\nDB TESTS FAILED: ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
