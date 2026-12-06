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

// Logged-in driver (Drivers tab login). Kept in localStorage so a driver
// stays logged in across visits on their own phone.
export function getDriverLogin() {
  try {
    return JSON.parse(localStorage.getItem(DRIVER_KEY) || 'null')
  } catch {
    return null
  }
}

export function setDriverLogin(driver) {
  if (driver) localStorage.setItem(DRIVER_KEY, JSON.stringify({ id: driver.id, name: driver.name, phone: driver.phone || '' }))
  else localStorage.removeItem(DRIVER_KEY)
}

async function request(path, { method = 'GET', body, pin = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (pin) headers['X-Admin-PIN'] = getPin()
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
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
  health: () => request('/api/health'),
  // listDrivers(admin=true) sends the admin PIN, so the response includes
  // each driver's login PIN — admin panel only. Open reads never see a PIN.
  listDrivers: (admin = false) =>
    request('/api/drivers', admin ? { pin: true } : {}).then((d) => d.drivers),
  listJobs: (params = {}) => {
    const q = new URLSearchParams()
    if (params.week) q.set('week', params.week)
    if (params.status) q.set('status', params.status)
    if (params.driverId) q.set('driverId', params.driverId)
    const s = q.toString()
    return request(`/api/jobs${s ? `?${s}` : ''}`).then((d) => d.jobs)
  },
  listWeeks: () => request('/api/weeks').then((d) => d.weeks),
  estimate: (week) =>
    request(`/api/estimate${week ? `?week=${encodeURIComponent(week)}` : ''}`),
  suburbs: (q) =>
    request(`/api/suburbs?q=${encodeURIComponent(q)}`).then((d) => d.suggestions),

  // --- Admin writes (X-Admin-PIN) ---
  createDriver: (driver) => request('/api/drivers', { method: 'POST', body: driver, pin: true }).then((d) => d.driver),
  updateDriver: (id, patch) => request(`/api/drivers/${id}`, { method: 'PUT', body: patch, pin: true }).then((d) => d.driver),
  deleteDriver: (id) => request(`/api/drivers/${id}`, { method: 'DELETE', pin: true }),

  createJob: (job) => request('/api/jobs', { method: 'POST', body: job, pin: true }).then((d) => d.job),
  updateJob: (id, patch) => request(`/api/jobs/${id}`, { method: 'PUT', body: patch, pin: true }).then((d) => d.job),
  deleteJob: (id) => request(`/api/jobs/${id}`, { method: 'DELETE', pin: true }),

  setPayment: (id, paymentStatus) =>
    request(`/api/jobs/${id}/payment`, { method: 'POST', body: { paymentStatus }, pin: true }).then((d) => d.job),
  settleDriver: (driverId) =>
    request(`/api/drivers/${driverId}/settle`, { method: 'POST', body: {}, pin: true }),

  // --- Driver login (name + personal PIN set by Faraz) ---
  // Accept takes the accepting driver's id — the job moves to their name.
  acceptJob: (id, driverId) =>
    request(`/api/jobs/${id}/accept`, { method: 'POST', body: { driverId } }).then((d) => d.job),
  // Driver login: name + the personal PIN Faraz gave that driver. The PIN
  // itself is never stored in the browser — only the driver's identity.
  loginDriver: (name, pin) =>
    request('/api/drivers/login', { method: 'POST', body: { name, pin } }).then((d) => d.driver),

  // --- Driver ↔ admin chat (Contact Us) — one thread per driver ---
  // Driver sends (open, logged-in driver); admin replies with the admin
  // PIN (same endpoint — the PIN decides the sender role). A driver only
  // ever reads their own thread.
  sendMessage: (driverId, body) =>
    request('/api/messages', { method: 'POST', body: { driverId, body } }).then((d) => d.message),
  sendAdminReply: (driverId, body) =>
    request('/api/messages', { method: 'POST', body: { driverId, body }, pin: true }).then((d) => d.message),
  getThread: (driverId, admin = false) =>
    request(`/api/messages?driverId=${encodeURIComponent(driverId)}`, admin ? { pin: true } : {}).then((d) => d.messages),
  listThreads: () => request('/api/messages', { pin: true }),
  markThreadRead: (driverId, admin = false) =>
    request(`/api/messages/${driverId}/read`, { method: 'POST', body: {}, ...(admin ? { pin: true } : {}) }),
}
