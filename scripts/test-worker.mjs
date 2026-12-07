// End-to-end test of the REAL Worker code (backend/src/index.js) with a
// fake D1 binding backed by in-memory SQLite (node:sqlite).
// Run: node scripts/test-worker.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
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

// Test VAPID keys (generated fresh every run — never real keys): a P-256
// pair whose public point / private scalar are the base64url forms the
// Worker reads from its secrets.
const b64urlBuf = (buf) => Buffer.from(buf).toString('base64url');
const vapidPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const vapidJwk = vapidPair.publicKey.export({ format: 'jwk' });
const VAPID_PUBLIC_KEY = b64urlBuf(Buffer.concat([Buffer.from([4]), Buffer.from(vapidJwk.x, 'base64url'), Buffer.from(vapidJwk.y, 'base64url')]));
const VAPID_PRIVATE_KEY = vapidPair.privateKey.export({ format: 'jwk' }).d;
const vapidEnv = { ...env, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY };
// A test subscriber keypair (the "phone"): its public point + auth secret
// are what the browser would send when subscribing.
const subPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const subJwk = subPair.publicKey.export({ format: 'jwk' });
const SUB_P256DH = b64urlBuf(Buffer.concat([Buffer.from([4]), Buffer.from(subJwk.x, 'base64url'), Buffer.from(subJwk.y, 'base64url')]));
const SUB_AUTH = b64urlBuf(randomBytes(16));
const SUB_ENDPOINT = 'https://push.example.com/test-sub-1';

async function call(method, path, body, headers = {}, useEnv = env) {
  const res = await worker.fetch(
    new Request(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    useEnv,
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
// Find Jobs rule (Faraz, 7 Dec 2026): an accepted job leaves the open
// board at once, and shows in that driver's accepted list (Earnings).
r = await call('GET', '/api/jobs?week=2026-12-07&status=posted');
check('accepted job left the open board', r.data.jobs.some((j) => j.id === jobId), false);
r = await call('GET', '/api/jobs?status=accepted&driverId=ghuman');
check('accepted job is in Ghuman accepted list', r.data.jobs.some((j) => j.id === jobId), true);
r = await call('POST', `/api/jobs/${jobId}/accept`, { driverId: 'shahzaib' });
check('accept again -> 409', r.status, 409);
// Auto "I accept this job" chat message (Faraz, 7 Dec 2026): the
// acceptance lands IN Ghuman's chat thread as a message from the driver,
// with the job details — Admin sees it in the chat box, with the unread
// badge; a second accept attempt adds no second message.
r = await call('GET', '/api/messages?driverId=ghuman');
check('accept posted exactly one chat message', r.data.messages.length, 1);
check('auto message is from the driver, unread', [r.data.messages[0].senderRole, r.data.messages[0].isRead], ['driver', false]);
check('auto message says I accept this job', r.data.messages[0].body.startsWith('I accept this job'), true);
check('auto message has the job details', [
  r.data.messages[0].body.includes('Suburb: Parramatta'),
  r.data.messages[0].body.includes('Date: Mon 7 Dec 2026'),
  r.data.messages[0].body.includes('Time: 09:30 AM'),
  r.data.messages[0].body.includes('Pay: $90'),
], [true, true, true, true]);
r = await call('GET', '/api/messages', undefined, { 'X-Admin-PIN': 'test-pin-123' });
const ghumanAcceptThread = r.data.threads.find((t) => t.driverId === 'ghuman');
check('admin thread list shows the accept message unread', [ghumanAcceptThread.unreadCount, ghumanAcceptThread.messageCount, r.data.unreadCount], [1, 1, 1]);
// The 409 re-accept above must not have added a second message.
r = await call('GET', '/api/messages?driverId=ghuman');
check('re-accept added no second message', r.data.messages.length, 1);
// Clean up the auto message so the later chat tests start from a clean
// thread (they assert exact message counts of their own).
sqlite.prepare('DELETE FROM messages WHERE driver_id = ?').run('ghuman');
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

// Idempotency: the same clientKey twice -> one job (201 then 200, same id).
// A retry after a network failure can never double-post a job.
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Idem', pay: 55, clientKey: 'test-key-001' }, { 'X-Admin-PIN': 'test-pin-123' });
check('post with clientKey -> 201', r.status, 201);
const idemId = r.data.job.id;
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Idem', pay: 55, clientKey: 'test-key-001' }, { 'X-Admin-PIN': 'test-pin-123' });
check('same clientKey again -> 200 same job', [r.status, r.data.job.id], [200, idemId]);
r = await call('GET', '/api/jobs?week=2026-12-07&status=posted');
check('idempotency: still one Idem job', r.data.jobs.filter((j) => j.suburb === 'Idem').length, 1);
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Idem2', pay: 60, clientKey: 'test-key-002' }, { 'X-Admin-PIN': 'test-pin-123' });
check('different clientKey -> 201 new job', [r.status, r.data.job.id === idemId], [201, false]);
const idem2Id = r.data.job.id;

// Fulfillment: only accepted jobs can be marked; it never changes totals.
r = await call('POST', `/api/jobs/${idemId}/fulfill`, { fulfilled: true }, { 'X-Admin-PIN': 'test-pin-123' });
check('fulfill posted job -> 400', r.status, 400);
r = await call('POST', `/api/jobs/${jobId}/fulfill`, { fulfilled: true });
check('fulfill without PIN -> 401', r.status, 401);
r = await call('POST', `/api/jobs/${jobId}/fulfill`, { fulfilled: true }, { 'X-Admin-PIN': 'wrong' });
check('fulfill with wrong PIN -> 401', r.status, 401);
r = await call('GET', '/api/estimate?week=2026-12-07');
const totalBeforeFulfill = r.data.grandTotal;
r = await call('POST', `/api/jobs/${jobId}/fulfill`, { fulfilled: true }, { 'X-Admin-PIN': 'test-pin-123' });
check('fulfill accepted job -> 200 fulfilled', [r.status, r.data.job.fulfilled], [200, true]);
r = await call('GET', '/api/jobs?week=2026-12-07&status=accepted&driverId=ghuman');
check('jobOut carries fulfilled', r.data.jobs.find((j) => j.id === jobId).fulfilled, true);
r = await call('GET', '/api/estimate?week=2026-12-07');
check('fulfill does not change totals', r.data.grandTotal, totalBeforeFulfill);
r = await call('POST', `/api/jobs/${jobId}/fulfill`, { fulfilled: false }, { 'X-Admin-PIN': 'test-pin-123' });
check('un-fulfill -> 200 not fulfilled', [r.status, r.data.job.fulfilled], [200, false]);

// Home suburb (screenshot 04: Add Driver HOME SUBURB): stored on create,
// patchable, clearable; public like the name (open reads see it).
r = await call('POST', '/api/drivers', { name: 'Suburb Driver', phone: '', homeSuburb: 'Parramatta', pin: '9999' }, { 'X-Admin-PIN': 'test-pin-123' });
check('create driver with home suburb -> 201', [r.status, r.data.driver.homeSuburb], [201, 'Parramatta']);
const suburbDriverId = r.data.driver.id;
r = await call('GET', '/api/drivers');
check('open list shows home suburb', r.data.drivers.find((d) => d.id === suburbDriverId).homeSuburb, 'Parramatta');
r = await call('PUT', `/api/drivers/${suburbDriverId}`, { homeSuburb: 'Auburn' }, { 'X-Admin-PIN': 'test-pin-123' });
check('update home suburb -> Auburn', r.data.driver.homeSuburb, 'Auburn');
r = await call('PUT', `/api/drivers/${suburbDriverId}`, { homeSuburb: '' }, { 'X-Admin-PIN': 'test-pin-123' });
check('clear home suburb -> null', r.data.driver.homeSuburb, null);
r = await call('DELETE', `/api/drivers/${suburbDriverId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete suburb test driver', [r.status, r.data.ok], [200, true]);

// Driver "Mark as Done" (screenshot 08): a driver marks THEIR OWN accepted
// job fulfilled — one-way, no admin PIN. Wrong driver / unaccepted job fail.
r = await call('POST', `/api/jobs/${idemId}/fulfill-driver`, { driverId: 'ghuman' });
check('fulfill-driver on posted job -> 400', r.status, 400);
r = await call('POST', `/api/jobs/${jobId}/fulfill-driver`, {});
check('fulfill-driver without driverId -> 400', r.status, 400);
r = await call('POST', `/api/jobs/${jobId}/fulfill-driver`, { driverId: 'shahzaib' });
check('fulfill-driver by the wrong driver -> 403', r.status, 403);
r = await call('POST', `/api/jobs/${jobId}/fulfill-driver`, { driverId: 'ghuman' });
check('fulfill-driver by the owning driver -> 200 fulfilled', [r.status, r.data.job.fulfilled], [200, true]);
r = await call('POST', `/api/jobs/${jobId}/fulfill`, { fulfilled: false }, { 'X-Admin-PIN': 'test-pin-123' });
check('admin can still un-fulfill after driver marked done', [r.status, r.data.job.fulfilled], [200, false]);
// Cleanup the idempotency test jobs.
r = await call('DELETE', `/api/jobs/${idemId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete idem job', r.status, 200);
r = await call('DELETE', `/api/jobs/${idem2Id}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete idem2 job', r.status, 200);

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

// Open drivers list must NOT include PINs (but User IDs are public, like names).
r = await call('GET', '/api/drivers');
check('open drivers list has no PINs', r.data.drivers.every((d) => d.pin === undefined), true);
check('drivers 17 with test driver', r.data.drivers.length, 17);
check('open list shows test driver username', r.data.drivers.find((d) => d.id === testDriverId).username, null);
// Admin drivers list DOES include PINs.
r = await call('GET', '/api/drivers', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('admin drivers list includes PIN', r.data.drivers.find((d) => d.id === testDriverId).pin, '2468');

// Driver User ID (username) — allotted by Faraz, typed by him, never
// auto-generated. Create with one, duplicate (case-insensitive) rejected,
// bad values rejected, login by User ID works, name login still works.
r = await call('POST', '/api/drivers', { name: 'Second Driver', phone: '', username: 'second.driver', pin: '5555' }, { 'X-Admin-PIN': 'test-pin-123' });
check('create driver with User ID -> 201', [r.status, r.data.driver.username], [201, 'second.driver']);
const secondDriverId = r.data.driver.id;
r = await call('POST', '/api/drivers', { name: 'Third Driver', username: 'SECOND.driver', pin: '5555' }, { 'X-Admin-PIN': 'test-pin-123' });
check('duplicate User ID (case-insensitive) -> 409', r.status, 409);
r = await call('POST', '/api/drivers', { name: 'Fourth Driver', username: 'ab', pin: '5555' }, { 'X-Admin-PIN': 'test-pin-123' });
check('too-short User ID -> 400', r.status, 400);
r = await call('POST', '/api/drivers', { name: 'Fourth Driver', username: 'bad!user', pin: '5555' }, { 'X-Admin-PIN': 'test-pin-123' });
check('bad chars in User ID -> 400', r.status, 400);
r = await call('POST', '/api/drivers/login', { username: 'second.driver', pin: '5555' });
check('login by User ID -> 200', [r.status, r.data.driver.name], [200, 'Second Driver']);
check('login response carries username, no PIN', [r.data.driver.username, r.data.driver.pin], ['second.driver', undefined]);
r = await call('POST', '/api/drivers/login', { username: 'SECOND.DRIVER', pin: '5555' });
check('login User ID case-insensitive', r.status, 200);
r = await call('POST', '/api/drivers/login', { name: 'Second Driver', pin: '5555' });
check('login by name still works (fallback)', r.status, 200);
r = await call('POST', '/api/drivers/login', { username: 'second.driver', pin: '0000' });
check('login User ID wrong PIN -> 401', r.status, 401);
r = await call('PUT', `/api/drivers/${secondDriverId}`, { username: 'second.renamed' }, { 'X-Admin-PIN': 'test-pin-123' });
check('change User ID -> 200', [r.status, r.data.driver.username], [200, 'second.renamed']);
r = await call('POST', '/api/drivers/login', { username: 'second.driver', pin: '5555' });
check('login old User ID after rename -> 401', r.status, 401);
r = await call('POST', '/api/drivers/login', { username: 'second.renamed', pin: '5555' });
check('login new User ID after rename -> 200', r.status, 200);
r = await call('PUT', `/api/drivers/${secondDriverId}`, { username: '' }, { 'X-Admin-PIN': 'test-pin-123' });
check('clear User ID -> null', r.data.driver.username, null);
r = await call('POST', '/api/drivers/login', { name: 'Second Driver', pin: '5555' });
check('login by name after User ID cleared', r.status, 200);
r = await call('DELETE', `/api/drivers/${secondDriverId}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('delete second driver', [r.status, r.data.ok], [200, true]);

// User ID set on the first test driver (PUT, no name change).
r = await call('PUT', `/api/drivers/${testDriverId}`, { username: 'test.driver' }, { 'X-Admin-PIN': 'test-pin-123' });
check('set User ID on existing driver', r.data.driver.username, 'test.driver');
r = await call('POST', '/api/drivers/login', { username: 'test.driver', pin: '2468' });
check('login by User ID on existing driver', r.status, 200);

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

// Driver ↔ admin chat (Contact Us) — one thread per driver, two-way.
// Ghuman (seed driver) sends a message; admin replies; read receipts flip.
const ghuman = (await call('GET', '/api/drivers')).data.drivers.find((d) => d.name === 'Ghuman');
check('seed driver Ghuman exists', !!ghuman, true);
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: 'Hi Faraz, can I start earlier tomorrow?' });
check('driver sends message -> 201', [r.status, r.data.message.senderRole, r.data.message.body], [201, 'driver', 'Hi Faraz, can I start earlier tomorrow?']);
check('driver message starts unread', r.data.message.isRead, false);
const chatMsgId = r.data.message.id;
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: 'Yes, start at 8am.' }, { 'X-Admin-PIN': 'test-pin-123' });
check('admin reply -> 201 sender admin', [r.status, r.data.message.senderRole], [201, 'admin']);
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: 'Thanks, see you at 8.' });
check('driver second message -> 201', r.status, 201);
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: '   ' });
check('blank message -> 400', r.status, 400);
r = await call('POST', '/api/messages', { driverId: 'no-such-driver', body: 'hello' });
check('message to unknown driver -> 404', r.status, 404);
r = await call('GET', `/api/messages?driverId=${ghuman.id}`);
check('driver thread has 3 messages in order', [r.data.messages.length, r.data.messages[0].senderRole, r.data.messages[1].senderRole], [3, 'driver', 'admin']);
r = await call('GET', '/api/messages');
check('threads list without admin PIN -> 401', r.status, 401);
r = await call('GET', '/api/messages', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('threads list has ALL 16 drivers', r.data.threads.length, 16);
const ghumanThread = r.data.threads.find((t) => t.driverId === ghuman.id);
check('Ghuman thread unread 2, 3 messages', [ghumanThread.unreadCount, ghumanThread.messageCount], [2, 3]);
check('total unread is 2', r.data.unreadCount, 2);
const quietThread = r.data.threads.find((t) => t.driverName === 'Shahzaib');
check('driver with no messages shows 0', [quietThread.unreadCount, quietThread.messageCount, quietThread.lastBody], [0, 0, null]);
// Read receipt: admin opens Ghuman's thread -> driver's message is seen.
r = await call('POST', `/api/messages/${ghuman.id}/read`, {}, { 'X-Admin-PIN': 'test-pin-123' });
check('admin marks thread read', [r.status, r.data.ok], [200, true]);
r = await call('GET', `/api/messages?driverId=${ghuman.id}`);
check('driver message now read (View)', r.data.messages[0].isRead, true);
r = await call('GET', '/api/messages', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('unread cleared after admin read', r.data.unreadCount, 0);
// Driver opening Contact Us marks admin replies read (open, no PIN).
r = await call('POST', `/api/messages/${ghuman.id}/read`, {});
check('driver marks admin replies read', r.status, 200);
r = await call('GET', `/api/messages?driverId=${ghuman.id}`);
check('admin reply now read', r.data.messages[1].isRead, true);
// Clean up the 3 test messages via the test DB directly (no delete endpoint).
sqlite.prepare('DELETE FROM messages WHERE driver_id = ?').run(ghuman.id);
r = await call('GET', '/api/messages', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('threads clean after delete', r.data.unreadCount, 0);

// Web Push (Dec 2026) — subscriptions in D1, VAPID key served openly,
// encrypted send on job posts + chat messages. The push service is
// stubbed: requests to push.example.com are captured (never sent), and
// everything else goes to the real fetch.
r = await call('GET', '/api/push/vapid-key');
check('vapid-key without keys -> 503', r.status, 503);
r = await call('GET', '/api/push/vapid-key', undefined, {}, vapidEnv);
check('vapid-key with keys -> 200 public key', [r.status, r.data.publicKey], [200, VAPID_PUBLIC_KEY]);
r = await call('POST', '/api/push/subscribe', { endpoint: SUB_ENDPOINT, keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'driver', driverId: 'no-such-driver' }, {}, vapidEnv);
check('subscribe driver unknown driver -> 404', r.status, 404);
r = await call('POST', '/api/push/subscribe', { endpoint: SUB_ENDPOINT, keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'driver', driverId: ghuman.id });
check('subscribe without keys env still stores (send is what needs keys)', r.status, 200);
r = await call('POST', '/api/push/subscribe', { endpoint: SUB_ENDPOINT, keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'driver', driverId: ghuman.id }, {}, vapidEnv);
check('subscribe driver -> 200 (upsert same endpoint)', r.status, 200);
r = await call('POST', '/api/push/subscribe', { endpoint: 'https://push.example.com/admin-1', keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'admin' }, {}, vapidEnv);
check('subscribe admin without PIN -> 401', r.status, 401);
r = await call('POST', '/api/push/subscribe', { endpoint: 'https://push.example.com/admin-1', keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'admin' }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('subscribe admin with PIN -> 200', r.status, 200);
r = await call('POST', '/api/push/subscribe', { endpoint: 'http://push.example.com/x', keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'driver', driverId: ghuman.id });
check('subscribe non-https endpoint -> 400', r.status, 400);
r = await call('POST', '/api/push/subscribe', { endpoint: SUB_ENDPOINT, keys: { p256dh: SUB_P256DH }, role: 'driver', driverId: ghuman.id });
check('subscribe missing auth key -> 400', r.status, 400);
r = await call('GET', '/api/push/status');
check('push status without PIN -> 401', r.status, 401);
r = await call('GET', '/api/push/status', undefined, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('push status counts', [r.data.drivers, r.data.admins, r.data.total, r.data.vapidConfigured], [1, 1, 2, true]);

// The encrypted send itself: stub the push service, post a job + a
// message with VAPID keys configured, and check a real aes128gcm push
// went out (VAPID auth header, encrypted body) — then a 410 removes
// the dead subscription.
const realFetch = globalThis.fetch;
const pushCalls = [];
let pushStatus = 201;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('https://push.example.com')) {
    pushCalls.push({ url: u, headers: init?.headers || {}, body: init?.body });
    return new Response('ok', { status: pushStatus });
  }
  return realFetch(url, init);
};
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Pushville', pay: 42 }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('post job with VAPID keys -> 201', r.status, 201);
const pushJobId = r.data.job.id;
await sleep(300);
check('job post sent a push to the driver sub', pushCalls.length, 1);
check('push has VAPID auth + aes128gcm encoding', [
  String(pushCalls[0]?.headers?.Authorization || '').startsWith('vapid t='),
  pushCalls[0]?.headers?.['Content-Encoding'],
  pushCalls[0]?.headers?.['Content-Type'],
], [true, 'aes128gcm', 'application/octet-stream']);
check('push body is encrypted bytes (not plain JSON)', typeof pushCalls[0]?.body !== 'string' || !String(pushCalls[0]?.body).includes('Pushville'), true);
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: 'Push test message' }, {}, vapidEnv);
check('driver message with VAPID keys -> 201', r.status, 201);
await sleep(300);
check('driver message pushed to the admin sub', pushCalls.length, 2);
check('second push went to the admin endpoint', pushCalls[1]?.url, 'https://push.example.com/admin-1');
r = await call('POST', '/api/messages', { driverId: ghuman.id, body: 'Admin reply here' }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('admin reply with VAPID keys -> 201', r.status, 201);
await sleep(300);
check('admin reply pushed to the driver sub', pushCalls.length, 3);
check('third push went to the driver endpoint', pushCalls[2]?.url, SUB_ENDPOINT);

// ---- Job-post push: chip-assigned goes ONLY to that driver; manual
// entries never push; assigning an open-board job via Edit notifies
// only the driver it was assigned to. (Faraz, 7 Dec 2026: every posted
// job must reach the drivers.)
const shahzaib = (await call('GET', '/api/drivers')).data.drivers.find((d) => d.name === 'Shahzaib');
check('seed driver Shahzaib exists', !!shahzaib, true);
r = await call('POST', '/api/push/subscribe', { endpoint: 'https://push.example.com/test-sub-2', keys: { p256dh: SUB_P256DH, auth: SUB_AUTH }, role: 'driver', driverId: shahzaib.id }, {}, vapidEnv);
check('second driver sub stored', r.status, 200);
let callsBefore = pushCalls.length;
r = await call('POST', '/api/jobs', { driverId: ghuman.id, date: '2026-12-08', suburb: 'Chipville', pay: 55, status: 'accepted' }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('chip-assigned post -> 201 accepted', [r.status, r.data.job.status, r.data.job.driverId], [201, 'accepted', ghuman.id]);
const chipJobId = r.data.job.id;
await sleep(300);
check('chip-assigned push went ONLY to that driver', [pushCalls.length - callsBefore, pushCalls[pushCalls.length - 1]?.url], [1, SUB_ENDPOINT]);
callsBefore = pushCalls.length;
r = await call('POST', '/api/jobs', { driverId: shahzaib.id, date: '2026-12-08', suburb: 'Manualville', pay: 20, status: 'accepted', source: 'manual' }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('manual entry -> 201 accepted', [r.status, r.data.job.status], [201, 'accepted']);
const manualPushJobId = r.data.job.id;
await sleep(300);
check('manual entry sends no push', pushCalls.length - callsBefore, 0);
// Open-board post reaches BOTH driver subs (all drivers).
callsBefore = pushCalls.length;
r = await call('POST', '/api/jobs', { date: '2026-12-08', suburb: 'Boardville', pay: 33 }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('open-board post -> 201 posted', [r.status, r.data.job.status], [201, 'posted']);
const boardJobId = r.data.job.id;
await sleep(300);
check('open-board push reached all driver subs', pushCalls.length - callsBefore, 2);
// The board endpoint lists it for every driver (unassigned, status posted).
r = await call('GET', '/api/jobs?status=posted');
check('open board lists the posted job', r.data.jobs.some((j) => j.id === boardJobId), true);
r = await call('GET', `/api/jobs?status=accepted&driverId=${ghuman.id}`);
check('posted job is NOT in a driver accepted list', r.data.jobs.some((j) => j.id === boardJobId), false);
// Assign it via Edit (PUT) -> push ONLY to the assigned driver.
callsBefore = pushCalls.length;
r = await call('PUT', `/api/jobs/${boardJobId}`, { driverId: ghuman.id, status: 'accepted' }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('edit-assign -> 200 accepted under Ghuman', [r.status, r.data.job.status, r.data.job.driverId], [200, 'accepted', ghuman.id]);
await sleep(300);
check('edit-assign push went ONLY to that driver', [pushCalls.length - callsBefore, pushCalls[pushCalls.length - 1]?.url], [1, SUB_ENDPOINT]);
// A Sunday job lands in the Monday-start week (auto-sort check).
r = await call('POST', '/api/jobs', { date: '2026-12-13', suburb: 'Sundayville', pay: 15 }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
check('sunday job -> 201, week starts Monday', [r.status, r.data.job.weekStart], [201, '2026-12-07']);
const sundayJobId = r.data.job.id;
r = await call('GET', '/api/jobs?week=2026-12-07');
check('sunday job is in Week Two list', r.data.jobs.some((j) => j.id === sundayJobId), true);
r = await call('GET', '/api/weeks');
check('weeks still Week One + Week Two', r.data.weeks.map((w) => w.label), ['Week One', 'Week Two']);
// Cleanup the new test jobs + the second driver sub.
for (const id of [chipJobId, manualPushJobId, boardJobId, sundayJobId]) {
  await call('DELETE', `/api/jobs/${id}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
}
await call('DELETE', '/api/push/subscribe', { endpoint: 'https://push.example.com/test-sub-2' });
// A 410 from the push service deletes that subscription.
pushStatus = 410;
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'Pushville2', pay: 10 }, { 'X-Admin-PIN': 'test-pin-123' }, vapidEnv);
const pushJob2Id = r.data.job.id;
await sleep(300);
r = await call('GET', '/api/push/status', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('410 dead endpoint removed (driver sub gone, admin stays)', [r.data.drivers, r.data.admins], [0, 1]);
globalThis.fetch = realFetch;
// Without VAPID keys, posting a job still works — push is just skipped.
r = await call('POST', '/api/jobs', { date: '2026-12-07', suburb: 'NoPush', pay: 5 }, { 'X-Admin-PIN': 'test-pin-123' });
check('post job without VAPID keys -> 201, push skipped', r.status, 201);
const noPushJobId = r.data.job.id;
// Cleanup: test jobs + test messages + the admin subscription.
for (const id of [pushJobId, pushJob2Id, noPushJobId]) {
  await call('DELETE', `/api/jobs/${id}`, undefined, { 'X-Admin-PIN': 'test-pin-123' });
}
sqlite.prepare('DELETE FROM messages WHERE driver_id = ?').run(ghuman.id);
await call('DELETE', '/api/push/subscribe', { endpoint: 'https://push.example.com/admin-1' });
r = await call('GET', '/api/push/status', undefined, { 'X-Admin-PIN': 'test-pin-123' });
check('push subscriptions clean after delete', r.data.total, 0);

// ---- Real presence (Online / Offline) ----
// A heartbeat makes the session Online; nobody is Online by default;
// a stale last_seen (older than the 60s window) is Offline; admin
// heartbeats need the PIN. Presence is never faked.
r = await call('GET', '/api/presence');
check('presence empty at start', [r.data.admin, Object.keys(r.data.drivers).length], [false, 0]);
r = await call('POST', '/api/presence', { role: 'driver', driverId: ghuman.id });
check('driver heartbeat -> 200', r.status, 200);
r = await call('GET', '/api/presence');
check('driver online after heartbeat', [r.data.admin, r.data.drivers[ghuman.id]], [false, true]);
r = await call('POST', '/api/presence', { role: 'admin' });
check('admin heartbeat without PIN -> 401', r.status, 401);
r = await call('POST', '/api/presence', { role: 'admin' }, { 'X-Admin-PIN': 'test-pin-123' });
check('admin heartbeat with PIN -> 200', r.status, 200);
r = await call('GET', '/api/presence');
check('admin online after heartbeat', r.data.admin, true);
r = await call('POST', '/api/presence', { role: 'driver', driverId: 'no-such-driver' });
check('heartbeat unknown driver -> 404', r.status, 404);
r = await call('POST', '/api/presence', { role: 'driver' });
check('heartbeat missing driverId -> 400', r.status, 400);
r = await call('POST', '/api/presence', { role: 'nobody' });
check('heartbeat bad role -> 400', r.status, 400);
// Stale heartbeat (older than the 60s window) is Offline, and rows long
// dead (older than 10 min) are pruned on read.
sqlite.prepare("INSERT INTO presence (key, role, last_seen) VALUES ('stale-driver', 'driver', ?)").run(Date.now() - 120000);
sqlite.prepare("INSERT INTO presence (key, role, last_seen) VALUES ('dead-driver', 'driver', ?)").run(Date.now() - 11 * 60 * 1000);
r = await call('GET', '/api/presence');
check('stale heartbeat is Offline', 'stale-driver' in r.data.drivers, false);
check('driver still online alongside stale rows', r.data.drivers[ghuman.id], true);
check('long-dead presence row pruned', sqlite.prepare("SELECT COUNT(*) AS n FROM presence WHERE key = 'dead-driver'").get().n, 0);

// Suburb suggestions (shape only — live Nominatim may be unreachable in test)
r = await call('GET', '/api/suburbs?q=Parramatta');
check('suburbs returns array', Array.isArray(r.data.suggestions), true);
r = await call('GET', '/api/suburbs?q=');
check('empty query -> empty suggestions', r.data.suggestions, []);

console.log(failures === 0 ? '\nWORKER TESTS PASSED: real Worker code, full flow verified.' : `\nWORKER TESTS FAILED: ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
