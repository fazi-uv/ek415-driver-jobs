// Tiny in-app notification bus: any page can pop a banner at the top of
// the screen with showToast({ title, body, actionLabel, onAction }).
// The banner is the fallback that works everywhere — even where real push
// cannot (iPhone browser without the PWA install, permission denied).
// Real push (service worker) is the extra layer for a closed/locked phone.
export function showToast({ title, body, actionLabel, onAction }) {
  window.dispatchEvent(
    new CustomEvent('ek415:notify', {
      detail: { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, body, actionLabel, onAction },
    })
  )
}
