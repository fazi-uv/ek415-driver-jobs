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
r = await call('POST', '/api/jobs', { driverId: 'ghuman', date: '2026-12-07', suburb: 'Parramatta', pay: 90 });
check('post job without PIN -> 401', r.status, 401);
r = await call('POST', '/api/jobs', { driverId: 'ghuman', date: '2026-12-07', suburb: 'Parramatta', pay: 90 }, { 'X-Admin-PIN': 'wrong' });
check('post job with wrong PIN -> 401', r.status, 401);

// Full flow: admin posts -> driver sees it -> accepts -> estimate
r = await call('POST', '/api/jobs', { driverId: 'ghuman', date: '2026-12-07', suburb: 'Parramatta', pay: 90 }, { 'X-Admin-PIN': 'test-pin-123' });
check('post job with PIN -> 201', r.status, 201);
check('new job is posted', r.data.job.status, 'posted');
const jobId = r.data.job.id;
r = await call('GET', '/api/jobs?week=2026-12-07&status=posted');
check('driver portal sees posted job', r.data.jobs.length, 1);
r = await call('GET', '/api/estimate?week=2026-12-07');
check('estimate empty before accept', r.data.jobCount, 0);
r = await call('POST', `/api/jobs/${jobId}/accept`);
check('accept -> 200', r.status, 200);
check('job now accepted', r.data.job.status, 'accepted');
r = await call('POST', `/api/jobs/${jobId}/accept`);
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
r = await call('POST', '/api/jobs', { driverId: 'ghuman', date: '2026-12-07', suburb: 'X', pay: -5 }, { 'X-Admin-PIN': 'test-pin-123' });
check('negative pay -> 400', r.status, 400);
r = await call('DELETE', `/api/jobs/${manualId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete manual job', [r.status, r.data.ok], [200, true]);

// Suburb suggestions (shape only — live Nominatim may be unreachable in test)
r = await call('GET', '/api/suburbs?q=Parramatta');
check('suburbs returns array', Array.isArray(r.data.suggestions), true);
r = await call('GET', '/api/suburbs?q=');
check('empty query -> empty suggestions', r.data.suggestions, []);

console.log(failures === 0 ? '\nWORKER TESTS PASSED: real Worker code, full flow verified.' : `\nWORKER TESTS FAILED: ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
