import { useEffect, useRef, useState } from 'react'
import { api, getDriverLogin, setDriverLogin } from '../api.js'
import { showToast } from '../notify.js'
import { fmtMoney, fmtDateTime, fmtDay, fmtWeekRange, groupByDay, sameJSON, scrollMainToTop, sumPay } from '../lib.js'
import LoginPanel from '../components/LoginPanel.jsx'
import { WeekPicker } from './Admin.jsx'

// /driver — Drivers Job Portal (drivers only).
// LOGIN FIRST: a driver enters their USER ID (the one Faraz allotted them —
// or their name, until Faraz sets a User ID) + the personal PIN Faraz gave
// them, and taps Sign In. Faraz sets each driver's User ID and PIN in the
// Admin Drivers tab — a driver with no PIN set yet cannot log in and is
// told to ask Faraz. The login is remembered on the phone (when Remember
// me is on), shown as "Logged in as …", with a Switch option. The PIN
// itself is never stored in the browser.
// OPEN BOARD: all posted jobs show here for every driver — not filtered by
// driver. The logged-in driver taps Accept on any open job; it leaves the
// board and appears under their name in the Estimate tab of the Admin panel
// (and in Admin → Jobs), with its pay. Drivers cannot edit pay or any job
// field — Accept only.
// CONTACT US: a full chat tab — the logged-in driver sees their whole
// conversation with Faraz and sends messages from the input at the bottom.
// Faraz replies from the Admin panel's Inbox tab. One thread per driver:
// a driver only ever sees their own conversation, never other drivers'.
export default function DriverPage() {
  const [drivers, setDrivers] = useState([])
  const [login, setLogin] = useState(() => getDriverLogin())
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [posted, setPosted] = useState([]) // open board — all posted jobs, any driver
  const [accepted, setAccepted] = useState([]) // this driver's accepted jobs
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [acceptingId, setAcceptingId] = useState(null)
  const [view, setView] = useState('board') // 'board' = open jobs, 'mine' = my accepted jobs, 'contact' = message Faraz
  const [contactText, setContactText] = useState('')
  const [sendingContact, setSendingContact] = useState(false)
  const [thread, setThread] = useState([])
  const [threadLoading, setThreadLoading] = useState(false)

  const VIEWS = [
    { id: 'board', label: 'Open Jobs' },
    { id: 'mine', label: 'My Jobs' },
    { id: 'contact', label: 'Contact Us' },
  ]

  const driverId = login?.id || ''

  // The profile side menu (in the app header) talks to this page through
  // events: 'ek415:driver-view' switches sections (My Jobs / Contact Us),
  // 'ek415:driver-login-change' keeps the login state in sync when the
  // driver logs out from the menu.
  useEffect(() => {
    const syncLogin = () => setLogin(getDriverLogin())
    const onView = (e) => {
      if (e.detail === 'board' || e.detail === 'mine' || e.detail === 'contact') {
        setView(e.detail)
        scrollMainToTop()
      }
    }
    window.addEventListener('ek415:driver-login-change', syncLogin)
    window.addEventListener('ek415:driver-view', onView)
    return () => {
      window.removeEventListener('ek415:driver-login-change', syncLogin)
      window.removeEventListener('ek415:driver-view', onView)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([api.listDrivers(), api.listWeeks()])
      .then(([ds, ws]) => {
        if (cancelled) return
        setDrivers(ds)
        setWeeks(ws)
        if (ws.length) setWeek(ws[ws.length - 1].weekStart)
        // Drop a saved login if that driver no longer exists.
        if (login && !ds.some((d) => d.id === login.id)) {
          setDriverLogin(null)
          setLogin(null)
        }
      })
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Open board + my jobs + weeks, silently refreshed every 15s: a job
  // Faraz just posted appears on its own, and an accept or a fulfillment
  // change he made shows up without reloading. No loading flash on polls
  // (the "Loading jobs…" line only ever shows on the very first load), no
  // flicker: state only updates when the fetched data actually changed,
  // and a failed poll is silent — it just tries again next cycle. If a
  // brand-new week appears while the driver is on the newest one, the
  // board follows it so the new jobs are visible at once.
  const boardLoadedOnceRef = useRef(false)
  const weeksRef = useRef([])
  // Baselines for the top-of-screen banners: only jobs/messages that
  // appear AFTER the first load pop up — the ones already there do not.
  const prevPostedIdsRef = useRef(null) // Set of posted job ids, or null until first load
  const prevThreadLastRef = useRef(null) // id of the last chat message seen, or null until first load
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = view
  }, [view])
  useEffect(() => {
    weeksRef.current = weeks
  }, [weeks])

  useEffect(() => {
    if (!week) {
      setPosted([])
      setAccepted([])
      return
    }
    let cancelled = false
    async function load(first) {
      try {
        const [p, a, ws, ms] = await Promise.all([
          api.listJobs({ week, status: 'posted' }),
          driverId ? api.listJobs({ week, status: 'accepted', driverId }) : Promise.resolve([]),
          api.listWeeks(),
          // Background thread check: a reply from Faraz pops up on top of
          // the phone even when the driver is on Open Jobs / My Jobs —
          // the chat tab itself only polls while it is open.
          driverId ? api.getThread(driverId) : Promise.resolve([]),
        ])
        if (cancelled) return
        // New open-board jobs since the last poll → banner on top of the
        // screen ("New job posted: <suburb> — $<pay>"). The first load
        // only sets the baseline — jobs already on the board do not pop.
        if (prevPostedIdsRef.current) {
          const fresh = p.filter((j) => !prevPostedIdsRef.current.has(j.id))
          for (const j of fresh.slice(0, 3)) {
            showToast({
              title: 'New job posted',
              body: `${j.suburb} — ${fmtMoney(j.pay)}`,
              actionLabel: 'View jobs',
              onAction: () => {
                setView('board')
                scrollMainToTop()
              },
            })
          }
        }
        prevPostedIdsRef.current = new Set(p.map((j) => j.id))
        // A new reply from Faraz (last message is his, and it is new) →
        // banner — unless the driver is already looking at the chat.
        const last = ms.length ? ms[ms.length - 1] : null
        if (
          last &&
          last.senderRole === 'admin' &&
          prevThreadLastRef.current !== null &&
          last.id !== prevThreadLastRef.current &&
          viewRef.current !== 'contact'
        ) {
          showToast({
            title: 'New message from Faraz',
            body: last.body.length > 120 ? last.body.slice(0, 120) + '…' : last.body,
            actionLabel: 'Open chat',
            onAction: () => setView('contact'),
          })
        }
        if (last) prevThreadLastRef.current = last.id
        setPosted((prev) => (sameJSON(prev, p) ? prev : p))
        setAccepted((prev) => (sameJSON(prev, a) ? prev : a))
        const prevWeeks = weeksRef.current
        weeksRef.current = ws
        setWeeks((prev) => (sameJSON(prev, ws) ? prev : ws))
        const prevLatest = prevWeeks[prevWeeks.length - 1]?.weekStart
        const nextLatest = ws[ws.length - 1]?.weekStart
        if (prevLatest && nextLatest && nextLatest !== prevLatest && week === prevLatest) {
          setWeek(nextLatest)
        }
      } catch {
        // Silent: a failed background poll just tries again next cycle.
      } finally {
        if (!cancelled && first) setLoading(false)
      }
    }
    if (!boardLoadedOnceRef.current) {
      boardLoadedOnceRef.current = true
      setLoading(true)
      load(true)
    } else {
      load(false)
    }
    const timer = setInterval(() => load(false), 15000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [driverId, week])

  // Driver sign-in (User ID + PIN) via the shared login panel. On success
  // the driver is remembered (localStorage when Remember me is on,
  // sessionStorage when it is off) and the page greets them.
  function doDriverLogin(driver, remember) {
    setDriverLogin(driver, remember)
    setLogin({ id: driver.id, name: driver.name, username: driver.username || null, phone: driver.phone || '' })
    window.dispatchEvent(new Event('ek415:driver-login-change'))
    setNotice(`Welcome, ${driver.name} — pick any open job below and accept it.`)
  }

  function switchDriver() {
    setDriverLogin(null)
    setLogin(null)
    setAccepted([])
    setNotice('')
    window.dispatchEvent(new Event('ek415:driver-login-change'))
  }

  async function accept(job) {
    setError('')
    setNotice('')
    if (!driverId) {
      setError('Log in above first, then accept a job.')
      return
    }
    setAcceptingId(job.id)
    try {
      const updated = await api.acceptJob(job.id, driverId)
      setPosted((js) => js.filter((j) => j.id !== job.id))
      setAccepted((js) => [...js, updated].sort((a, b) => (a.date < b.date ? -1 : 1)))
      setNotice(`Accepted — ${job.suburb} ${fmtMoney(job.pay)} is now under your name in the Admin panel.`)
    } catch (err) {
      setError(err.status === 409 ? 'That job was already accepted by someone else.' : err.message)
    } finally {
      setAcceptingId(null)
    }
  }

  // The full-screen chat sits above everything (including the bottom
  // bar), so lock the page behind it while it is open.
  useEffect(() => {
    if (view !== 'contact') return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [view])

  // Contact Us chat: load the driver's own thread when the tab opens and
  // refresh it every 10 seconds while it stays open, so Faraz's replies
  // appear without the driver having to reload. Opening the tab marks
  // Faraz's replies as read.
  useEffect(() => {
    if (view !== 'contact' || !driverId) {
      setThread([])
      return
    }
    let cancelled = false
    let timer = null
    async function load() {
      setThreadLoading(true)
      try {
        const ms = await api.getThread(driverId)
        if (!cancelled) setThread(ms)
      } catch (err) {
        if (!cancelled) setError(err.message)
      } finally {
        if (!cancelled) setThreadLoading(false)
      }
    }
    load()
    api.markThreadRead(driverId).catch(() => {})
    timer = setInterval(() => {
      api
        .getThread(driverId)
        .then((ms) => !cancelled && setThread((prev) => (sameJSON(prev, ms) ? prev : ms)))
        .catch(() => {})
    }, 10000)
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [view, driverId])

  const driver = drivers.find((d) => d.id === driverId)

  async function sendContact(e) {
    e.preventDefault()
    setError('')
    if (!driverId) {
      setError('Log in above first, then send a message.')
      return
    }
    if (!contactText.trim()) return setError('Write a message first.')
    setSendingContact(true)
    try {
      const sent = await api.sendMessage(driverId, contactText.trim())
      setThread((ms) => [...ms, sent])
      setContactText('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSendingContact(false)
    }
  }
  const selectedWeek = weeks.find((w) => w.weekStart === week)
  const owed = sumPay(accepted.filter((j) => j.paymentStatus === 'owed'))
  const acceptedGroups = groupByDay(accepted)

  return (
    <section className="page page-driver">
      {/* Shared portal hero — the SAME new-design header as the landing
          page (gold EK monogram, EK415, tagline). The old "Drivers Job
          Portal" heading + compact login card used to live here, which is
          why a remembered login landed on a completely different-looking
          old page. */}
      <div className="portal-hero">
        <span className="login-monogram" aria-hidden="true">EK</span>
        <span className="portal-hero-name">EK415</span>
        <span className="portal-hero-tag">Driver Jobs · Airport Runs</span>
        {login && <span className="portal-hero-who">Logged in as {login.name}</span>}
      </div>
      <p className="muted" style={{ textAlign: 'center' }}>
        Log in with your User ID and the personal PIN Faraz gave you, then accept any open job. Accepted jobs move to
        your name in the Admin panel. You cannot change pay or any job details.
      </p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {login ? (
        <div className="card login-card">
          <div className="login-state">
            <span>
              Logged in as <strong className="gold">{login.name}</strong>
              {login.username ? <span className="muted"> · @{login.username}</span> : null}
              {login.phone ? <span className="muted"> · {login.phone}</span> : null}
            </span>
            <button type="button" className="btn btn-outline btn-small" onClick={switchDriver}>
              Switch
            </button>
          </div>
        </div>
      ) : (
        // Full new-design login panel (hero + User ID + PIN), NOT the old
        // compact card — same panel as the landing page.
        <LoginPanel initialRole="driver" lockRole onDriverLogin={doDriverLogin} />
      )}

      <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
      {selectedWeek && (
        <p className="muted">
          {selectedWeek.label} · {fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd)}
        </p>
      )}

      {loading && <p className="muted">Loading jobs…</p>}

      <div className="tab-bar" role="tablist" aria-label="Driver sections">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            className={view === v.id ? 'tab active' : 'tab'}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </div>

      {view === 'board' && (
        <div className="card">
          <h3>Open jobs ({posted.length})</h3>
        {!login && <p className="muted">Log in above to accept a job.</p>}
        {posted.length === 0 ? (
          <p className="muted">No open jobs — check back soon, or pick another week above.</p>
        ) : (
          <ul className="job-cards">
            {posted.map((job) => (
              <li key={job.id} className="job-card">
                <div className="job-card-main">
                  <strong className="suburb">{job.suburb}</strong>
                  <span className="muted">
                    {fmtDay(job.date)}
                    {job.time ? ` · ${job.time}` : ''}
                  </span>
                  <span>
                    {job.pickup ? `${job.pickup} → ` : ''}
                    {job.dropoff || '—'}
                  </span>
                  {job.details && <span className="muted small">{job.details}</span>}
                  <span className="badge posted">Not accepted yet</span>
                </div>
                <div className="job-card-side">
                  <span className="money big">{fmtMoney(job.pay)}</span>
                  <button
                    type="button"
                    className="btn btn-gold btn-big"
                    disabled={acceptingId === job.id || !login}
                    title={login ? 'Accept this job' : 'Log in above first'}
                    onClick={() => accept(job)}
                  >
                    {acceptingId === job.id ? 'Accepting…' : 'Accept'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        </div>
      )}

      {view === 'mine' && driver && (
        <>
          <div className="stat-row">
            <div className="stat">
              <span>Accepted this week</span>
              <strong>
                {accepted.length} jobs · {fmtMoney(sumPay(accepted))}
              </strong>
            </div>
            <div className="stat">
              <span>Total owed to you (this week)</span>
              <strong className="gold">{fmtMoney(owed)}</strong>
            </div>
          </div>

          <div className="card">
            <h3>Your accepted jobs ({accepted.length})</h3>
            <p className="muted small">GNF = Job not fulfilled. Faraz marks a job Fulfilled in the Admin panel once it is done.</p>
            {accepted.length === 0 ? (
              <p className="muted">Nothing accepted yet in this week.</p>
            ) : (
              acceptedGroups.map((g) => (
                <div key={g.date} className="day-group">
                  <div className="day-head">
                    <span>{fmtDay(g.date)}</span>
                    <span>
                      {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''} · {fmtMoney(g.total)}
                    </span>
                  </div>
                  <div className="table-scroll"><table className="jobs-table">
                    <thead>
                      <tr>
                        <th>Route / suburb</th>
                        <th>Time</th>
                        <th>Pay</th>
                        <th>Payment</th>
                        <th>Fulfilled</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.jobs.map((job) => (
                        <tr key={job.id}>
                          <td className="wrap">
                            {job.pickup ? `${job.pickup} → ` : ''}
                            {job.dropoff || job.suburb}
                            <span className="muted"> · {job.suburb}</span>
                            {job.details && <div className="muted small">{job.details}</div>}
                          </td>
                          <td className="time">{job.time || '—'}</td>
                          <td className="money">{fmtMoney(job.pay)}</td>
                          <td>
                            <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</span>
                          </td>
                          <td>
                            {/* Fulfillment — always one of the two states,
                                never blank. "GNF" is the short label for
                                "Job not fulfilled" (the full wording
                                overflowed the card on a phone); it stays
                                until Faraz marks it fulfilled in the Admin
                                panel; the silent refresh flips it to
                                "Fulfilled" on its own. */}
                            {job.fulfilled ? (
                              <span className="badge fulfilled">Fulfilled</span>
                            ) : (
                              <span className="badge not-fulfilled" title="Job not fulfilled">GNF</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {view === 'mine' && !driver && (
        <div className="card">
          <p className="muted">Log in above to see the jobs you accepted.</p>
        </div>
      )}

      {view === 'contact' && (
        <div className="chat-fullscreen">
          <div className="chat-fullscreen-head">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setView('board')}>
              ← Back
            </button>
            <div className="chat-fullscreen-title">
              <strong>Contact Us</strong>
              <span className="muted small">Faraz · EK415</span>
            </div>
          </div>
          {!login ? (
            <div className="chat-fullscreen-empty">
              <p className="muted">Log in with your User ID + PIN to chat with Faraz.</p>
              <button type="button" className="btn btn-gold" onClick={() => setView('board')}>
                Go to log in
              </button>
            </div>
          ) : (
            <>
              <p className="muted small chat-fullscreen-note">Your conversation with Faraz — only you and Faraz see it.</p>
              {threadLoading && thread.length === 0 ? (
                <p className="muted">Loading conversation…</p>
              ) : thread.length === 0 ? (
                <p className="muted">No messages yet — say hello below.</p>
              ) : (
                <ul className="chat-list chat-fullscreen-list">
                  {thread.map((m) => (
                    <li key={m.id} className={m.senderRole === 'driver' ? 'chat-msg me' : 'chat-msg them'}>
                      <span className="chat-who">{m.senderRole === 'driver' ? 'You' : 'Faraz'}</span>
                      <span className="chat-body">{m.body}</span>
                      <span className="chat-time">{fmtDateTime(m.createdAt)}</span>
                      {/* Read receipt — driver's own messages only: "Sent"
                          until Faraz opens the thread, then "View". The
                          thread refreshes every 10s, so the status flips
                          without reloading. */}
                      {m.senderRole === 'driver' && (
                        <span className="chat-status">{m.isRead ? 'View' : 'Sent'}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form className="chat-input" onSubmit={sendContact}>
                <input
                  type="text"
                  value={contactText}
                  onChange={(e) => setContactText(e.target.value)}
                  placeholder="Type a message to Faraz…"
                  maxLength={2000}
                  required
                />
                <button type="submit" className="btn btn-gold" disabled={sendingContact}>
                  {sendingContact ? 'Sending…' : 'Send'}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Mobile bottom bar: same three sections, fixed at the bottom so drivers
          can switch one-handed without scrolling back up. On phones the top
          tab row hides and this bar takes over (see index.css). */}
      <nav className="bottombar" aria-label="Driver sections">
        <div className="bottombar-inner">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-current={view === v.id ? 'page' : undefined}
              className={view === v.id ? 'active' : ''}
              onClick={() => {
                setView(v.id)
                scrollMainToTop()
              }}
            >
              {v.label}
            </button>
          ))}
        </div>
      </nav>
    </section>
  )
}
