// In-app notification UI for EK415 Driver Jobs — three pieces:
//  1. <NotifyToasts/> — the banner stack at the top of the screen. Any
//     page fires one with showToast({ title, body, actionLabel, onAction })
//     (see notify.js). A toast auto-dismisses after 9s; tapping its
//     action runs the handler (e.g. open the chat / jump to the board).
//  2. <NotificationPrompt/> — asks once per device, after login: "Get
//     notifications on your phone?" Allow turns on Web Push; Not now
//     dismisses it for good on that device. iPhone users see the plain
//     Home Screen step first (iOS only delivers web push to an installed
//     PWA, iOS 16.4+).
//  3. <NotificationSettings/> — lives in the profile side menu (both
//     portals): current state + an on/off button + the iPhone hint.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import {
  pushSupported,
  pushPermission,
  pushPrompted,
  markPushPrompted,
  isPushEnabled,
  enablePush,
  disablePush,
  isIOS,
  isStandalone,
} from '../push.js'

function IosHint() {
  if (!isIOS()) return null
  return (
    <p className="muted small" style={{ margin: '0.4rem 0 0' }}>
      iPhone: notifications only work after adding this site to your Home Screen (Share → Add to Home Screen, iOS
      16.4+), then opening it from the Home Screen.
    </p>
  )
}

export function NotifyToasts() {
  const [toasts, setToasts] = useState([])

  useEffect(() => {
    const onNotify = (e) => {
      const toast = e.detail
      setToasts((prev) => [...prev.slice(-2), toast])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id))
      }, 9000)
    }
    window.addEventListener('ek415:notify', onNotify)
    return () => window.removeEventListener('ek415:notify', onNotify)
  }, [])

  if (toasts.length === 0) return null
  return (
    <div className="notify-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="notify-toast">
          <button
            type="button"
            className="notify-toast-main"
            onClick={() => {
              setToasts((prev) => prev.filter((x) => x.id !== t.id))
              if (t.onAction) t.onAction()
            }}
          >
            <strong>{t.title}</strong>
            {t.body && <span>{t.body}</span>}
            {t.actionLabel && <span className="notify-toast-action">{t.actionLabel} →</span>}
          </button>
          <button
            type="button"
            className="notify-toast-close"
            aria-label="Dismiss notification"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}

export function NotificationPrompt({ role, driverId }) {
  const [visible, setVisible] = useState(false)
  const [iosInstall, setIosInstall] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    // Show once, only to a logged-in user who has not already decided.
    // Never nag: one Ask, then never again.
    if (!role || pushPrompted()) return
    // iPhone, site NOT on the Home Screen: Safari itself cannot do push
    // at all (PushManager does not exist in a Safari tab), so the Allow
    // prompt would never appear. Show the install steps instead — that
    // is the only way notifications can ever arrive on an iPhone.
    if (isIOS() && !isStandalone()) {
      setIosInstall(true)
      return
    }
    if (!pushSupported() || pushPermission() !== 'default') return
    isPushEnabled().then((enabled) => {
      if (!cancelled && !enabled) setVisible(true)
    })
    return () => {
      cancelled = true
    }
  }, [role])

  if (iosInstall) {
    return (
      <div className="notify-prompt" role="dialog" aria-label="Turn on notifications on iPhone">
        <strong>🔔 Get notifications on your iPhone?</strong>
        <p className="muted small">
          iPhone only delivers notifications to a site added to the Home Screen. Do this once:
        </p>
        <p className="muted small" style={{ margin: '0.4rem 0 0' }}>
          1. Tap Share (the square with an arrow) → Add to Home Screen.
          <br />
          2. Open EK415 from the Home Screen icon.
          <br />
          3. Tap Allow notifications when it asks.
        </p>
        <div className="notify-prompt-actions">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              markPushPrompted()
              setIosInstall(false)
            }}
          >
            Not now
          </button>
        </div>
      </div>
    )
  }

  if (!visible) return null

  async function allow() {
    setBusy(true)
    setError('')
    try {
      await enablePush(role, driverId)
      markPushPrompted()
      setVisible(false)
    } catch (err) {
      setError(err.message || 'Could not turn notifications on.')
    } finally {
      setBusy(false)
    }
  }

  function dismiss() {
    markPushPrompted()
    setVisible(false)
  }

  return (
    <div className="notify-prompt" role="dialog" aria-label="Turn on notifications">
      <strong>🔔 Get notifications on your phone?</strong>
      <p className="muted small">
        {role === 'admin'
          ? 'When a driver messages you, a notification pops up on top of your phone — even with the panel closed.'
          : 'When Faraz posts a new job or replies to you, a notification pops up on top of your phone — even with the portal closed.'}
      </p>
      <IosHint />
      {error && <p className="error small">{error}</p>}
      <div className="notify-prompt-actions">
        <button type="button" className="btn btn-gold btn-small" onClick={allow} disabled={busy}>
          {busy ? 'Turning on…' : 'Allow notifications'}
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={dismiss}>
          Not now
        </button>
      </div>
    </div>
  )
}

export function NotificationSettings({ role, driverId }) {
  const [state, setState] = useState('checking') // checking | on | off | blocked | unsupported
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [testSent, setTestSent] = useState(false)

  const refresh = useCallback(async () => {
    if (!pushSupported()) {
      setState('unsupported')
      return
    }
    const perm = pushPermission()
    if (perm === 'denied') {
      setState('blocked')
      return
    }
    setState((await isPushEnabled()) ? 'on' : 'off')
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function toggle() {
    setBusy(true)
    setError('')
    try {
      if (state === 'on') {
        await disablePush()
      } else {
        await enablePush(role, driverId)
      }
      await refresh()
    } catch (err) {
      setError(err.message || 'Could not change notifications.')
    } finally {
      setBusy(false)
    }
  }

  // Admin only: send a test push to Faraz's own admin devices, so he can
  // prove his phone receives pushes without waiting for a real event.
  async function sendTest() {
    setBusy(true)
    setError('')
    try {
      await api.pushTest()
      setTestSent(true)
    } catch (err) {
      setError(err.message || 'Could not send the test notification.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="notify-settings">
      <div className="notify-settings-row">
        <span>
          <strong>Notifications</strong>
          <span className="muted small" style={{ display: 'block' }}>
            {state === 'checking' && 'Checking…'}
            {state === 'on' && 'On — new jobs and messages pop up on your phone.'}
            {state === 'off' && 'Off — turn on to get job and message alerts.'}
            {state === 'blocked' && 'Blocked in this browser — allow notifications in the browser settings.'}
            {state === 'unsupported' && 'This browser cannot do push notifications — the in-app banner still works.'}
          </span>
        </span>
        {state !== 'unsupported' && state !== 'blocked' && (
          <button type="button" className="btn btn-gold btn-small" onClick={toggle} disabled={busy}>
            {busy ? '…' : state === 'on' ? 'Turn off' : 'Turn on'}
          </button>
        )}
      </div>
      {state === 'blocked' && isIOS() && !isStandalone() && <IosHint />}
      {state === 'off' && isIOS() && !isStandalone() && <IosHint />}
      {state === 'unsupported' && isIOS() && !isStandalone() && <IosHint />}
      {state === 'on' && role === 'admin' && (
        <div style={{ marginTop: '0.5rem' }}>
          <button type="button" className="btn btn-ghost btn-small" onClick={sendTest} disabled={busy}>
            {testSent ? 'Test sent — check your phone' : 'Send test notification'}
          </button>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
