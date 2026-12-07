// EK415 Driver Jobs API — Cloudflare Worker + D1.
// One shared database for the Admin Portal and Drivers Job Portal.
// (Estimate lives only as a tab inside the Admin panel.)
// Plain Node-style JavaScript, zero dependencies. See API.md for the contract.

const WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen',
  'Nineteen', 'Twenty'];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

const err = (message, status = 400) => json({ error: message }, status);

function cors(res) {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Admin-PIN');
  return res;
}

const now = () => new Date().toISOString();
const toCents = (dollars) => Math.round(dollars * 100);
const toDollars = (cents) => cents / 100;

function isDate(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) && !Number.isNaN(Date.parse(str + 'T00:00:00Z'));
}

function isTime(str) {
  return typeof str === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(str);
}

// Monday of the week containing `dateStr` (YYYY-MM-DD), returned as YYYY-MM-DD.
function mondayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const diff = (d.getUTCDay() + 6) % 7; // days since Monday
  const monday = new Date(d.getTime() - diff * 86400000);
  return monday.toISOString().slice(0, 10);
}

function sundayOf(mondayStr) {
  const d = new Date(mondayStr + 'T00:00:00Z');
  return new Date(d.getTime() + 6 * 86400000).toISOString().slice(0, 10);
}

// "Week One", "Week Two", ... by chronological order of weekStart.
async function weekLabel(db, weekStart) {
  const { results } = await db
    .prepare('SELECT DISTINCT week_start FROM jobs ORDER BY week_start ASC')
    .all();
  const idx = results.findIndex((r) => r.week_start === weekStart);
  const n = idx >= 0 ? idx + 1 : results.length + 1;
  return 'Week ' + (WORDS[n - 1] || String(n));
}

async function weekList(db) {
  const { results } = await db
    .prepare(
      `SELECT week_start,
              COUNT(*) AS job_count,
              COALESCE(SUM(CASE WHEN status = 'accepted' THEN pay_cents ELSE 0 END), 0) AS total_cents
         FROM jobs GROUP BY week_start ORDER BY week_start ASC`
    )
    .all();
  return Promise.all(
    results.map(async (r) => ({
      weekStart: r.week_start,
      weekEnd: sundayOf(r.week_start),
      label: await weekLabel(db, r.week_start),
      jobCount: r.job_count,
      total: toDollars(r.total_cents),
    }))
  );
}

// PINs are stored in plain text in D1 by design: Faraz must be able to SEE
// each driver's PIN in the admin panel and hand it to that driver personally.
// The boundary: driverOut NEVER includes the PIN unless includePin is true,
// and includePin is only ever true for requests carrying a valid X-Admin-PIN.
// Open reads (driver board, login responses) never see a PIN.
// The User ID (username) is NOT secret — it is a public identifier like the
// name, allotted by Faraz — so driverOut always includes it.
function driverOut(row, includePin = false) {
  const out = { id: row.id, name: row.name, username: row.username || null, phone: row.phone, vehicle: row.vehicle, notes: row.notes, homeSuburb: row.home_suburb || null, createdAt: row.created_at };
  if (includePin) out.pin = row.pin || null;
  return out;
}

// Driver User ID rules: 3–40 chars, letters/digits/space/dot/underscore/
// hyphen, must start with a letter or digit. Typed by Faraz himself —
// never auto-generated. Returns an error string, or null when valid.
function usernameError(value) {
  if (typeof value !== 'string') return 'User ID must be text';
  const u = value.trim();
  if (u.length < 3) return 'User ID must be at least 3 characters';
  if (u.length > 40) return 'User ID must be at most 40 characters';
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(u)) return 'User ID may only use letters, numbers, spaces, dots, dashes and underscores';
  return null;
}

// Case-insensitive User ID lookup (the UNIQUE index is exact-value only).
async function findByUsername(db, username) {
  const { results } = await db.prepare('SELECT * FROM drivers').all();
  return results.find((r) => r.username && r.username.trim().toLowerCase() === username.trim().toLowerCase()) || null;
}

function jobOut(row) {
  return {
    id: row.id, driverId: row.driver_id, driverName: row.driver_name,
    date: row.date, time: row.time || null, pickup: row.pickup, dropoff: row.dropoff, suburb: row.suburb,
    details: row.details, pay: toDollars(row.pay_cents),
    status: row.status, paymentStatus: row.payment_status, source: row.source,
    weekStart: row.week_start, createdAt: row.created_at,
    acceptedAt: row.accepted_at, settledAt: row.settled_at,
    // Fulfillment: true only when Faraz marked the job fulfilled in the
    // Admin Jobs tab. Default false ("Job not fulfilled") — the driver
    // always sees one of the two states, never a blank. Independent of
    // pay / owed / paid and of the estimate totals.
    fulfilled: row.fulfilled === 1,
  };
}

// Driver ↔ admin chat message. senderRole 'driver' | 'admin'. isRead is a
// boolean in the API: a message counts as read once the other side opened
// the thread (admin reads driver messages, driver reads admin replies).
function messageOut(row) {
  return {
    id: row.id, driverId: row.driver_id, senderRole: row.sender_role,
    body: row.body, createdAt: row.created_at, isRead: row.is_read === 1,
  };
}

// ---- Automatic "I accept this job" chat message (Faraz, 7 Dec 2026) ----
// When a driver accepts a job from the open board, the Worker posts one
// message into that driver's chat thread (sender_role 'driver'), so it
// appears INSIDE the in-app chat box on both sides — Admin sees it in
// that driver's thread, the driver sees it in Contact Us — with the job
// details. The Admin Messages unread badge and the "tun" ding fire off
// the normal 15s poll (the row is a plain unread driver message), and
// the accept push already notifies Faraz's phone, so no second push is
// fired for the message — one acceptance, one message, one push.
// Date/time/money formats mirror frontend lib.js (fmtDate / fmtTime12 /
// fmtMoney) so the message reads exactly like the rest of the app.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDateLong(iso) { // YYYY-MM-DD -> "Mon 7 Dec 2026"
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return iso;
  return `${WEEKDAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}
function fmtTime12b(hhmm) { // "HH:MM" (24h) -> "06:30 AM"
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}
function fmtMoneyB(n) { // $65 / $62.99 — whole dollars without cents
  const num = Number(n) || 0;
  return '$' + (Number.isInteger(num) ? String(num) : num.toFixed(2));
}
function acceptMessageBody(job) {
  const lines = ['I accept this job'];
  const route = [job.pickup, job.dropoff].filter(Boolean).join(' → ');
  if (route) lines.push(route);
  lines.push(`Suburb: ${job.suburb}`);
  lines.push(`Date: ${fmtDateLong(job.date)}`);
  if (job.time) lines.push(`Time: ${fmtTime12b(job.time)}`);
  lines.push(`Pay: ${fmtMoneyB(job.pay)}`);
  return lines.join('\n');
}

// Open job board (Dec 2026): a posted job has NO driver yet (driver_id NULL).
// Any driver picks their name in the Drivers Portal and accepts it —
// accept sets driver_id and moves the job to accepted.
const JOB_SELECT = `SELECT j.*, d.name AS driver_name FROM jobs j LEFT JOIN drivers d ON d.id = j.driver_id`;

// Admin writes need the PIN. Fails closed when ADMIN_PIN is not configured.
function requireAdmin(request, env) {
  if (!env.ADMIN_PIN) return err('Admin PIN is not configured on the server', 503);
  const pin = request.headers.get('X-Admin-PIN');
  if (!pin || pin !== env.ADMIN_PIN) return err('Wrong or missing admin PIN', 401);
  return null;
}

// Non-throwing version of the admin check: true only when the request
// carries the correct admin PIN. Used for conditional data — driver PINs
// are included in a read only for a verified admin request.
function isAdmin(request, env) {
  if (!env.ADMIN_PIN) return false;
  const pin = request.headers.get('X-Admin-PIN');
  return !!pin && pin === env.ADMIN_PIN;
}

// ---- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID), zero dependencies ----
// Push subscriptions live in D1 (push_subscriptions). The VAPID keys live
// in Worker secrets: VAPID_PUBLIC_KEY = base64url of the 65-byte
// uncompressed P-256 point, VAPID_PRIVATE_KEY = base64url of the 32-byte
// scalar. The private key is never logged or returned. Push is best-effort:
// a failed send never fails the API call that triggered it, and a dead
// endpoint (404/410 from the push service) deletes its subscription.
const concatBytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
};
const b64urlEncode = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlDecode = (str) => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, dataBytes));
}
async function hkdfExpand(prk, info, len) {
  let t = new Uint8Array(0);
  let out = new Uint8Array(0);
  for (let i = 1; out.length < len; i++) {
    const input = concatBytes(t, info, new Uint8Array([i]));
    t = await hmacSha256(prk, input);
    out = concatBytes(out, t);
  }
  return out.slice(0, len);
}

// Send one encrypted push message. Returns { status } or { skipped: true }
// when push is not configured or the subscription is malformed.
async function sendWebPush(env, sub, payload) {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return { skipped: true };
  const endpoint = sub.endpoint;
  const clientPub = b64urlDecode(sub.p256dh);
  const auth = b64urlDecode(sub.auth);
  if (clientPub.length !== 65 || auth.length < 16) return { skipped: true };
  const enc = new TextEncoder();
  // Ephemeral ECDH keypair; shared secret with the subscriber's key.
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const clientPubKey = await crypto.subtle.importKey('raw', clientPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: clientPubKey }, eph.privateKey, 256));
  // RFC 8291: PRK = HKDF-Extract(auth, shared); IKM = Expand(PRK, key_info);
  // CEK/nonce = Expand(IKM, content-encoding infos).
  const prk = await hmacSha256(auth, shared);
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), clientPub, ephPubRaw);
  const ikm = await hkdfExpand(prk, keyInfo, 32);
  const cek = await hkdfExpand(ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  // Plaintext = JSON payload + 0x02 delimiter (no extra padding needed).
  const payloadBytes = enc.encode(JSON.stringify(payload));
  const plain = new Uint8Array(payloadBytes.length + 1);
  plain.set(payloadBytes);
  plain[payloadBytes.length] = 0x02;
  const cekKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cekKey, plain));
  // Header: salt(16) + record size 4096(4) + key length 65(1) + ephemeral key(65).
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const body = concatBytes(salt, new Uint8Array([0, 0, 0x10, 0]), new Uint8Array([65]), ephPubRaw, cipher);
  // VAPID JWT (RFC 8292): ES256 over header.claims, aud = push service origin.
  const pubBytes = b64urlDecode(publicKey);
  const vapidKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: b64urlEncode(pubBytes.slice(1, 33)), y: b64urlEncode(pubBytes.slice(33, 65)), d: privateKey },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const nowSec = Math.floor(Date.now() / 1000);
  const jwtHead = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const jwtBody = b64urlEncode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: 'mailto:ek415@ek415-driver-jobs.pages.dev',
  })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapidKey, enc.encode(jwtHead + '.' + jwtBody)));
  const jwt = jwtHead + '.' + jwtBody + '.' + b64urlEncode(sig);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      TTL: '86400',
      Authorization: `vapid t=${jwt}, k=${publicKey}`,
    },
    body,
  });
  return { status: res.status };
}

// Fan out a push notification to stored subscriptions. role 'driver' =
// every driver (or one driverId); role 'admin' = Faraz's admin devices.
// Best-effort: never throws, never fails the caller's request.
async function notifyPush(env, { role, driverId = null, title, body, url, tag }) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
  try {
    let rows;
    if (driverId) {
      rows = (await env.DB.prepare('SELECT * FROM push_subscriptions WHERE role = ? AND driver_id = ?').bind(role, driverId).all()).results;
    } else {
      rows = (await env.DB.prepare('SELECT * FROM push_subscriptions WHERE role = ?').bind(role).all()).results;
    }
    await Promise.allSettled(rows.map(async (sub) => {
      try {
        const r = await sendWebPush(env, sub, { title, body, url, tag });
        // Dead endpoint: the browser uninstalled / revoked — drop it so
        // later sends do not keep failing.
        if (r.status === 404 || r.status === 410) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run();
        }
      } catch {
        // One dead endpoint must not break the rest.
      }
    }));
  } catch {
    // Push is best-effort; the API call itself already succeeded.
  }
}

// Fire a push without blocking the response. Uses ctx.waitUntil when the
// Worker runtime offers it; otherwise the send runs in the background.
function firePush(env, ctx, args) {
  const p = notifyPush(env, args);
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
  else p.catch(() => {});
}

async function readBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

async function route(request, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split('/').filter(Boolean); // e.g. ['api','jobs','j001','accept']
  const method = request.method;

  if (seg[0] !== 'api') return err('Not found', 404);
  if (method === 'OPTIONS') return new Response(null, { status: 204 });

  // ---- Health -------------------------------------------------------------
  if (seg[1] === 'health' && method === 'GET') {
    return json({ ok: true, db: 'd1', time: now() });
  }

  // ---- Drivers ------------------------------------------------------------
  if (seg[1] === 'drivers' && seg.length === 2) {
    if (method === 'GET') {
      // PINs are included ONLY when the request carries a valid admin PIN.
      // Open reads (driver board) never see a PIN.
      const admin = isAdmin(request, env);
      const { results } = await db.prepare('SELECT * FROM drivers ORDER BY created_at ASC, name ASC').all();
      return json({ drivers: results.map((r) => driverOut(r, admin)) });
    }
    if (method === 'POST') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const body = await readBody(request);
      if (!body || typeof body.name !== 'string' || !body.name.trim()) return err('Driver name is required');
      const pin = typeof body.pin === 'string' && body.pin.trim() ? body.pin.trim() : null;
      // User ID: typed by Faraz in Add Driver. Optional at creation — a
      // driver without one logs in with name + PIN until Faraz sets it.
      let username = null;
      if (typeof body.username === 'string' && body.username.trim()) {
        const bad = usernameError(body.username);
        if (bad) return err(bad);
        username = body.username.trim();
        if (await findByUsername(db, username)) return err('That User ID is already used by another driver', 409);
      }
      const id = crypto.randomUUID();
      // Home suburb: the driver's home base, picked in Add Driver (with
      // quick-pick chips). Optional, free text, max 80 chars.
      const homeSuburb = typeof body.homeSuburb === 'string' && body.homeSuburb.trim()
        ? body.homeSuburb.trim().slice(0, 80)
        : null;
      await db.prepare(
        'INSERT INTO drivers (id, name, username, phone, vehicle, notes, home_suburb, created_at, pin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, body.name.trim(), username, String(body.phone || ''), String(body.vehicle || ''), String(body.notes || ''), homeSuburb, now(), pin).run();
      const row = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first();
      return json({ driver: driverOut(row, true) }, 201);
    }
  }

  // ---- Driver login (User ID + personal PIN) ------------------------------
  // Open endpoint, no admin PIN. Faraz sets each driver's User ID and PIN
  // in the Admin Drivers tab and gives them to that driver personally.
  // The driver signs in with the User ID Faraz allotted; a driver with no
  // User ID set yet can still sign in with their NAME + PIN, so nobody is
  // locked out while Faraz rolls the User IDs out. A driver with no PIN
  // set yet cannot log in — they are told to ask Faraz for their login PIN.
  if (seg[1] === 'drivers' && seg.length === 3 && seg[2] === 'login' && method === 'POST') {
    const body = await readBody(request);
    if (!body) return err('Invalid JSON body');
    const ident = typeof body.username === 'string' ? body.username.trim()
      : typeof body.userId === 'string' ? body.userId.trim()
      : typeof body.name === 'string' ? body.name.trim() : '';
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (!ident) return err('User ID is required');
    if (!pin) return err('PIN is required');
    const { results } = await db.prepare('SELECT * FROM drivers').all();
    // Try the User ID first; fall back to the name, so drivers without a
    // User ID yet can still sign in with their name + PIN.
    let driver = results.find((r) => r.username && r.username.trim().toLowerCase() === ident.toLowerCase());
    if (!driver) driver = results.find((r) => r.name.trim().toLowerCase() === ident.toLowerCase());
    if (!driver) return err('No driver with that User ID — ask Faraz to check your User ID', 401);
    if (!driver.pin) return err('No login PIN set for this driver yet — ask Faraz for your login PIN', 401);
    if (driver.pin !== pin) return err('Wrong PIN — check the PIN Faraz gave you', 401);
    return json({ driver: driverOut(driver) });
  }

  if (seg[1] === 'drivers' && seg.length === 3) {
    const id = seg[2];
    if (method === 'PUT') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const body = await readBody(request);
      if (!body) return err('Invalid JSON body');
      const row = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first();
      if (!row) return err('Driver not found', 404);
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : row.name;
      // PIN: absent = keep the current PIN; non-empty string = set it;
      // empty string = clear it (driver can no longer log in until a new
      // PIN is set). Only the admin panel ever sends this.
      const nextPin = body.pin === undefined
        ? row.pin
        : (typeof body.pin === 'string' && body.pin.trim() ? body.pin.trim() : null);
      // User ID: absent = keep; empty string = clear it (driver falls back
      // to name + PIN login); otherwise validate and check no other driver
      // already uses it (case-insensitive).
      let nextUsername = row.username || null;
      if (body.username !== undefined) {
        if (typeof body.username === 'string' && body.username.trim()) {
          const bad = usernameError(body.username);
          if (bad) return err(bad);
          const clash = await findByUsername(db, body.username.trim());
          if (clash && clash.id !== id) return err('That User ID is already used by another driver', 409);
          nextUsername = body.username.trim();
        } else if (typeof body.username === 'string') {
          nextUsername = null;
        }
      }
      // Home suburb: absent = keep; empty string = clear; otherwise store
      // the trimmed value (max 80 chars).
      const nextHomeSuburb = body.homeSuburb === undefined
        ? row.home_suburb || null
        : (typeof body.homeSuburb === 'string' && body.homeSuburb.trim() ? body.homeSuburb.trim().slice(0, 80) : null);
      await db.prepare(
        'UPDATE drivers SET name = ?, username = ?, phone = ?, vehicle = ?, notes = ?, home_suburb = ?, pin = ? WHERE id = ?'
      ).bind(name, nextUsername,
        typeof body.phone === 'string' ? body.phone : row.phone,
        typeof body.vehicle === 'string' ? body.vehicle : row.vehicle,
        typeof body.notes === 'string' ? body.notes : row.notes, nextHomeSuburb, nextPin, id).run();
      const updated = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first();
      return json({ driver: driverOut(updated, true) });
    }
    if (method === 'DELETE') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const { results } = await db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE driver_id = ?').bind(id).all();
      if (results[0].n > 0) return err('Driver still has jobs — delete or reassign them first', 400);
      await db.prepare('DELETE FROM drivers WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // ---- Settle a driver's balance ------------------------------------------
  if (seg[1] === 'drivers' && seg.length === 4 && seg[3] === 'settle' && method === 'POST') {
    const auth = requireAdmin(request, env);
    if (auth) return auth;
    const driverId = seg[2];
    const driver = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(driverId).first();
    if (!driver) return err('Driver not found', 404);
    const owed = await db.prepare(
      `SELECT COALESCE(SUM(pay_cents), 0) AS total_cents, COUNT(*) AS n FROM jobs
        WHERE driver_id = ? AND status = 'accepted' AND payment_status = 'owed'`
    ).bind(driverId).first();
    const settledAt = now();
    await db.prepare(
      `UPDATE jobs SET payment_status = 'paid', settled_at = ?
        WHERE driver_id = ? AND status = 'accepted' AND payment_status = 'owed'`
    ).bind(settledAt, driverId).run();
    return json({ driverId, settledCount: owed.n, settledTotal: toDollars(owed.total_cents) });
  }

  // ---- Web Push subscriptions ---------------------------------------------
  // Phones get a real notification even when the portal is closed:
  // POST /api/push/subscribe stores the browser's push subscription
  // (endpoint + keys) in D1, keyed by role. Drivers subscribe as role
  // 'driver' with their driverId; Faraz subscribes as role 'admin' (PIN
  // required — his admin devices only). The public VAPID key is served
  // openly so the browser can subscribe; the private key never leaves
  // the Worker secrets. iPhone reality: iOS Safari only delivers web
  // push to a PWA installed via Add to Home Screen (iOS 16.4+) — the
  // portal tells iPhone users that in the UI; Android/Chrome works
  // straight from the browser.
  if (seg[1] === 'push') {
    // GET /api/push/vapid-key — the public key the browser subscribes with.
    if (seg[2] === 'vapid-key' && method === 'GET') {
      if (!env.VAPID_PUBLIC_KEY) return err('Push notifications are not set up yet', 503);
      return json({ publicKey: env.VAPID_PUBLIC_KEY });
    }
    // POST /api/push/subscribe — store a subscription.
    // { endpoint, keys: { p256dh, auth }, role: 'driver'|'admin', driverId? }
    if (seg[2] === 'subscribe' && method === 'POST') {
      const body = await readBody(request);
      if (!body) return err('Invalid JSON body');
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
      const p256dh = body.keys && typeof body.keys.p256dh === 'string' ? body.keys.p256dh : '';
      const auth = body.keys && typeof body.keys.auth === 'string' ? body.keys.auth : '';
      const role = body.role;
      if (!endpoint.startsWith('https://')) return err('endpoint must be an https URL');
      if (!p256dh || !auth) return err('p256dh and auth keys are required');
      if (role !== 'driver' && role !== 'admin') return err('role must be "driver" or "admin"');
      let driverId = null;
      if (role === 'driver') {
        driverId = typeof body.driverId === 'string' ? body.driverId : '';
        if (!driverId) return err('driverId is required for a driver subscription');
        const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(driverId).first();
        if (!driver) return err('Driver not found', 404);
      } else {
        const authz = requireAdmin(request, env);
        if (authz) return authz;
      }
      const id = crypto.randomUUID();
      await db.prepare(
        `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, role, driver_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
           role = excluded.role, driver_id = excluded.driver_id, created_at = excluded.created_at`
      ).bind(id, endpoint, p256dh, auth, role, driverId, now()).run();
      return json({ ok: true });
    }
    // DELETE /api/push/subscribe — remove a subscription ({ endpoint }).
    // Open: the endpoint URL itself is the credential — only the device
    // that owns it can unsubscribe it.
    if (seg[2] === 'subscribe' && method === 'DELETE') {
      const body = await readBody(request);
      if (!body || typeof body.endpoint !== 'string' || !body.endpoint) return err('endpoint is required');
      await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(body.endpoint).run();
      return json({ ok: true });
    }
    // GET /api/push/status — admin-only: how many devices are subscribed.
    if (seg[2] === 'status' && method === 'GET') {
      const authz = requireAdmin(request, env);
      if (authz) return authz;
      const { results } = await db.prepare(
        'SELECT role, COUNT(*) AS n FROM push_subscriptions GROUP BY role'
      ).all();
      const counts = { drivers: 0, admins: 0 };
      for (const r of results) {
        if (r.role === 'driver') counts.drivers = r.n;
        if (r.role === 'admin') counts.admins = r.n;
      }
      return json({ ...counts, total: counts.drivers + counts.admins, vapidConfigured: !!env.VAPID_PUBLIC_KEY });
    }
    // POST /api/push/test — admin-only: send a test push to Faraz's own
    // admin devices, so he can prove his phone receives pushes (tap
    // "Send test notification" in the Admin profile menu).
    if (seg[2] === 'test' && method === 'POST') {
      const authz = requireAdmin(request, env);
      if (authz) return authz;
      firePush(env, ctx, { role: 'admin', title: 'EK415 test notification', body: 'If you can see this, phone notifications are working.', url: '/admin', tag: 'ek415-test' });
      return json({ ok: true });
    }
  }

  // ---- Presence (real Online / Offline) -------------------------------------
  // Faraz's rule: only a person who is ACTUALLY connected (app open and
  // polling) may show "Online"; everyone else shows "Offline". The app
  // heartbeats every 15s while open (piggybacked on the existing polls);
  // the Worker records last_seen in D1. Online = last_seen within 60s.
  // No presence row is ever faked: a person with no fresh heartbeat is
  // Offline, full stop. Rows long dead are pruned on read so the table
  // stays tiny.
  const PRESENCE_WINDOW_MS = 60000
  if (seg[1] === 'presence') {
    // POST /api/presence — heartbeat. { role: 'driver'|'admin', driverId? }
    // Admin heartbeats need the PIN (only Faraz's panel may claim admin is
    // online); a driver heartbeat needs a real driver id.
    if (method === 'POST') {
      const body = await readBody(request)
      if (!body) return err('Invalid JSON body')
      const role = body.role
      if (role !== 'driver' && role !== 'admin') return err('role must be "driver" or "admin"')
      let key = null
      if (role === 'admin') {
        const authz = requireAdmin(request, env)
        if (authz) return authz
        key = 'admin'
      } else {
        const driverId = typeof body.driverId === 'string' ? body.driverId : ''
        if (!driverId) return err('driverId is required for a driver heartbeat')
        const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(driverId).first()
        if (!driver) return err('Driver not found', 404)
        key = driverId
      }
      await db.prepare(
        `INSERT INTO presence (key, role, last_seen) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET last_seen = excluded.last_seen, role = excluded.role`
      ).bind(key, role, Date.now()).run()
      return json({ ok: true })
    }
    // GET /api/presence — who is online right now. Open read (only
    // booleans are returned, never timestamps or session details).
    if (method === 'GET') {
      const cutoff = Date.now() - PRESENCE_WINDOW_MS
      await db.prepare('DELETE FROM presence WHERE last_seen < ?').bind(Date.now() - 10 * 60 * 1000).run()
      const { results } = await db.prepare('SELECT key, role FROM presence WHERE last_seen >= ?').bind(cutoff).all()
      const drivers = {}
      let admin = false
      for (const r of results) {
        if (r.role === 'admin') admin = true
        else drivers[r.key] = true
      }
      return json({ admin, drivers })
    }
  }

  // ---- Driver ↔ admin chat (Contact Us) -----------------------------------
  // One thread per driver. The driver sends from the Drivers tab (Contact
  // Us); Faraz replies from the Admin panel's Inbox tab. Both sides see the
  // full conversation. The sender is decided by the request: a valid admin
  // PIN sends as 'admin', anything else sends as 'driver'. No chat between
  // drivers — a driver only ever sees their own thread.
  if (seg[1] === 'messages') {
    // POST /api/messages — send a message in a driver's thread.
    if (seg.length === 2 && method === 'POST') {
      const body = await readBody(request);
      if (!body) return err('Invalid JSON body');
      const driverId = typeof body.driverId === 'string' ? body.driverId : '';
      const text = typeof body.body === 'string' ? body.body.trim()
        : typeof body.message === 'string' ? body.message.trim() : '';
      if (!driverId) return err('Driver is required — log in first');
      if (!text) return err('Write a message first');
      if (text.length > 2000) return err('Message is too long (max 2000 characters)');
      const driver = await db.prepare('SELECT id, name FROM drivers WHERE id = ?').bind(driverId).first();
      if (!driver) return err('Driver not found', 404);
      const senderRole = isAdmin(request, env) ? 'admin' : 'driver';
      const id = crypto.randomUUID();
      await db.prepare(
        'INSERT INTO messages (id, driver_id, sender_role, body, created_at, is_read) VALUES (?, ?, ?, ?, ?, 0)'
      ).bind(id, driver.id, senderRole, text, now()).run();
      const row = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(id).first();
      // Push: a driver message pops up on Faraz's phone; an admin reply
      // pops up on that driver's phone — even with the portal closed.
      // The in-app banner + "tun" cover the open-panel case.
      const preview = text.length > 120 ? text.slice(0, 120) + '…' : text;
      if (senderRole === 'driver') {
        firePush(env, ctx, { role: 'admin', title: `New message from ${driver.name}`, body: preview, url: '/admin', tag: `ek415-msg-${driver.id}` });
      } else {
        firePush(env, ctx, { role: 'driver', driverId: driver.id, title: 'New message from Faraz', body: preview, url: '/driver', tag: `ek415-msg-${driver.id}` });
      }
      return json({ message: messageOut(row) }, 201);
    }
    // GET /api/messages?driverId=... — one driver's thread, oldest first.
    // Open for the driver; admin (PIN) can read any thread.
    // GET /api/messages (no driverId) — admin-only: ALL drivers with their
    // chat stats (last message, unread count) for the Messages section.
    if (seg.length === 2 && method === 'GET') {
      const driverId = url.searchParams.get('driverId');
      if (driverId) {
        const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(driverId).first();
        if (!driver) return err('Driver not found', 404);
        const { results } = await db.prepare(
          'SELECT * FROM messages WHERE driver_id = ? ORDER BY created_at ASC, rowid ASC'
        ).bind(driverId).all();
        return json({ messages: results.map(messageOut) });
      }
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      // The Messages section lists ALL drivers — not just ones who messaged.
      // Drivers with unread messages carry the notification (unreadCount);
      // drivers with no messages yet show lastBody null and messageCount 0.
      const { results } = await db.prepare(
        `SELECT d.id AS driverId, d.name AS driverName,
           (SELECT body FROM messages WHERE driver_id = d.id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS lastBody,
           (SELECT created_at FROM messages WHERE driver_id = d.id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS lastAt,
           COALESCE(SUM(CASE WHEN m.sender_role = 'driver' AND m.is_read = 0 THEN 1 ELSE 0 END), 0) AS unreadCount,
           COUNT(m.id) AS messageCount
         FROM drivers d LEFT JOIN messages m ON m.driver_id = d.id
         GROUP BY d.id, d.name ORDER BY lastAt DESC, d.name ASC`
      ).all();
      const unreadTotal = results.reduce((n, t) => n + (t.unreadCount || 0), 0);
      return json({ threads: results, unreadCount: unreadTotal });
    }
    // POST /api/messages/:driverId/read — mark a thread read.
    // With an admin PIN it marks the DRIVER's messages read (Faraz read
    // them); without one it marks the ADMIN's replies read (the driver read
    // them). Marking read never leaks a message — it only flips the flag.
    if (seg.length === 4 && seg[3] === 'read' && method === 'POST') {
      const driverId = seg[2];
      const role = isAdmin(request, env) ? 'driver' : 'admin';
      await db.prepare(
        'UPDATE messages SET is_read = 1 WHERE driver_id = ? AND sender_role = ? AND is_read = 0'
      ).bind(driverId, role).run();
      return json({ ok: true });
    }
  }

  // ---- Jobs: list / create -------------------------------------------------
  if (seg[1] === 'jobs' && seg.length === 2) {
    if (method === 'GET') {
      const week = url.searchParams.get('week');
      const status = url.searchParams.get('status');
      const driverId = url.searchParams.get('driverId');
      let sql = JOB_SELECT;
      const conds = [];
      const params = [];
      if (week) { conds.push('j.week_start = ?'); params.push(week); }
      if (status === 'posted' || status === 'accepted') { conds.push('j.status = ?'); params.push(status); }
      if (driverId) { conds.push('j.driver_id = ?'); params.push(driverId); }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
      sql += ' ORDER BY j.date ASC, j.created_at ASC, j.id ASC';
      const { results } = await db.prepare(sql).bind(...params).all();
      return json({ jobs: results.map(jobOut) });
    }
    if (method === 'POST') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const body = await readBody(request);
      if (!body) return err('Invalid JSON body');
      // Idempotency: a retried create (same clientKey) returns the job
      // that was already created instead of inserting a duplicate. The
      // frontend generates one UUID per form submission and retries the
      // POST once on a network error; the key is what makes that retry
      // safe. A missing key just means "no dedup" (old clients, seed).
      const clientKey = typeof body.clientKey === 'string' && body.clientKey.trim() ? body.clientKey.trim() : null;
      if (clientKey) {
        const existing = await db.prepare(JOB_SELECT + ' WHERE j.client_key = ?').bind(clientKey).first();
        if (existing) return json({ job: jobOut(existing) }, 200);
      }
      // Open board: driverId is optional — a posted job starts unassigned.
      const driverId = body.driverId || null;
      if (!isDate(body.date)) return err('date must be YYYY-MM-DD');
      if (typeof body.suburb !== 'string' || !body.suburb.trim()) return err('suburb is required');
      const pay = Number(body.pay);
      if (!Number.isFinite(pay) || pay < 0) return err('pay must be a number >= 0');
      const time = body.time ? String(body.time) : null;
      if (time && !isTime(time)) return err('time must be HH:MM (24-hour)');
      const status = body.status === 'accepted' ? 'accepted' : 'posted';
      if (status === 'accepted' && !driverId) return err('An accepted job needs a driver');
      if (driverId) {
        const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(driverId).first();
        if (!driver) return err('Driver not found', 404);
      }
      const source = body.source === 'manual' ? 'manual' : 'admin';
      const id = crypto.randomUUID();
      const ts = now();
      try {
        await db.prepare(
          `INSERT INTO jobs (id, driver_id, date, time, pickup, dropoff, suburb, details, pay_cents,
            status, payment_status, source, week_start, created_at, accepted_at, client_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'owed', ?, ?, ?, ?, ?)`
        ).bind(id, driverId, body.date, time, String(body.pickup || ''), String(body.dropoff || ''),
          body.suburb.trim(), String(body.details || ''), toCents(pay), status, source,
          mondayOf(body.date), ts, status === 'accepted' ? ts : null, clientKey).run();
      } catch (e) {
        // A concurrent identical create may have won the race: the UNIQUE
        // index on client_key rejects the second insert. Return the job
        // that already exists instead of failing.
        if (clientKey) {
          const existing = await db.prepare(JOB_SELECT + ' WHERE j.client_key = ?').bind(clientKey).first();
          if (existing) return json({ job: jobOut(existing) }, 200);
        }
        throw e;
      }
      const row = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(id).first();
      const job = jobOut(row);
      // Push (Faraz, 7 Dec 2026): EVERY posted job notifies drivers.
      // Best-effort (firePush never throws), so a push failure can never
      // fail the post itself.
      // - Open board (status 'posted', no driver): ALL subscribed driver
      //   devices — "New job posted: <suburb> — $<pay> · <route>".
      // - Chip-assigned (status 'accepted', driverId, source 'admin'):
      //   ONLY that driver's devices get it, same message.
      // - Manual Estimate entries (source 'manual') are already-done
      //   work — no push for them.
      const route = [job.pickup, job.dropoff].filter(Boolean).join(' → ');
      const pushBody = `${job.suburb} — $${job.pay}${route ? ` · ${route}` : ''}`;
      if (job.status === 'posted') {
        firePush(env, ctx, { role: 'driver', title: 'New job posted', body: pushBody, url: '/driver', tag: `ek415-job-${job.id}` });
      } else if (job.status === 'accepted' && job.driverId && source === 'admin') {
        firePush(env, ctx, { role: 'driver', driverId: job.driverId, title: 'New job posted', body: pushBody, url: '/driver', tag: `ek415-job-${job.id}` });
      }
      return json({ job }, 201);
    }
  }

  // ---- Jobs: single job ----------------------------------------------------
  if (seg[1] === 'jobs' && seg.length === 3) {
    const id = seg[2];
    if (method === 'PUT') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const body = await readBody(request);
      if (!body) return err('Invalid JSON body');
      const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
      if (!row) return err('Job not found', 404);
      // driverId: undefined = keep, null = unassign, id = assign. Accepted
      // jobs must always have a driver.
      const nextDriverId = body.driverId === undefined ? row.driver_id : (body.driverId || null);
      if (nextDriverId) {
        const d = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(nextDriverId).first();
        if (!d) return err('Driver not found', 404);
      }
      if (body.date && !isDate(body.date)) return err('date must be YYYY-MM-DD');
      if (body.pay !== undefined) {
        const pay = Number(body.pay);
        if (!Number.isFinite(pay) || pay < 0) return err('pay must be a number >= 0');
      }
      if (body.suburb !== undefined && (typeof body.suburb !== 'string' || !body.suburb.trim())) {
        return err('suburb must not be empty');
      }
      const nextStatus = body.status === 'posted' || body.status === 'accepted' ? body.status : row.status;
      if (nextStatus === 'accepted' && !nextDriverId) return err('An accepted job needs a driver');
      const nextTime = body.time === undefined ? row.time : (body.time ? String(body.time) : null);
      if (nextTime && !isTime(nextTime)) return err('time must be HH:MM (24-hour)');
      const next = {
        driver_id: nextDriverId,
        date: body.date || row.date,
        time: nextTime,
        pickup: typeof body.pickup === 'string' ? body.pickup : row.pickup,
        dropoff: typeof body.dropoff === 'string' ? body.dropoff : row.dropoff,
        suburb: typeof body.suburb === 'string' ? body.suburb.trim() : row.suburb,
        details: typeof body.details === 'string' ? body.details : row.details,
        pay_cents: body.pay !== undefined ? toCents(Number(body.pay)) : row.pay_cents,
        status: nextStatus,
        payment_status: body.paymentStatus === 'owed' || body.paymentStatus === 'paid' ? body.paymentStatus : row.payment_status,
      };
      const acceptedAt = next.status === 'accepted' ? (row.accepted_at || now()) : row.accepted_at;
      await db.prepare(
        `UPDATE jobs SET driver_id = ?, date = ?, time = ?, pickup = ?, dropoff = ?, suburb = ?, details = ?,
          pay_cents = ?, status = ?, payment_status = ?, week_start = ?, accepted_at = ? WHERE id = ?`
      ).bind(next.driver_id, next.date, next.time, next.pickup, next.dropoff, next.suburb, next.details,
        next.pay_cents, next.status, next.payment_status, mondayOf(next.date), acceptedAt, id).run();
      const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(id).first();
      const updatedJob = jobOut(updated);
      // Assign via Edit: a job that was on the open board and just got a
      // driver notifies ONLY that driver (same message as a chip post).
      if (row.status === 'posted' && updatedJob.status === 'accepted' && updatedJob.driverId) {
        const route = [updatedJob.pickup, updatedJob.dropoff].filter(Boolean).join(' → ');
        firePush(env, ctx, {
          role: 'driver',
          driverId: updatedJob.driverId,
          title: 'New job posted',
          body: `${updatedJob.suburb} — $${updatedJob.pay}${route ? ` · ${route}` : ''}`,
          url: '/driver',
          tag: `ek415-job-${updatedJob.id}`,
        });
      }
      return json({ job: updatedJob });
    }
    if (method === 'DELETE') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      await db.prepare('DELETE FROM jobs WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // ---- Job: accept (driver) / payment --------------------------------------
  // Open board: the driver picks their name in the Driver Portal and sends
  // { driverId }. Accept assigns the job to that driver and marks it accepted.
  if (seg[1] === 'jobs' && seg.length === 4 && seg[3] === 'accept' && method === 'POST') {
    const body = await readBody(request);
    const driverId = body && body.driverId ? String(body.driverId) : null;
    if (!driverId) return err('driverId is required — pick your name first');
    const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(driverId).first();
    if (!driver) return err('Driver not found', 400);
    const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
    if (!row) return err('Job not found', 404);
    if (row.status === 'accepted') return err('Job is already accepted', 409);
    const ts = now();
    // Conditional update: only a still-posted job can be taken. Two
    // drivers tapping Accept at the same instant cannot both win — the
    // second update changes 0 rows and gets the 409 below. This is also
    // what makes the auto chat message exactly-once: it is inserted
    // only when this update actually took the job.
    const took = await db.prepare(
      "UPDATE jobs SET driver_id = ?, status = 'accepted', accepted_at = ? WHERE id = ? AND status = 'posted'"
    ).bind(driverId, ts, seg[2]).run();
    if (!took.meta || took.meta.changes === 0) {
      const again = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
      if (!again) return err('Job not found', 404);
      return err('Job is already accepted', 409);
    }
    const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(seg[2]).first();
    const acceptedJob = jobOut(updated);
    // Auto chat message (Faraz, 7 Dec 2026): the acceptance lands IN the
    // driver's chat thread as a message from the driver — "I accept this
    // job" + the job details — so Admin sees it right in the chat box.
    // A plain unread driver message, so the Messages badge and the "tun"
    // ding fire through the normal poll; the driver sees it in Contact
    // Us too. No extra push here: the "Job accepted" push below already
    // notifies Faraz's phone for this acceptance.
    await db.prepare(
      'INSERT INTO messages (id, driver_id, sender_role, body, created_at, is_read) VALUES (?, ?, ?, ?, ?, 0)'
    ).bind(crypto.randomUUID(), driverId, 'driver', acceptMessageBody(acceptedJob), ts).run();
    // A driver just took this job — Faraz's phone gets a push (his admin
    // devices only). Drivers never see this; they get pushes for new posts.
    firePush(env, ctx, {
      role: 'admin',
      title: 'Job accepted',
      body: `${acceptedJob.driverName || 'A driver'} accepted ${acceptedJob.suburb} — $${acceptedJob.pay}`,
      url: '/admin',
      tag: `ek415-accept-${acceptedJob.id}`,
    });
    return json({ job: acceptedJob });
  }

  if (seg[1] === 'jobs' && seg.length === 4 && seg[3] === 'payment' && method === 'POST') {
    const auth = requireAdmin(request, env);
    if (auth) return auth;
    const body = await readBody(request);
    if (!body || (body.paymentStatus !== 'owed' && body.paymentStatus !== 'paid')) {
      return err('paymentStatus must be "owed" or "paid"');
    }
    const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
    if (!row) return err('Job not found', 404);
    const settledAt = body.paymentStatus === 'paid' ? now() : null;
    await db.prepare('UPDATE jobs SET payment_status = ?, settled_at = ? WHERE id = ?')
      .bind(body.paymentStatus, settledAt, seg[2]).run();
    const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(seg[2]).first();
    return json({ job: jobOut(updated) });
  }

  // ---- Job: fulfillment (admin only) ---------------------------------------
  // Faraz marks an ACCEPTED job "Job fulfilled" / "Job not fulfilled" from
  // the Admin Jobs tab; the driver sees the same state in My Jobs. A job
  // that is still posted (unassigned) cannot be marked — 400. Fulfillment
  // is only a done/not-done marker: it never changes pay, owed/paid, or
  // the estimate totals.
  if (seg[1] === 'jobs' && seg.length === 4 && seg[3] === 'fulfill' && method === 'POST') {
    const auth = requireAdmin(request, env);
    if (auth) return auth;
    const body = await readBody(request);
    if (!body || (body.fulfilled !== true && body.fulfilled !== false)) {
      return err('fulfilled must be true or false');
    }
    const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
    if (!row) return err('Job not found', 404);
    if (row.status !== 'accepted') return err('Only an accepted job can be marked fulfilled', 400);
    await db.prepare('UPDATE jobs SET fulfilled = ? WHERE id = ?')
      .bind(body.fulfilled ? 1 : 0, seg[2]).run();
    const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(seg[2]).first();
    return json({ job: jobOut(updated) });
  }

  // ---- Job: driver marks their own job done ("Mark as Done") --------------
  // The driver taps Mark as Done in My Jobs after the drop. One-way:
  // only sets fulfilled = 1, never un-marks (Faraz can still toggle both
  // ways from Admin Jobs). No admin PIN — the driver proves it is their
  // job by sending their own driverId, which must match the job. A job
  // that is still posted (unassigned) cannot be marked — 400.
  if (seg[1] === 'jobs' && seg.length === 4 && seg[3] === 'fulfill-driver' && method === 'POST') {
    const body = await readBody(request);
    const driverId = body && body.driverId ? String(body.driverId) : null;
    if (!driverId) return err('driverId is required');
    const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
    if (!row) return err('Job not found', 404);
    if (row.status !== 'accepted') return err('Only an accepted job can be marked done', 400);
    if (row.driver_id !== driverId) return err('That job is not yours', 403);
    await db.prepare('UPDATE jobs SET fulfilled = 1 WHERE id = ?').bind(seg[2]).run();
    const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(seg[2]).first();
    return json({ job: jobOut(updated) });
  }

  // ---- Weeks / Estimate ------------------------------------------------------
  if (seg[1] === 'weeks' && method === 'GET') {
    return json({ weeks: await weekList(db) });
  }

  if (seg[1] === 'estimate' && method === 'GET') {
    const weeks = await weekList(db);
    if (weeks.length === 0) {
      return json({ weekStart: null, weekEnd: null, label: null, grandTotal: 0, jobCount: 0, dailyTotals: [], drivers: [] });
    }
    const wanted = url.searchParams.get('week');
    const week = weeks.find((w) => w.weekStart === wanted) || weeks[weeks.length - 1];
    const { results } = await db.prepare(
      JOB_SELECT + " WHERE j.week_start = ? AND j.status = 'accepted' ORDER BY j.date ASC, j.created_at ASC, j.id ASC"
    ).bind(week.weekStart).all();
    const jobs = results.map(jobOut);
    const dailyTotals = [];
    for (const j of jobs) {
      const day = dailyTotals.find((d) => d.date === j.date);
      if (day) { day.jobs += 1; day.total += j.pay; } else dailyTotals.push({ date: j.date, jobs: 1, total: j.pay });
    }
    const byDriver = new Map();
    for (const j of jobs) {
      if (!byDriver.has(j.driverId)) {
        byDriver.set(j.driverId, { driverId: j.driverId, name: j.driverName, suburb: '', jobs: [], total: 0, owed: 0, paid: 0 });
      }
      const g = byDriver.get(j.driverId);
      g.jobs.push(j);
      g.total += j.pay;
      if (j.paymentStatus === 'paid') g.paid += j.pay; else g.owed += j.pay;
      g.suburb = j.suburb; // most recent job's suburb
    }
    const drivers = [...byDriver.values()].sort((a, b) => b.total - a.total);
    return json({
      weekStart: week.weekStart, weekEnd: week.weekEnd, label: week.label,
      grandTotal: jobs.reduce((s, j) => s + j.pay, 0), jobCount: jobs.length,
      dailyTotals, drivers,
    });
  }

  // ---- Suburb suggestions (OpenStreetMap Nominatim proxy) -------------------
  // The Google Maps key is browser-restricted and must NOT be used here.
  if (seg[1] === 'suburbs' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2) return json({ suggestions: [] });
    try {
      const nom = new URL('https://nominatim.openstreetmap.org/search');
      nom.searchParams.set('format', 'json');
      nom.searchParams.set('addressdetails', '1');
      nom.searchParams.set('countrycodes', 'au');
      nom.searchParams.set('viewbox', '150.5,-34.2,151.4,-33.5'); // Sydney area
      nom.searchParams.set('bounded', '1');
      nom.searchParams.set('limit', '6');
      nom.searchParams.set('q', q);
      const res = await fetch(nom.toString(), { headers: { 'User-Agent': 'EK415-Driver-Jobs/1.0' } });
      if (!res.ok) return json({ suggestions: [] });
      const items = await res.json();
      const suggestions = items.map((it) => ({
        display: it.display_name,
        suburb: (it.address && (it.address.suburb || it.address.town || it.address.city || it.address.village)) || it.display_name.split(',')[0],
      }));
      return json({ suggestions });
    } catch {
      return json({ suggestions: [] });
    }
  }

  return err('Not found', 404);
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return cors(new Response(null, { status: 204 }));
    }
    try {
      return cors(await route(request, env, new URL(request.url), ctx));
    } catch (e) {
      return cors(err(e.message || 'Server error', 500));
    }
  },
};
