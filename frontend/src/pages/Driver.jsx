import { useEffect, useState } from 'react'
import { api, getDriverLogin, setDriverLogin } from '../api.js'
import { fmtMoney, fmtDateTime, fmtDay, fmtWeekRange, groupByDay, sumPay } from '../lib.js'
import { WeekPicker } from './Admin.jsx'

// /driver — Drivers Job Portal (drivers only).
// LOGIN FIRST: a driver enters their NAME + the personal PIN Faraz gave
// them, and taps Enter. Faraz sets each driver's PIN in the Admin Drivers
// tab — a driver with no PIN set yet cannot log in and is told to ask
// Faraz. The login is remembered on the phone, shown as "Logged in as …",
// with a Switch option. The PIN itself is never stored in the browser.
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
  const [loginName, setLoginName] = useState('')
  const [loginPin, setLoginPin] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)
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

  // Open board loads for the week whether or not a driver is logged in;
  // the driver's own accepted jobs load once they log in.
  useEffect(() => {
    if (!week) {
      setPosted([])
      setAccepted([])
      return
    }
    let cancelled = false
    setLoading(true)
    Promise.all([
      api.listJobs({ week, status: 'posted' }),
      driverId ? api.listJobs({ week, status: 'accepted', driverId }) : Promise.resolve([]),
    ])
      .then(([p, a]) => {
        if (cancelled) return
        setPosted(p)
        setAccepted(a)
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [driverId, week])

  async function doLogin(e) {
    e.preventDefault()
    setError('')
    setNotice('')
    if (!loginName.trim()) return setError('Enter your name.')
    if (!loginPin.trim()) return setError('Enter your login PIN.')
    setLoggingIn(true)
    try {
      const driver = await api.loginDriver(loginName.trim(), loginPin.trim())
      setDriverLogin(driver)
      setLogin({ id: driver.id, name: driver.name, phone: driver.phone || '' })
      setLoginName('')
      setLoginPin('')
      setNotice(`Welcome, ${driver.name} — pick any open job below and accept it.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoggingIn(false)
    }
  }

  function switchDriver() {
    setDriverLogin(null)
    setLogin(null)
    setAccepted([])
    setNotice('')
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
        .then((ms) => !cancelled && setThread(ms))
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
      <p className="eyebrow">Drivers · Open board</p>
      <h2>Drivers Job Portal</h2>
      <p className="muted">
        Log in with your name and the personal PIN Faraz gave you, then accept any open job. Accepted jobs move to
        your name in the Admin panel. You cannot change pay or any job details.
      </p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="card login-card">
        {login ? (
          <div className="login-state">
            <span>
              Logged in as <strong className="gold">{login.name}</strong>
              {login.phone ? <span className="muted"> · {login.phone}</span> : null}
            </span>
            <button type="button" className="btn btn-outline btn-small" onClick={switchDriver}>
              Switch
            </button>
          </div>
        ) : (
          <form className="login-form" onSubmit={doLogin}>
            <h3>Driver login</h3>
            <div className="form-grid">
              <label>
                Your name *
                <input
                  type="text"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="e.g. Ghuman"
                  autoComplete="name"
                  required
                />
              </label>
              <label>
                Your login PIN *
                <input
                  type="password"
                  value={loginPin}
                  onChange={(e) => setLoginPin(e.target.value)}
                  placeholder="PIN Faraz gave you"
                  autoComplete="current-password"
                  required
                />
              </label>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-gold btn-big" disabled={loggingIn}>
                {loggingIn ? 'Entering…' : 'Enter'}
              </button>
            </div>
            <p className="muted small">
              No PIN yet? Ask Faraz — he sets each driver&apos;s PIN in the Admin panel and gives it to you personally.
            </p>
          </form>
        )}
      </div>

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
                            <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus}</span>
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
        <div className="card chat-card">
          <h3>Contact Us</h3>
          {!login ? (
            <p className="muted">Log in above to chat with Faraz.</p>
          ) : (
            <>
              <p className="muted small">Your conversation with Faraz — only you and Faraz see it.</p>
              {threadLoading && thread.length === 0 ? (
                <p className="muted">Loading conversation…</p>
              ) : thread.length === 0 ? (
                <p className="muted">No messages yet — say hello below.</p>
              ) : (
                <ul className="chat-list">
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
                window.scrollTo(0, 0)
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
