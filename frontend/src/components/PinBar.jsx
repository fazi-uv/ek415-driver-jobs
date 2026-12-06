import { useState } from 'react'
import { getPin, setPin, hasPin } from '../api.js'

// Small inline admin-PIN control. The PIN lives in sessionStorage only,
// never in code, and is sent as the X-Admin-PIN header on admin writes.
// Used as a full gate on /admin and as an optional unlock bar on /estimate
// (marking Owed/Paid and settling need the PIN).
export default function PinBar({ onUnlock, locked = false }) {
  const [pin, setPinInput] = useState('')
  const [unlocked, setUnlocked] = useState(hasPin())

  function unlock(e) {
    e.preventDefault()
    const v = pin.trim()
    if (!v) return
    setPin(v)
    setPinInput('')
    setUnlocked(true)
    if (onUnlock) onUnlock()
  }

  function lock() {
    setPin('')
    setUnlocked(false)
    setPinInput('')
  }

  if (unlocked) {
    return (
      <div className="pin-bar">
        <span className="pin-ok">Admin unlocked</span>
        <button type="button" className="btn btn-ghost btn-small" onClick={lock}>
          Lock
        </button>
      </div>
    )
  }

  return (
    <form className="pin-bar" onSubmit={unlock}>
      <label htmlFor="admin-pin">
        {locked ? 'Admin PIN' : 'Admin PIN (to mark paid / settle)'}
      </label>
      <input
        id="admin-pin"
        type="password"
        value={pin}
        onChange={(e) => setPinInput(e.target.value)}
        placeholder="Enter admin PIN"
        autoComplete="current-password"
      />
      <button type="submit" className="btn btn-gold btn-small">
        Unlock
      </button>
    </form>
  )
}

export { getPin }
