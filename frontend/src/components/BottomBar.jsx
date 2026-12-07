import { useEffect, useRef, useState } from 'react'

// Auto-hiding mobile bottom bar (Faraz, 7 Dec 2026): the bar is HIDDEN by
// default so it never covers content — content uses the full screen. A
// slim "Menu" handle at the bottom edge slides it up; tapping an item
// hides it again at once, and it also hides by itself after a few
// seconds idle. Tapping anywhere outside the bar (the backdrop) hides
// it too. The round gold Post (+) button rides inside the bar, so it
// stays reachable exactly the same way. On desktop the bar never shows
// (the top tab row is used instead) and the handle stays hidden.
//
// While the bar is visible the page gets bottom padding (via the
// `bottombar-visible` class on <html>) so the lowest content is not
// covered; while hidden there is NO padding — full-screen content.
const IDLE_HIDE_MS = 5000

export default function BottomBar({ label, children }) {
  const [visible, setVisible] = useState(false)
  const timer = useRef(null)

  function clearTimer() {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }

  function armTimer() {
    clearTimer()
    timer.current = setTimeout(() => setVisible(false), IDLE_HIDE_MS)
  }

  useEffect(() => {
    document.documentElement.classList.toggle('bottombar-visible', visible)
    if (visible) armTimer()
    else clearTimer()
    return () => {
      document.documentElement.classList.remove('bottombar-visible')
      clearTimer()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  return (
    <>
      {!visible && (
        <button
          type="button"
          className="bottombar-handle"
          onClick={() => setVisible(true)}
          aria-label="Show navigation bar"
        >
          <span className="bottombar-handle-chevron" aria-hidden="true">
            ⌃
          </span>
          <span>Menu</span>
        </button>
      )}
      {visible && <div className="bottombar-backdrop" onPointerDown={() => setVisible(false)} aria-hidden="true" />}
      <nav
        className={`bottombar${visible ? ' visible' : ''}`}
        aria-label={label}
        aria-hidden={!visible}
        onClick={() => setVisible(false)}
        onPointerDown={armTimer}
      >
        <div className="bottombar-inner">{children}</div>
      </nav>
    </>
  )
}
