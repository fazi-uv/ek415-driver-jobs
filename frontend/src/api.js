// API layer for the EK415 Driver Jobs Worker — implements API.md (v1) exactly.
// Base URL: import.meta.env.VITE_API_URL, default http://localhost:8787 (dev).
// In dev, vite proxies relative /api calls to localhost:8787, so leaving
// VITE_API_URL unset also works locally.

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

const PIN_KEY = 'ek415-admin-pin'
const DRIVER_KEY = 'ek415-driver-login'

export function getPin() {
  return sessionStorage.getItem(PIN_KEY) || ''
}

export function setPin(pin) {
  if (pin) sessionStorage.setItem(PIN_KEY, pin)
  else sessionStorage.removeItem(PIN_KEY)
}

export function hasPin() {
  return !!getPin()
}

// Logged-in driver (Drivers tab login). Kept in localStorage when
// "Remember me" is on, sessionStorage when it is off — so a driver stays
// logged in across visits on their own phone, or only for this tab.
// The PIN itself is never stored in the browser — only the driver's
// identity (id, name, User ID, phone).
export function getDriverLogin() {
  try {
    return JSON.parse(localStorage.getItem(DRIVER_KEY) || sessionStorage.getItem(DRIVER_KEY) || 'null')
  } catch {
    return null
  }
}

export function setDriverLogin(driver, remember = true) {
  localStorage.removeItem(DRIVER_KEY)
  sessionStorage.removeItem(DRIVER_KEY)
  if (driver) {
    const saved = JSON.stringify({ id: driver.id, name: driver.name, username: driver.username || null, phone: driver.phone || '' })
    if (remember) localStorage.setItem(DRIVER_KEY, saved)
    else sessionStorage.setItem(DRIVER_KEY, saved)
  }
}

// Admin sign-in check: a GET /api/drivers with the PIN succeeds (200)
// only when the PIN is right — the response is discarded, the status is
// the answer. Used by the login screen's Admin side.
export async function validateAdminPin() {
  const res = await fetch(`${BASE}/api/drivers`, { headers: { 'X-Admin-PIN': getPin() } })
  if (!res.ok) throw new Error('Wrong PIN — check the PIN and try again.')
  return true
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// One UUID per form submission — the idempotency key that makes a retried
// createJob safe (the server returns the already-created job instead of
// inserting a duplicate).
function newClientKey() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  } catch {
    // Fall through to the fallback below.
  }
  return `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// `retry: true` = if fetch itself throws (a network error — no response
// at all, e.g. a transient connection reset), try ONCE more after ~2s.
// Never retry on an HTTP error response: a 4xx/5xx IS an answer, not a
// dropped connection, so validation/auth errors surface immediately.
// Retries are only enabled where they are safe: idempotent GET reads, and
// createJob (protected by its clientKey). Other writes never retry.
async function request(path, { method = 'GET', body, pin = false, retry = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (pin) headers['X-Admin-PIN'] = getPin()
  const init = {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }
  let res
  try {
    res = await fetch(`${BASE}${path}`, init)
  } catch (err) {
    if (!retry) throw err
    await sleep(2000)
    res = await fetch(`${BASE}${path}`, init)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return data
}

// --- Reads (open) ---
export const api = {
  health: () => request('/api/health', { retry: true }),
  // listDrivers(admin=true) sends the admin PIN, so the response includes
  // each driver's login PIN — admin panel only. Open reads never see a PIN.
  listDrivers: (admin = false) =>
    request('/api/drivers', { pin: !!admin, retry: true }).then((d) => d.drivers),
  listJobs: (params = {}) => {
    const q = new URLSearchParams()
    if (params.week) q.set('week', params.week)
    if (params.status) q.set('status', params.status)
    if (params.driverId) q.set('driverId', params.driverId)
    const s = q.toString()
    return request(`/api/jobs${s ? `?${s}` : ''}`, { retry: true }).then((d) => d.jobs)
  },
  listWeeks: () => request('/api/weeks', { retry: true }).then((d) => d.weeks),
  estimate: (week) =>
    request(`/api/estimate${week ? `?week=${encodeURIComponent(week)}` : ''}`, { retry: true }),
  suburbs: (q) =>
    request(`/api/suburbs?q=${encodeURIComponent(q)}`, { retry: true }).then((d) =>
      Array.isArray(d?.suggestions) ? d.suggestions : []
    ),

  // --- Admin writes (X-Admin-PIN) ---
  createDriver: (driver) => request('/api/drivers', { method: 'POST', body: driver, pin: true }).then((d) => d.driver),
  updateDriver: (id, patch) => request(`/api/drivers/${id}`, { method: 'PUT', body: patch, pin: true }).then((d) => d.driver),
  deleteDriver: (id) => request(`/api/drivers/${id}`, { method: 'DELETE', pin: true }),

  // A fresh clientKey per call (one per form row): if this POST is retried
  // after a dropped connection, the server recognises the key and returns
  // the job it already created instead of making a second one.
  createJob: (job) =>
    request('/api/jobs', {
      method: 'POST',
      body: { ...job, clientKey: job.clientKey || newClientKey() },
      pin: true,
      retry: true,
    }).then((d) => d.job),
  updateJob: (id, patch) => request(`/api/jobs/${id}`, { method: 'PUT', body: patch, pin: true }).then((d) => d.job),
  deleteJob: (id) => request(`/api/jobs/${id}`, { method: 'DELETE', pin: true }),

  setPayment: (id, paymentStatus) =>
    request(`/api/jobs/${id}/payment`, { method: 'POST', body: { paymentStatus }, pin: true }).then((d) => d.job),
  // Job fulfillment (admin only): mark an accepted job fulfilled or not.
  setFulfilled: (id, fulfilled) =>
    request(`/api/jobs/${id}/fulfill`, { method: 'POST', body: { fulfilled }, pin: true }).then((d) => d.job),
  // Driver "Mark as Done": a driver marks their OWN accepted job fulfilled
  // (one-way — only Faraz can un-mark it from the Admin Jobs tab).
  fulfillJobDriver: (id, driverId) =>
    request(`/api/jobs/${id}/fulfill-driver`, { method: 'POST', body: { driverId } }).then((d) => d.job),
  settleDriver: (driverId) =>
    request(`/api/drivers/${driverId}/settle`, { method: 'POST', body: {}, pin: true }),

  // --- Driver login (User ID + personal PIN set by Faraz) ---
  // Accept takes the accepting driver's id — the job moves to their name.
  acceptJob: (id, driverId) =>
    request(`/api/jobs/${id}/accept`, { method: 'POST', body: { driverId } }).then((d) => d.job),
  // Driver login: the User ID Faraz allotted + the personal PIN Faraz
  // gave that driver. A driver with no User ID set yet can still sign in
  // with their name + PIN (the server falls back to the name) — the
  // same field takes either. The PIN itself is never stored in the
  // browser — only the driver's identity.
  loginDriver: (username, pin) =>
    request('/api/drivers/login', { method: 'POST', body: { username, pin } }).then((d) => d.driver),

  // --- Real presence (Online / Offline) ---
  // Heartbeat while the panel is open (every 15s poll); the Worker counts
  // a session Online only while its last_seen is fresh (<60s). Admin
  // heartbeats carry the PIN; a driver heartbeat carries their driver id.
  heartbeat: (role, driverId) =>
    request('/api/presence', { method: 'POST', body: { role, driverId }, ...(role === 'admin' ? { pin: true } : {}) }),
  getPresence: () => request('/api/presence', { retry: true }),

  // --- Web Push notifications (phone alerts for new jobs / messages) ---
  // The browser subscribes this device; the Worker stores the
  // subscription in D1 and sends the encrypted push when a job is posted
  // or a chat message arrives. The public VAPID key comes from the
  // Worker — nothing push-related is baked into the build.
  getVapidKey: () => request('/api/push/vapid-key', { retry: true }).then((d) => d),
  subscribePush: (sub, admin = false) =>
    request('/api/push/subscribe', { method: 'POST', body: sub, ...(admin ? { pin: true } : {}) }).then((d) => d),
  unsubscribePush: (endpoint) =>
    request('/api/push/subscribe', { method: 'DELETE', body: { endpoint } }).then((d) => d),
  pushStatus: () => request('/api/push/status', { pin: true, retry: true }),
  // Admin-only test push — sends a test notification to Faraz's own admin
  // devices so he can prove his phone receives pushes.
  pushTest: () => request('/api/push/test', { method: 'POST', pin: true }),

  // --- Driver ↔ admin chat (Contact Us) — one thread per driver ---
  // Driver sends (open, logged-in driver); admin replies with the admin
  // PIN (same endpoint — the PIN decides the sender role). A driver only
  // ever reads their own thread.
  sendMessage: (driverId, body) =>
    request('/api/messages', { method: 'POST', body: { driverId, body } }).then((d) => d.message),
  sendAdminReply: (driverId, body) =>
    request('/api/messages', { method: 'POST', body: { driverId, body }, pin: true }).then((d) => d.message),
  getThread: (driverId, admin = false) =>
    request(`/api/messages?driverId=${encodeURIComponent(driverId)}`, { pin: !!admin, retry: true }).then((d) => d.messages),
  listThreads: () => request('/api/messages', { pin: true, retry: true }),
  markThreadRead: (driverId, admin = false) =>
    request(`/api/messages/${driverId}/read`, { method: 'POST', body: {}, ...(admin ? { pin: true } : {}) }),
}
