// One-step-back navigation (Faraz, 7 Dec 2026).
//
// The phone's back button, the in-app ‹ arrow and the left-edge swipe
// must ALL go back JUST ONE PAGE — close the open overlay / go one step
// back to the previous screen — never the whole portal back to login.
//
// How it works: every screen and full-screen overlay pushes its own
// history entry when it opens (history.pushState with { ek415Layer: id },
// same URL). Pressing back pops that entry; the popstate handler below
// closes the top layer instead of navigating. When no layer is open,
// back behaves normally — and App's router keeps a logged-in session on
// its portal (it redirects '/' back to /admin or /driver), so the
// login screen never appears while the session is valid. Only an
// explicit Log out / Lock goes back to login.
//
// Layers are a stack of { id, onClose }. onClose restores the previous
// screen (e.g. sets the previous tab/view, or closes the overlay).
// UI closes (‹ arrow, Close button, backdrop tap) call closeLayer(id):
// it runs onClose AND steps history back, so the pushed entry is
// consumed and the popstate that follows is a no-op.

const stack = []
let listening = false
let lastPopAt = 0

function ensureListening() {
  if (listening) return
  listening = true
  window.addEventListener('popstate', () => {
    lastPopAt = Date.now()
    const state = window.history.state
    const topId = state && state.ek415Layer ? state.ek415Layer : null
    // Pop layers until the stack top matches the history state — a back
    // press closes exactly the layers above the restored entry.
    while (stack.length > 0 && stack[stack.length - 1].id !== topId) {
      const layer = stack.pop()
      try {
        layer.onClose()
      } catch {
        // A stale close must never break navigation.
      }
    }
  })
}

// Push a layer when a screen / overlay opens. A repeat of the layer
// already on top is ignored (no duplicate entries for re-taps).
export function pushLayer(id, onClose) {
  ensureListening()
  if (stack.length && stack[stack.length - 1].id === id) return
  stack.push({ id, onClose })
  try {
    window.history.pushState({ ek415Layer: id }, '')
  } catch {
    // History unavailable (odd embed) — the overlay still opens; back
    // just falls back to the browser default.
  }
}

// Close a layer from the UI (‹ arrow, Close button, backdrop). Runs the
// layer's onClose, then steps history back so the pushed entry is
// consumed. Returns false when the layer is not on the stack.
export function closeLayer(id) {
  const idx = stack.findIndex((l) => l.id === id)
  if (idx === -1) return false
  const [layer] = stack.splice(idx, 1)
  if (window.history.state && window.history.state.ek415Layer === id) {
    window.history.back()
  }
  layer.onClose()
  return true
}

// Back one step: close the top layer if there is one; otherwise let the
// browser go back (on the main screen App's router keeps the session on
// the portal). Returns true when a layer was closed.
export function goBackOne() {
  if (stack.length === 0) {
    window.history.back()
    return false
  }
  const top = stack[stack.length - 1]
  closeLayer(top.id)
  return true
}

// Drop every layer (portal change, log out / lock) — the stack belongs
// to the screen that pushed it, never to the next one.
export function clearLayers() {
  stack.length = 0
}

export function layerCount() {
  return stack.length
}

// --- Left-edge swipe = back (mobile, Faraz, 7 Dec 2026) -----------------
// A swipe right that STARTS at the very left edge of the screen
// (touch x <= 24px) goes back one step — exactly the same as the back
// button and the ‹ arrow. It only triggers on a swipe that starts at
// the edge, so horizontal scrolling inside tables/carousels (which
// starts wherever the finger lands) is untouched. Mostly-horizontal,
// at least ~60px right, quick — and never while typing in a field.
// Works on every overlay and screen, Admin and Driver alike.
let swipeListening = false

export function initEdgeSwipeBack() {
  if (swipeListening) return
  swipeListening = true
  let tracking = false
  let startX = 0
  let startY = 0
  let startT = 0
  window.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return
      const t = e.touches[0]
      const target = e.target
      if (target && target.closest && target.closest('input, textarea, select')) return
      if (t.clientX <= 24) {
        tracking = true
        startX = t.clientX
        startY = t.clientY
        startT = Date.now()
      }
    },
    { passive: true },
  )
  window.addEventListener(
    'touchend',
    (e) => {
      if (!tracking) return
      tracking = false
      const t = e.changedTouches[0]
      if (!t) return
      const dx = t.clientX - startX
      const dy = t.clientY - startY
      // Rightward, mostly horizontal, quick — and not right after the
      // browser itself already went back (iOS edge-swipe), which would
      // double-pop.
      if (dx >= 60 && dx > Math.abs(dy) && Math.abs(dy) < 80 && Date.now() - startT < 1500 && Date.now() - lastPopAt > 400) {
        goBackOne()
      }
    },
    { passive: true },
  )
  window.addEventListener('touchcancel', () => {
    tracking = false
  }, { passive: true })
}
