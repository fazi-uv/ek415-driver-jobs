// End-to-end test of the REAL Worker code (backend/src/index.js) with a
// fake D1 binding backed by in-memory SQLite (node:sqlite).
// Run: node scripts/test-worker.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../backend/src/index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(path.join(root, 'backend', 'schema.sql'), 'utf8'));
sqlite.exec(readFileSync(path.join(root, 'backend', 'seed.sql'), 'utf8'));

// Minimal D1-compatible binding over node:sqlite.
const DB = {
  prepare(sql) {
    return {
      bind(...params) {
        return {
          all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
          first: async () => sqlite.prepare(sql).get(...params) ?? null,
          run: async () => {
            const info = sqlite.prepare(sql).run(...params);
            return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
          },
        };
      },
      all: async () => ({ results: sqlite.prepare(sql).all() }),
      first: async () => sqlite.prepare(sql).get() ?? null,
      run: async () => {
        const info = sqlite.prepare(sql).run();
        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
      },
    };
  },
};

const env = { DB, ADMIN_PIN: 'test-pin-123' };
const BASE = 'https://api.test';

async function call(method, path, body, headers = {}) {
  const res = await worker.fetch(
    new Request(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    {}
  );
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

let failures = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
  if (!ok) failures++;
};

// Health + seed estimate
let r = await call('GET', '/api/health');
check('health ok', r.data.ok, true);
r = await call('GET', '/api/estimate?week=2026-11-30');
check('estimate grandTotal', r.data.grandTotal, 3305);
check('estimate jobCount', r.data.jobCount, 46);
check('estimate drivers', r.data.drivers.length, 16);
check('estimate top driver', [r.data.drivers[0].name, r.data.drivers[0].total], ['Ghuman', 485]);
check('estimate label', r.data.label, 'Week One');
r = await call('GET', '/api/estimate');
check('estimate defaults to latest week', r.data.weekStart, '2026-11-30');
r = await call('GET', '/api/weeks');
check('weeks list', r.data.weeks.map((w) => [w.label, w.jobCount, w.total]), [['Week One', 46, 3305]]);
r = await call('GET', '/api/jobs?status=accepted');
check('accepted jobs', r.data.jobs.length, 46);
r = await call('GET', '/api/jobs?status=posted');
check('posted jobs (none yet)', r.data.jobs.length, 0);

// Admin auth
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Parramatta', pay: 90 });
check('post job without PIN -> 401', r.status, 401);
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Parramatta', pay: 90 }, { 'X-Admin-PIN': 'wrong' });
check('post job with wrong PIN -> 401', r.status, 401);

// Full flow (open board): admin posts with NO driver -> any driver accepts -> estimate
r = await call('POST', '/api/jobs', { date: '2026-12-07', time: '09:30', suburb: 'Parramatta', pay: 90 }, { 'X-Admin-PIN': 'test-pin-123' });
check('post job with PIN -> 201', r.status, 201);
check('new job is posted', r.data.job.status, 'posted');
check('new job is unassigned', r.data.job.driverId, null);
check('time round-trips', r.data.job.time, '09:30');
const jobId = r.data.job.id;
r = await call('GET', '/api/jobs?week=2026-12-07&status=posted');
check('driver portal sees posted job', r.data.jobs.length, 1);
r = await call('GET', '/api/estimate?week=2026-12-07');
check('estimate empty before accept', r.data.jobCount, 0);
r = await call('POST', `/api/jobs/${jobId}/accept`, {});
check('accept without driverId -> 400', r.status, 400);
r = await call('POST', `/api/jobs/${jobId}/accept`, { driverId: 'no-such-driver' });
check('accept with unknown driver -> 400', r.status, 400);
r = await call('POST', `/api/jobs/${jobId}/accept`, { driverId: 'ghuman' });
check('accept -> 200', r.status, 200);
check('job now accepted', r.data.job.status, 'accepted');
check('job now under Ghuman', [r.data.job.driverId, r.data.job.driverName], ['ghuman', 'Ghuman']);
r = await call('POST', `/api/jobs/${jobId}/accept`, { driverId: 'shahzaib' });
check('accept again -> 409', r.status, 409);
r = await call('GET', '/api/estimate?week=2026-12-07');
check('estimate after accept', [r.data.jobCount, r.data.grandTotal, r.data.label], [1, 90, 'Week Two']);
r = await call('GET', '/api/weeks');
check('weeks now has Week Two', r.data.weeks.map((w) => w.label), ['Week One', 'Week Two']);

// Manual add in Estimate posts as accepted directly
r = await call('POST', '/api/jobs', { driverId: 'shahzaib', date: '2026-12-07', suburb: 'Blacktown', pay: 75, status: 'accepted', source: 'manual' }, { 'X-Admin-PIN': 'test-pin-123' });
check('manual add -> 201 accepted', [r.status, r.data.job.status, r.data.job.source], [201, 'accepted', 'manual']);
const manualId = r.data.job.id;
r = await call('GET', '/api/estimate?week=2026-12-07');
check('estimate includes manual job', [r.data.jobCount, r.data.grandTotal], [2, 165]);

// Payment + settle
r = await call('POST', `/api/jobs/${manualId}/payment`, { paymentStatus: 'paid' }, { 'X-Admin-PIN': 'test-pin-123' });
check('mark paid', r.data.job.paymentStatus, 'paid');
r = await call('POST', '/api/drivers/ghuman/settle', {}, { 'X-Admin-PIN': 'test-pin-123' });
check('settle Ghuman', [r.data.settledCount, r.data.settledTotal], [8, 575]); // 7 seed ($485) + 1 flow ($90)
r = await call('GET', '/api/estimate?week=2026-11-30');
check('Ghuman owed 0 after settle', r.data.drivers.find((d) => d.name === 'Ghuman').owed, 0);

// Validation + delete
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'X', pay: -5 }, { 'X-Admin-PIN': 'test-pin-123' });
check('negative pay -> 400', r.status, 400);
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'X', pay: 10, status: 'accepted' }, { 'X-Admin-PIN': 'test-pin-123' });
check('accepted job without driver -> 400', r.status, 400);
r = await call('POST', '/api/jobs', { date: '2026-12-07', time: '25:00', suburb: 'X', pay: 10 }, { 'X-Admin-PIN': 'test-pin-123' });
check('bad time -> 400', r.status, 400);

// Driver login (name + personal PIN set by Faraz) — no self-registration,
// no OTP. PINs are only ever returned to a verified admin request.
r = await call('POST', '/api/drivers/register', { name: 'Test Driver', phone: '0400 111 222' });
check('register endpoint removed -> 404', r.status, 404);

// Create a driver WITH a PIN (admin) — the admin response includes the PIN.
r = await call('POST', '/api/drivers', { name: 'Test Driver', phone: '0400 111 222', pin: '2468' }, { 'X-Admin-PIN': 'test-pin-123' });
check('create driver with PIN -> 201', [r.status, r.data.driver.pin], [201, '2468']);
const testDriverId = r.data.driver.id;

// Open drivers list must NOT include PINs.
r = await call('GET', '/api/drivers');
check('open drivers list has no PINs', r.data.drivers.every((d) => d.pin === undefined), true);
check('drivers 17 with test driver', r.data.drivers.length, 17);
// Admin drivers list DOES include PINs.
r = await call('GET', '/api/drivers', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('admin drivers list includes PIN', r.data.drivers.find((d) => d.id === testDriverId).pin, '2468');

// Login: correct PIN works, wrong PIN / unknown name / no PIN fail.
r = await call('POST', '/api/drivers/login', { name: 'Test Driver', pin: '2468' });
check('login correct PIN -> 200', [r.status, r.data.driver.name], [200, 'Test Driver']);
check('login response has no PIN', r.data.driver.pin, undefined);
r = await call('POST', '/api/drivers/login', { name: 'test driver', pin: '2468' });
check('login name is case-insensitive', r.status, 200);
r = await call('POST', '/api/drivers/login', { name: 'Test Driver', pin: '0000' });
check('login wrong PIN -> 401', r.status, 401);
r = await call('POST', '/api/drivers/login', { name: 'Nobody Here', pin: '2468' });
check('login unknown driver -> 401', r.status, 401);
r = await call('POST', '/api/drivers/login', { name: 'Ghuman', pin: '2468' });
check('login driver with no PIN -> 401 ask Faraz', [r.status, (r.data.error || '').includes('ask Faraz')], [401, true]);

// Change the PIN (admin) — old PIN stops working, new one works.
r = await call('PUT', `/api/drivers/${testDriverId}`, { pin: '1357' }, { 'X-Admin-PIN': 'test-pin-123' });
check('change PIN -> response shows new PIN', r.data.driver.pin, '1357');
r = await call('POST', '/api/drivers/login', { name: 'Test Driver', pin: '2468' });
check('login old PIN after change -> 401', r.status, 401);
r = await call('POST', '/api/drivers/login', { name: 'Test Driver', pin: '1357' });
check('login new PIN -> 200', r.status, 200);

// Clear the PIN — driver cannot log in until a new PIN is set.
r = await call('PUT', `/api/drivers/${testDriverId}`, { pin: '' }, { 'X-Admin-PIN': 'test-pin-123' });
check('clear PIN -> null', r.data.driver.pin, null);
r = await call('POST', '/api/drivers/login', { name: 'Test Driver', pin: '1357' });
check('login after PIN cleared -> 401 ask Faraz', [r.status, (r.data.error || '').includes('ask Faraz')], [401, true]);

r = await call('DELETE', `/api/drivers/${testDriverId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete test driver', [r.status, r.data.ok], [200, true]);
r = await call('GET', '/api/drivers');
check('drivers back to 16', r.data.drivers.length, 16);
r = await call('DELETE', `/api/jobs/${manualId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete manual job', [r.status, r.data.ok], [200, true]);

// Suburb suggestions (shape only — live Nominatim may be unreachable in test)
r = await call('GET', '/api/suburbs?q=Parramatta');
check('suburbs returns array', Array.isArray(r.data.suggestions), true);
r = await call('GET', '/api/suburbs?q=');
check('empty query -> empty suggestions', r.data.suggestions, []);

console.log(failures === 0 ? '\nWORKER TESTS PASSED: real Worker code, full flow verified.' : `\nWORKER TESTS FAILED: ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
