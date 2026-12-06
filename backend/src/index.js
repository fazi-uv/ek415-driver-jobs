// EK415 Driver Jobs API — Cloudflare Worker + D1.
// One shared database for the Admin Portal, Drivers Job Portal and Estimate Portal.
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

function driverOut(row) {
  return { id: row.id, name: row.name, phone: row.phone, vehicle: row.vehicle, notes: row.notes, createdAt: row.created_at };
}

function jobOut(row) {
  return {
    id: row.id, driverId: row.driver_id, driverName: row.driver_name,
    date: row.date, pickup: row.pickup, dropoff: row.dropoff, suburb: row.suburb,
    details: row.details, pay: toDollars(row.pay_cents),
    status: row.status, paymentStatus: row.payment_status, source: row.source,
    weekStart: row.week_start, createdAt: row.created_at,
    acceptedAt: row.accepted_at, settledAt: row.settled_at,
  };
}

const JOB_SELECT = `SELECT j.*, d.name AS driver_name FROM jobs j JOIN drivers d ON d.id = j.driver_id`;

// Admin writes need the PIN. Fails closed when ADMIN_PIN is not configured.
function requireAdmin(request, env) {
  if (!env.ADMIN_PIN) return err('Admin PIN is not configured on the server', 503);
  const pin = request.headers.get('X-Admin-PIN');
  if (!pin || pin !== env.ADMIN_PIN) return err('Wrong or missing admin PIN', 401);
  return null;
}

async function readBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

async function route(request, env, url) {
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
      const { results } = await db.prepare('SELECT * FROM drivers ORDER BY created_at ASC, name ASC').all();
      return json({ drivers: results.map(driverOut) });
    }
    if (method === 'POST') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      const body = await readBody(request);
      if (!body || typeof body.name !== 'string' || !body.name.trim()) return err('Driver name is required');
      const id = crypto.randomUUID();
      await db.prepare(
        'INSERT INTO drivers (id, name, phone, vehicle, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(id, body.name.trim(), String(body.phone || ''), String(body.vehicle || ''), String(body.notes || ''), now()).run();
      const row = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first();
      return json({ driver: driverOut(row) }, 201);
    }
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
      await db.prepare(
        'UPDATE drivers SET name = ?, phone = ?, vehicle = ?, notes = ? WHERE id = ?'
      ).bind(name,
        typeof body.phone === 'string' ? body.phone : row.phone,
        typeof body.vehicle === 'string' ? body.vehicle : row.vehicle,
        typeof body.notes === 'string' ? body.notes : row.notes, id).run();
      const updated = await db.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first();
      return json({ driver: driverOut(updated) });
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
      if (!body.driverId) return err('driverId is required');
      if (!isDate(body.date)) return err('date must be YYYY-MM-DD');
      if (typeof body.suburb !== 'string' || !body.suburb.trim()) return err('suburb is required');
      const pay = Number(body.pay);
      if (!Number.isFinite(pay) || pay < 0) return err('pay must be a number >= 0');
      const driver = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(body.driverId).first();
      if (!driver) return err('Driver not found', 404);
      const status = body.status === 'accepted' ? 'accepted' : 'posted';
      const source = body.source === 'manual' ? 'manual' : 'admin';
      const id = crypto.randomUUID();
      const ts = now();
      await db.prepare(
        `INSERT INTO jobs (id, driver_id, date, pickup, dropoff, suburb, details, pay_cents,
          status, payment_status, source, week_start, created_at, accepted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'owed', ?, ?, ?, ?)`
      ).bind(id, body.driverId, body.date, String(body.pickup || ''), String(body.dropoff || ''),
        body.suburb.trim(), String(body.details || ''), toCents(pay), status, source,
        mondayOf(body.date), ts, status === 'accepted' ? ts : null).run();
      const row = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(id).first();
      return json({ job: jobOut(row) }, 201);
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
      if (body.driverId && body.driverId !== row.driver_id) {
        const d = await db.prepare('SELECT id FROM drivers WHERE id = ?').bind(body.driverId).first();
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
      const next = {
        driver_id: body.driverId || row.driver_id,
        date: body.date || row.date,
        pickup: typeof body.pickup === 'string' ? body.pickup : row.pickup,
        dropoff: typeof body.dropoff === 'string' ? body.dropoff : row.dropoff,
        suburb: typeof body.suburb === 'string' ? body.suburb.trim() : row.suburb,
        details: typeof body.details === 'string' ? body.details : row.details,
        pay_cents: body.pay !== undefined ? toCents(Number(body.pay)) : row.pay_cents,
        status: body.status === 'posted' || body.status === 'accepted' ? body.status : row.status,
        payment_status: body.paymentStatus === 'owed' || body.paymentStatus === 'paid' ? body.paymentStatus : row.payment_status,
      };
      const acceptedAt = next.status === 'accepted' ? (row.accepted_at || now()) : row.accepted_at;
      await db.prepare(
        `UPDATE jobs SET driver_id = ?, date = ?, pickup = ?, dropoff = ?, suburb = ?, details = ?,
          pay_cents = ?, status = ?, payment_status = ?, week_start = ?, accepted_at = ? WHERE id = ?`
      ).bind(next.driver_id, next.date, next.pickup, next.dropoff, next.suburb, next.details,
        next.pay_cents, next.status, next.payment_status, mondayOf(next.date), acceptedAt, id).run();
      const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(id).first();
      return json({ job: jobOut(updated) });
    }
    if (method === 'DELETE') {
      const auth = requireAdmin(request, env);
      if (auth) return auth;
      await db.prepare('DELETE FROM jobs WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // ---- Job: accept (driver) / payment --------------------------------------
  if (seg[1] === 'jobs' && seg.length === 4 && seg[3] === 'accept' && method === 'POST') {
    const row = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(seg[2]).first();
    if (!row) return err('Job not found', 404);
    if (row.status === 'accepted') return err('Job is already accepted', 409);
    const ts = now();
    await db.prepare("UPDATE jobs SET status = 'accepted', accepted_at = ? WHERE id = ?").bind(ts, seg[2]).run();
    const updated = await db.prepare(JOB_SELECT + ' WHERE j.id = ?').bind(seg[2]).first();
    return json({ job: jobOut(updated) });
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
      return cors(await route(request, env, new URL(request.url)));
    } catch (e) {
      return cors(err(e.message || 'Server error', 500));
    }
  },
};
