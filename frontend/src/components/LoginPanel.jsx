import { useState } from 'react'
import { api, setPin, validateAdminPin } from '../api.js'

// Login screen (design screen 00) — the first screen of both portals.
// EK415 branding at the top, an Admin/Driver switch, and on BOTH sides a
// User ID + PIN. Admin User ID is "fraz admin" (Faraz's own); a driver
// signs in with the User ID Faraz allotted them (or, until Faraz sets one,
// their name). Show/Hide reveals the PIN actually typed — it is a real
// input, not a fixed "••••". There is deliberately NO note text under
// Sign In. Forgot PIN shows a short hint inline; the admin PIN is never
// shown in the app (it lives as the ADMIN_PIN Worker secret).
const ADMIN_USER_ID = 'fraz admin'

export default function LoginPanel({
  initialRole = 'admin',
  lockRole = false, // /admin gate locks Admin, /driver locks Driver
  onAdminUnlock,
  onDriverLogin,
  compact = false, // true inside the driver page (no big hero)
}) {
  const [role, setRole] = useState(initialRole)
  const [userId, setUserId] = useState(initialRole === 'admin' ? ADMIN_USER_ID : '')
  const [pin, setPinValue] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [remember, setRemember] = useState(true)
  const [forgotOpen, setForgotOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function switchRole(next) {
    setRole(next)
    setUserId(next === 'admin' ? ADMIN_USER_ID : '')
    setPinValue('')
    setError('')
    setForgotOpen(false)
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!userId.trim()) return setError('Enter your User ID.')
    if (!pin.trim()) return setError('Enter your PIN.')
    setBusy(true)
    try {
      if (role === 'admin') {
        if (userId.trim().toLowerCase() !== ADMIN_USER_ID) {
          setError('Admin User ID is "fraz admin".')
          return
        }
        setPin(pin.trim())
        await validateAdminPin()
        onAdminUnlock && onAdminUnlock()
      } else {
        const driver = await api.loginDriver(userId.trim(), pin.trim())
        onDriverLogin && onDriverLogin(driver, remember)
      }
    } catch (err) {
      if (role === 'admin') setPin('')
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'login login-compact' : 'login'}>
      {!compact && (
        <div className="login-hero">
          <span className="login-monogram" aria-hidden="true">EK</span>
          <span className="login-brand">EK415</span>
          <span className="login-tagline">Driver Jobs · Airport Runs</span>
        </div>
      )}
      <div className="login-panel">
        {!lockRole && (
          <div className="role-switch" role="group" aria-label="Choose sign-in type">
            <button
              type="button"
              className={role === 'admin' ? 'active' : ''}
              aria-pressed={role === 'admin'}
              onClick={() => switchRole('admin')}
            >
              Admin
            </button>
            <button
              type="button"
              className={role === 'driver' ? 'active' : ''}
              aria-pressed={role === 'driver'}
              onClick={() => switchRole('driver')}
            >
              Driver
            </button>
          </div>
        )}
        <form onSubmit={submit}>
          <div className="form-grid login-grid">
            <label>
              User ID *
              <span className="pin-field">
                <input
                  type="text"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder={role === 'admin' ? 'fraz admin' : 'e.g. ahmed.raza'}
                  autoComplete="username"
                  required
                />
                {/* Gold dot at the right end of the User ID field, as in
                    the screenshot — a filled dot while the field has a
                    value, an empty ring while it is blank. */}
                <span className={userId.trim() ? 'userid-dot filled' : 'userid-dot'} aria-hidden="true" />
              </span>
            </label>
            <label>
              PIN *
              <span className="pin-field">
                <input
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => setPinValue(e.target.value)}
                  placeholder="Your PIN"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="pin-show"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                >
                  {showPin ? 'Hide' : 'Show'}
                </button>
              </span>
            </label>
          </div>
          <div className="login-row">
            <label className="remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>Remember me</span>
            </label>
            <button type="button" className="link-gold" onClick={() => setForgotOpen((o) => !o)}>
              Forgot PIN?
            </button>
          </div>
          {forgotOpen && (
            <p className="muted small login-hint">
              {role === 'admin'
                ? 'Your admin PIN is set in Cloudflare (Worker secret ADMIN_PIN) — reset it there. It is never shown in the app.'
                : 'Ask Faraz — he sets your User ID and PIN in the Admin panel and gives them to you personally.'}
            </p>
          )}
          {error && <p className="error">{error}</p>}
          <button type="submit" className="btn btn-gold btn-big login-submit" disabled={busy}>
            {busy ? 'Signing in…' : role === 'admin' ? 'Sign In — Admin Panel' : 'Sign In — Driver App'}
          </button>
        </form>
      </div>
    </div>
  )
}
