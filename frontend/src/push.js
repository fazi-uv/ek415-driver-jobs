// Web Push helpers for EK415 Driver Jobs.
// The browser's PushManager subscribes this device to the push service;
// the subscription (endpoint + keys) is stored in D1 via the Worker, and
// the Worker sends the encrypted push when a job is posted or a chat
// message arrives. The VAPID public key comes from the Worker
// (GET /api/push/vapid-key) — nothing push-related is baked into the
// build, so rotating keys never needs a frontend redeploy.
//
// iPhone reality (stated plainly in the UI too): iOS Safari only delivers
// web push to a PWA installed via Add to Home Screen, iOS 16.4+. On an
// iPhone the driver must add the site to the Home Screen first, open it
// from there, and then turn notifications on. Android/Chrome works
// straight from the browser.
import { api } from './api.js'

const ENABLED_KEY = 'ek415-push-enabled'
const PROMPTED_KEY = 'ek415-push-prompted'

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

// True when the site runs as an installed app (Home Screen / standalone).
export function isStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    navigator.standalone === true
  )
}

export function pushPermission() {
  if (!pushSupported()) return 'unsupported'
  return Notification.permission // 'default' | 'granted' | 'denied'
}

export function pushPrompted() {
  try {
    return localStorage.getItem(PROMPTED_KEY) === '1'
  } catch {
    return true
  }
}

export function markPushPrompted() {
  try {
    localStorage.setItem(PROMPTED_KEY, '1')
  } catch {
    // Ignore — the prompt just shows again next visit.
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

async function getRegistration() {
  if (!('serviceWorker' in navigator)) return null
  let reg = await navigator.serviceWorker.getRegistration()
  if (!reg) reg = await navigator.serviceWorker.register('/sw.js')
  return reg
}

// Is this device currently subscribed (browser-side truth)?
export async function isPushEnabled() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return false
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) return false
    const sub = await reg.pushManager.getSubscription()
    return !!sub
  } catch {
    return false
  }
}

// Ask permission and subscribe this device. role 'driver' needs the
// driver's id; role 'admin' sends the admin PIN so only Faraz can
// register an admin device. Throws a plain-English error on failure.
export async function enablePush(role, driverId) {
  if (!pushSupported()) throw new Error('This browser does not support push notifications.')
  if (isIOS() && !isStandalone()) {
    throw new Error(
      'iPhone: first add this site to your Home Screen (Share → Add to Home Screen), then open it from the Home Screen and turn notifications on there.'
    )
  }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications are blocked — allow them in the browser settings to turn them on.')
  const { publicKey } = await api.getVapidKey()
  const reg = await getRegistration()
  if (!reg) throw new Error('Could not start the notification service — reload and try again.')
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  })
  const json = sub.toJSON()
  await api.subscribePush(
    { endpoint: json.endpoint, keys: json.keys, role, driverId: role === 'driver' ? driverId : null },
    role === 'admin'
  )
  try {
    localStorage.setItem(ENABLED_KEY, '1')
  } catch {
    // Ignore.
  }
  return true
}

// Unsubscribe this device (browser + server) and remember the choice.
export async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) {
      const endpoint = sub.endpoint
      await sub.unsubscribe().catch(() => {})
      await api.unsubscribePush(endpoint).catch(() => {})
    }
  } finally {
    try {
      localStorage.setItem(ENABLED_KEY, '0')
    } catch {
      // Ignore.
    }
  }
  return true
}

// Register the service worker once at app start, so push can arrive even
// when the portal is closed. Safe to call repeatedly — registration is
// idempotent. Failures are silent: in-app banners still work.
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}
