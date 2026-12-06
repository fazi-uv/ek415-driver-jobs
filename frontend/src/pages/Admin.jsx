import { useCallback, useEffect, useRef, useState } from 'react'
import { api, hasPin, setPin } from '../api.js'
import { fmtMoney, fmtDateTime, fmtDay, fmtWeekRange, groupByDay, mondayOf, sameJSON, sumPay } from '../lib.js'
import JobForm from '../components/JobForm.jsx'
import PinBar from '../components/PinBar.jsx'
import SuburbInput from '../components/SuburbInput.jsx'
import { EstimateView } from './Estimate.jsx'

// /admin — Faraz only. PIN gate, then five tabs, one section at a time:
// Post Job · Drivers · Jobs · Estimate (the full Estimate view embedded) ·
// Messages (all drivers, with a notification badge on any driver with
// unread messages; tap a driver to open the chat). Nothing is all jumbled
// on one long page — each tab shows only its section. Estimate lives ONLY
// here — there is no standalone /estimate portal (two portals only: Admin
// + Driver).
// Posted jobs go to the open board in the Drivers Job Portal — any driver
// can accept one. Accepted jobs are saved in D1 and show here under the
// accepting driver's name, with pay and time.
// DRIVER LOGINS: every driver has a personal login PIN, set by Faraz in the
// Drivers tab — a PIN box sits in front of every driver row, showing the
// current PIN and a Set button. Faraz gives each driver their name + PIN
// personally; the driver logs in with it in the Drivers tab. PINs are only
// ever fetched/shown in this admin panel (admin PIN required).
// MESSAGES: the admin menu's Messages section lists ALL drivers — every
// driver, not just ones who messaged. A driver with unread messages shows a
// notification badge on their row. Tapping a driver opens the two-way chat
// with them; Faraz replies there and the driver sees the reply in their
// Contact Us tab. One thread per driver, always.
const TABS = [
  { id: 'post', label: 'Post Job' },
  { id: 'drivers', label: 'Drivers' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'messages', label: 'Messages' },
]

// Short two-tone "tun" ding via the Web Audio API — no audio file needed.
// Browsers only allow sound after the user has interacted with the page,
// so the AudioContext is created on the first tap (see ensureAudio in
// AdminPage). Sound is a nice-to-have — the unread badge always works.
function playDing(ctx) {
  try {
    const now = ctx.currentTime
    ;[880, 1318.5].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = now + i * 0.14
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(0.22, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.2)
    })
  } catch {
    // Ignore — the badge still shows without sound.
  }
}

export default function AdminPage() {
  const [unlocked, setUnlocked] = useState(hasPin())
  const [pinError, setPinError] = useState('')
  const [tab, setTab] = useState('post')
  const [drivers, setDrivers] = useState([])
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [posting, setPosting] = useState(false)
  const [editingJob, setEditingJob] = useState(null) // job being edited
  const [editingDriver, setEditingDriver] = useState(null) // driver being edited
  const [threads, setThreads] = useState([]) // driver chat threads (admin Messages section)
  const [unreadCount, setUnreadCount] = useState(0)
  const [selectedThread, setSelectedThread] = useState(null) // driverId of the open chat
  const [threadMessages, setThreadMessages] = useState([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  // Message sound: on by default, remembered on this device. The ding
  // plays only when the unread count RISES (a new message arrived while
  // the panel is open) — never on every poll, and never for messages
  // that were already there when the panel opened.
  const [soundOn, setSoundOn] = useState(() => {
    try {
      return localStorage.getItem('ek415-admin-sound') !== '0'
    } catch {
      return true
    }
  })
  const soundOnRef = useRef(soundOn)
  const audioCtxRef = useRef(null)
  const prevUnreadRef = useRef(null)

  // Unlock audio on the first tap/click anywhere — browsers block sound
  // until the user has interacted with the page. After that, new-message
  // dings can play. If the panel is closed, no sound is expected; the
  // badge is what shows on return.
  function ensureAudio() {
    try {
      if (!audioCtxRef.current) {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) return
        audioCtxRef.current = new AC()
      }
      if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume().catch(() => {})
    } catch {
      // Audio unavailable — the badge still works.
    }
  }

  useEffect(() => {
    window.addEventListener('pointerdown', ensureAudio)
    return () => window.removeEventListener('pointerdown', ensureAudio)
  }, [])

  // The profile side menu (in the app header) locks the panel: clear the
  // PIN and drop back to the PIN gate.
  useEffect(() => {
    const lock = () => {
      setPin('')
      setUnlocked(false)
      setPinError('')
    }
    window.addEventListener('ek415:admin-lock', lock)
    return () => window.removeEventListener('ek415:admin-lock', lock)
  }, [])

  function toggleSound() {
    const next = !soundOn
    setSoundOn(next)
    soundOnRef.current = next
    try {
      localStorage.setItem('ek415-admin-sound', next ? '1' : '0')
    } catch {
      // Ignore — the toggle still works for this session.
    }
    if (next) {
      ensureAudio()
      if (audioCtxRef.current && audioCtxRef.current.state === 'running') playDing(audioCtxRef.current)
    }
  }

  // If a write comes back 401 the PIN was wrong — drop back to the gate.
  function handleAuthError(err) {
    if (err.status === 401) {
      setPin('')
      setUnlocked(false)
      setPinError('Wrong PIN — please try again.')
      return true
    }
    return false
  }

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [ds, ws] = await Promise.all([api.listDrivers(true), api.listWeeks()])
      setDrivers(ds)
      setWeeks(ws)
      if (!week && ws.length) setWeek(ws[ws.length - 1].weekStart)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [week])

  useEffect(() => {
    if (unlocked) loadAll()
  }, [unlocked, loadAll])

  // Messages: load driver chat threads when the panel opens, and refresh
  // them every 15 seconds while the panel stays open, so the unread badge
  // and the drivers list stay current on every tab. When the unread count
  // RISES (a new driver message arrived), play the "tun" ding — once per
  // new message, never on every poll. The first load only sets the
  // baseline, so messages that were already there do not ding.
  // `quiet` = a background poll: it never flashes an error (a failed poll
  // just tries again next cycle), and state only updates when the data
  // actually changed, so the list never flickers or re-renders for
  // nothing. The badge and the ding still run off the fresh response, so
  // new messages stay noticeable.
  const loadThreads = useCallback(async (quiet = false) => {
    try {
      const ts = await api.listThreads()
      setThreads((prev) => (sameJSON(prev, ts.threads) ? prev : ts.threads))
      setUnreadCount(ts.unreadCount)
      if (prevUnreadRef.current === null) {
        prevUnreadRef.current = ts.unreadCount
      } else if (ts.unreadCount > prevUnreadRef.current) {
        prevUnreadRef.current = ts.unreadCount
        if (soundOnRef.current && audioCtxRef.current && audioCtxRef.current.state === 'running') {
          playDing(audioCtxRef.current)
        }
      } else {
        prevUnreadRef.current = ts.unreadCount
      }
    } catch (err) {
      if (!handleAuthError(err) && !quiet) setError(err.message)
    }
  }, [])

  useEffect(() => {
    if (!unlocked) return
    loadThreads()
    const timer = setInterval(() => loadThreads(true), 15000)
    return () => clearInterval(timer)
  }, [unlocked, loadThreads])

  // Open one driver's thread: load it, mark their messages read, and
  // refresh the threads list so the unread badge clears.
  async function openThread(driverId) {
    setSelectedThread(driverId)
    setThreadMessages([])
    setThreadLoading(true)
    try {
      const ms = await api.getThread(driverId, true)
      setThreadMessages(ms)
      await api.markThreadRead(driverId, true)
      const ts = await api.listThreads()
      setThreads(ts.threads)
      setUnreadCount(ts.unreadCount)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    } finally {
      setThreadLoading(false)
    }
  }

  // Refresh the open thread every 10 seconds while it stays open, so new
  // driver messages appear without Faraz having to reload. Silent: state
  // only updates when the thread actually changed, and a failed poll is
  // swallowed (next cycle retries).
  useEffect(() => {
    if (!unlocked || tab !== 'messages' || !selectedThread) return
    const timer = setInterval(() => {
      api
        .getThread(selectedThread, true)
        .then((ms) => setThreadMessages((prev) => (sameJSON(prev, ms) ? prev : ms)))
        .catch(() => {})
    }, 10000)
    return () => clearInterval(timer)
  }, [unlocked, tab, selectedThread])

  async function sendReply(e) {
    e.preventDefault()
    if (!selectedThread || !replyText.trim()) return
    setSendingReply(true)
    try {
      const sent = await api.sendAdminReply(selectedThread, replyText.trim())
      setThreadMessages((ms) => [...ms, sent])
      setReplyText('')
      const ts = await api.listThreads()
      setThreads(ts.threads)
      setUnreadCount(ts.unreadCount)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    } finally {
      setSendingReply(false)
    }
  }

  // Jobs + weeks, silently refreshed every 15s while the panel is open:
  // a job a driver just accepted, or a week that just appeared, shows up
  // on its own. No loading indicator on polls, no error flash — a failed
  // poll just retries next cycle — and state only updates when the data
  // actually changed, so the list never flickers or jumps while Faraz is
  // looking at it.
  useEffect(() => {
    if (!unlocked || !week) return
    let cancelled = false
    async function load() {
      try {
        const [js, ws] = await Promise.all([api.listJobs({ week }), api.listWeeks()])
        if (cancelled) return
        setJobs((prev) => (sameJSON(prev, js) ? prev : js))
        setWeeks((prev) => (sameJSON(prev, ws) ? prev : ws))
      } catch {
        // Silent: a failed background poll just tries again next cycle.
      }
    }
    load()
    const timer = setInterval(load, 15000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [unlocked, week])

  async function postJobs(rows, { reset }) {
    setError('')
    setNotice('')
    setPosting(true)
    try {
      for (const row of rows) await api.createJob(row)
      setNotice(rows.length > 1 ? `${rows.length} jobs posted to drivers.` : 'Job posted — drivers can see it now.')
      reset()
      const [ds, ws] = await Promise.all([api.listDrivers(true), api.listWeeks()])
      setDrivers(ds)
      setWeeks(ws)
      // Switch the Jobs view to the posted job's week, so the new job is
      // visible at once instead of staying hidden under the old week.
      const postedWeek = rows.length ? mondayOf(rows[0].date) : null
      const targetWeek = postedWeek || week || ws[ws.length - 1]?.weekStart
      if (postedWeek && postedWeek !== week) setWeek(postedWeek)
      const js = await api.listJobs({ week: targetWeek })
      setJobs(js)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    } finally {
      setPosting(false)
    }
  }

  // Job fulfillment: Faraz taps "Job fulfilled" / "Job not fulfilled" on
  // an accepted job. The driver sees the same state in My Jobs ("Fulfilled"
  // or the persistent "Job not fulfilled"). Only a done/not-done marker —
  // pay, owed/paid and the estimate totals never change.
  async function setJobFulfilled(job, fulfilled) {
    if (job.fulfilled === fulfilled) return
    try {
      const updated = await api.setFulfilled(job.id, fulfilled)
      setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)))
      setNotice(
        updated.fulfilled
          ? `Marked fulfilled — ${updated.suburb} ${fmtMoney(updated.pay)}.`
          : `Marked not fulfilled — ${updated.suburb} ${fmtMoney(updated.pay)}.`,
      )
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  async function deleteJob(job) {
    if (!window.confirm(`Delete this job?\n${job.driverName || 'Not accepted yet'} — ${job.suburb} — ${fmtMoney(job.pay)}`)) return
    try {
      await api.deleteJob(job.id)
      setJobs((js) => js.filter((j) => j.id !== job.id))
      setNotice('Job deleted.')
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  async function deleteDriver(driver) {
    if (!window.confirm(`Delete driver ${driver.name}? This only works if they have no jobs.`)) return
    try {
      await api.deleteDriver(driver.id)
      setDrivers((ds) => ds.filter((d) => d.id !== driver.id))
      setNotice(`Driver ${driver.name} deleted.`)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  // Set/change/clear one driver's login PIN, right from their row. The PIN
  // box in front of every driver is the only place PINs are managed.
  async function saveDriverPin(id, pin) {
    try {
      const updated = await api.updateDriver(id, { pin })
      setDrivers((ds) => ds.map((x) => (x.id === id ? updated : x)))
      setNotice(pin ? `Login PIN set for ${updated.name} — give it to them personally.` : `Login PIN removed for ${updated.name}.`)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  const selectedWeek = weeks.find((w) => w.weekStart === week)
  const dayGroups = groupByDay(jobs)
  const weekTotal = sumPay(jobs)

  if (!unlocked) {
    return (
      <section className="page page-admin">
        <p className="eyebrow">Faraz · Admin</p>
        <h2>Admin Portal</h2>
        <p className="muted">Faraz only. Enter the admin PIN to manage drivers and jobs.</p>
        {pinError && <p className="error">{pinError}</p>}
        <PinBar locked onUnlock={() => setUnlocked(true)} />
      </section>
    )
  }

  return (
    <section className="page page-admin">
      <p className="eyebrow">Faraz · Admin</p>
      <div className="page-head">
        <h2>Admin Portal</h2>
        <div className="page-head-actions">
          <button
            type="button"
            className="btn btn-outline btn-small"
            onClick={toggleSound}
            title={soundOn ? 'Mute the new-message sound' : 'Unmute the new-message sound'}
          >
            Sound: {soundOn ? 'On' : 'Off'}
          </button>
          <PinBar onUnlock={() => setUnlocked(true)} />
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {loading && <p className="muted">Loading…</p>}

      <div className="tab-bar" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'messages' && unreadCount > 0 && <span className="tab-badge">{unreadCount}</span>}
          </button>
        ))}
      </div>

      {tab === 'post' && (
        <div className="card">
          <h3>Post a job</h3>
          <p className="muted small">Posted jobs appear on the open board in the Drivers Job Portal — any driver can accept one.</p>
          <JobForm showDriver={false} onSubmit={postJobs} submitLabel="Post job" submitting={posting} />
        </div>
      )}

      {tab === 'drivers' && (
        <>
          <div className="card">
            <h3>Add driver</h3>
            <DriverForm
              onSave={async (data) => {
                try {
                  const d = await api.createDriver(data)
                  setDrivers((ds) => [...ds, d])
                  setNotice(`Driver ${d.name} added.`)
                } catch (err) {
                  if (!handleAuthError(err)) setError(err.message)
                }
              }}
            />
          </div>
          <div className="card">
            <h3>Drivers ({drivers.length})</h3>
            <p className="muted small">
              Each driver logs in with their name + a personal PIN. Set the PIN in the box in front of each driver —
              it is shown here so you can give it to them personally.
            </p>
            {drivers.length === 0 ? (
              <p className="muted">No drivers yet — add one above.</p>
            ) : (
              <ul className="driver-list">
                {drivers.map((d) => (
                  <li key={d.id}>
                    {editingDriver?.id === d.id ? (
                      <DriverForm
                        initial={d}
                        onSave={async (data) => {
                          try {
                            const updated = await api.updateDriver(d.id, data)
                            setDrivers((ds) => ds.map((x) => (x.id === d.id ? updated : x)))
                            setEditingDriver(null)
                            setNotice(`Driver ${updated.name} updated.`)
                          } catch (err) {
                            if (!handleAuthError(err)) setError(err.message)
                          }
                        }}
                        onCancel={() => setEditingDriver(null)}
                      />
                    ) : (
                      <>
                        <div className="driver-line">
                          <strong>{d.name}</strong>
                          {d.vehicle && <span className="muted"> · {d.vehicle}</span>}
                          {d.phone && <span className="muted"> · {d.phone}</span>}
                          {d.notes && <span className="muted"> · {d.notes}</span>}
                        </div>
                        <DriverPinBox driver={d} onSavePin={saveDriverPin} />
                        <div className="row-actions">
                          <button type="button" className="btn btn-outline btn-small" onClick={() => setEditingDriver(d)}>
                            Edit
                          </button>
                          <button type="button" className="btn btn-danger btn-small" onClick={() => deleteDriver(d)}>
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {tab === 'jobs' && (
        <div className="card">
          <h3>All jobs by week</h3>
          <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
          {selectedWeek && (
            <p className="muted">
              {selectedWeek.label} · {fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd)} · {jobs.length} jobs ·{' '}
              <strong className="gold">{fmtMoney(weekTotal)}</strong>
            </p>
          )}
          {jobs.length === 0 ? (
            <p className="muted">No jobs in this week yet.</p>
          ) : (
            dayGroups.map((g) => (
              <div key={g.date} className="day-group">
                <div className="day-head">
                  <span>{fmtDay(g.date)}</span>
                  <span>
                    {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''} · {fmtMoney(g.total)}
                  </span>
                </div>
                <div className="table-scroll">
                  <table className="jobs-table">
                    <thead>
                      <tr>
                        <th>Accepted by</th>
                        <th>Route / suburb</th>
                        <th>Time</th>
                        <th>Pay</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.jobs.map((job) => (
                        <tr key={job.id}>
                          <td>
                            {job.status === 'accepted' ? (
                              <span>
                                Accepted by <strong className="gold">{job.driverName}</strong>
                                {/* Fulfillment switch — two options, the
                                    current one highlighted. Only Faraz
                                    controls it; the driver sees the same
                                    state in My Jobs. */}
                                <span className="fulfill-switch" role="group" aria-label={`Fulfillment for ${job.suburb} job`}>
                                  <button
                                    type="button"
                                    className={job.fulfilled ? 'fulfill-opt' : 'fulfill-opt active'}
                                    aria-pressed={!job.fulfilled}
                                    onClick={() => setJobFulfilled(job, false)}
                                  >
                                    Job not fulfilled
                                  </button>
                                  <button
                                    type="button"
                                    className={job.fulfilled ? 'fulfill-opt active' : 'fulfill-opt'}
                                    aria-pressed={job.fulfilled}
                                    onClick={() => setJobFulfilled(job, true)}
                                  >
                                    Job fulfilled
                                  </button>
                                </span>
                              </span>
                            ) : (
                              <span className="muted">Not accepted yet</span>
                            )}
                          </td>
                          <td className="wrap">
                            {job.pickup ? `${job.pickup} → ` : ''}
                            {job.dropoff || job.suburb}
                            <span className="muted"> · {job.suburb}</span>
                            {job.details && <div className="muted small">{job.details}</div>}
                          </td>
                          <td className="time">{job.time || '—'}</td>
                          <td className="money">{fmtMoney(job.pay)}</td>
                          <td>
                            <span className={`badge ${job.status}`}>{job.status}</span>{' '}
                            <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus}</span>
                          </td>
                          <td className="row-actions">
                            <button type="button" className="btn btn-outline btn-small" onClick={() => setEditingJob(job)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-danger btn-small" onClick={() => deleteJob(job)}>
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'estimate' && (
        <div className="estimate-embed">
          <EstimateView
            adminMode
            onAuthError={() => {
              setPin('')
              setUnlocked(false)
              setPinError('Wrong PIN — please try again.')
            }}
          />
        </div>
      )}

      {tab === 'messages' && (
        <div className="card">
          <h3>
            Messages
            {unreadCount > 0 && <span className="tab-badge"> {unreadCount} unread</span>}
          </h3>
          {selectedThread ? (
            <div className="chat-view">
              <div className="chat-view-head">
                <button type="button" className="btn btn-outline btn-small" onClick={() => setSelectedThread(null)}>
                  ← All conversations
                </button>
                <strong>{threads.find((t) => t.driverId === selectedThread)?.driverName || 'Driver'}</strong>
              </div>
              {threadLoading && threadMessages.length === 0 ? (
                <p className="muted">Loading conversation…</p>
              ) : threadMessages.length === 0 ? (
                <p className="muted">No messages in this conversation yet.</p>
              ) : (
                <ul className="chat-list">
                  {threadMessages.map((m) => (
                    <li key={m.id} className={m.senderRole === 'admin' ? 'chat-msg me' : 'chat-msg them'}>
                      <span className="chat-who">
                        {m.senderRole === 'admin'
                          ? 'You'
                          : threads.find((t) => t.driverId === selectedThread)?.driverName || 'Driver'}
                      </span>
                      <span className="chat-body">{m.body}</span>
                      <span className="chat-time">{fmtDateTime(m.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <form className="chat-input" onSubmit={sendReply}>
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply to this driver…"
                  maxLength={2000}
                  required
                />
                <button type="submit" className="btn btn-gold" disabled={sendingReply}>
                  {sendingReply ? 'Sending…' : 'Send'}
                </button>
              </form>
            </div>
          ) : (
            <>
              <p className="muted small">
                All drivers — tap one to open the chat with them. Drivers with unread messages show a notification
                badge on their row.
              </p>
              {threads.length === 0 ? (
                <p className="muted">No drivers yet.</p>
              ) : (
                <ul className="thread-list">
                  {threads.map((t) => (
                    <li key={t.driverId}>
                      <button type="button" className="thread-item" onClick={() => openThread(t.driverId)}>
                        <span className="thread-name">
                          <strong>{t.driverName}</strong>
                          {t.unreadCount > 0 && <span className="tab-badge">{t.unreadCount}</span>}
                        </span>
                        <span className="thread-last">{t.lastBody || 'No messages yet'}</span>
                        <span className="muted small">
                          {t.messageCount > 0 ? (
                            <>
                              {fmtDateTime(t.lastAt)} · {t.messageCount} message{t.messageCount !== 1 ? 's' : ''}
                            </>
                          ) : (
                            'Tap to start the conversation'
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {/* Mobile bottom bar: same five sections, fixed at the bottom so Faraz
          can switch without scrolling back up. On phones the top tab row
          hides and this bar takes over (see index.css). */}
      <nav className="bottombar" aria-label="Admin sections">
        <div className="bottombar-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? 'page' : undefined}
              className={tab === t.id ? 'active' : ''}
              onClick={() => {
                setTab(t.id)
                window.scrollTo(0, 0)
              }}
            >
              {t.label}
              {t.id === 'messages' && unreadCount > 0 && <span className="tab-badge">{unreadCount}</span>}
            </button>
          ))}
        </div>
      </nav>

      {editingJob && (
        <div className="modal-backdrop" onClick={() => setEditingJob(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Edit job</h3>
            <JobEditForm
              job={editingJob}
              drivers={drivers}
              onSave={async (patch) => {
                try {
                  const updated = await api.updateJob(editingJob.id, patch)
                  setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)))
                  setEditingJob(null)
                  setNotice('Job updated.')
                } catch (err) {
                  if (!handleAuthError(err)) setError(err.message)
                }
              }}
              onCancel={() => setEditingJob(null)}
            />
          </div>
        </div>
      )}
    </section>
  )
}

export function WeekPicker({ weeks, week, onChange }) {
  if (!weeks.length) return <p className="muted">No weeks yet — post a job and weeks appear here.</p>
  return (
    <div className="week-picker" role="tablist" aria-label="Week">
      {weeks.map((w) => (
        <button
          key={w.weekStart}
          type="button"
          role="tab"
          aria-selected={w.weekStart === week}
          className={w.weekStart === week ? 'week-tab active' : 'week-tab'}
          onClick={() => onChange(w.weekStart)}
        >
          <span className="week-label">{w.label}</span>
          <span className="week-range">{fmtWeekRange(w.weekStart, w.weekEnd)}</span>
        </button>
      ))}
    </div>
  )
}

// PIN box in front of every driver row: the current login PIN is shown
// next to the driver, and Faraz types a new PIN in the box and taps Set PIN
// to set or change it (Clear removes it). This is the only place driver
// PINs are managed, and only Faraz (admin panel) ever sees them.
function DriverPinBox({ driver, onSavePin }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!value.trim()) return
    setBusy(true)
    try {
      await onSavePin(driver.id, value.trim())
      setValue('')
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    if (!window.confirm(`Remove the login PIN for ${driver.name}? They will not be able to log in until a new PIN is set.`)) return
    setBusy(true)
    try {
      await onSavePin(driver.id, '')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pin-box">
      <span className="pin-current">
        Login PIN: <strong className="gold">{driver.pin || '— not set —'}</strong>
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Type a new PIN"
        aria-label={`Login PIN for ${driver.name}`}
        autoComplete="off"
      />
      <button type="button" className="btn btn-gold btn-small" onClick={save} disabled={busy || !value.trim()}>
        Set PIN
      </button>
      {driver.pin && (
        <button type="button" className="btn btn-ghost btn-small" onClick={clear} disabled={busy}>
          Clear
        </button>
      )}
    </div>
  )
}

function DriverForm({ initial, onSave, onCancel }) {
  const [name, setName] = useState(initial?.name || '')
  const [phone, setPhone] = useState(initial?.phone || '')
  const [vehicle, setVehicle] = useState(initial?.vehicle || '')
  const [notes, setNotes] = useState(initial?.notes || '')
  const [pin, setPin] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    await onSave({
      name: name.trim(),
      phone: phone.trim(),
      vehicle: vehicle.trim(),
      notes: notes.trim(),
      // Add mode only: an optional login PIN for the new driver. When
      // editing, the PIN box in the driver's row is used instead.
      ...(initial ? {} : pin.trim() ? { pin: pin.trim() } : {}),
    })
    setSaving(false)
    if (!initial) {
      setName('')
      setPhone('')
      setVehicle('')
      setNotes('')
      setPin('')
    }
  }

  return (
    <form className="driver-form" onSubmit={submit}>
      <div className="form-grid">
        <label>
          Name *
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Driver name" required />
        </label>
        <label>
          Phone
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="04xx xxx xxx" />
        </label>
        <label>
          Vehicle
          <input type="text" value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="e.g. Toyota Camry" />
        </label>
        <label>
          Notes
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to note" />
        </label>
        {!initial && (
          <label>
            Login PIN
            <input
              type="text"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN for this driver (optional)"
              autoComplete="off"
            />
          </label>
        )}
      </div>
      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-gold" disabled={saving}>
          {saving ? 'Saving…' : initial ? 'Save changes' : 'Add driver'}
        </button>
      </div>
    </form>
  )
}

function JobEditForm({ job, drivers, onSave, onCancel }) {
  const [driverId, setDriverId] = useState(job.driverId || '')
  const [date, setDate] = useState(job.date)
  const [time, setTime] = useState(job.time || '')
  const [pickup, setPickup] = useState(job.pickup || '')
  const [dropoff, setDropoff] = useState(job.dropoff || '')
  const [suburb, setSuburb] = useState(job.suburb)
  const [details, setDetails] = useState(job.details || '')
  const [pay, setPay] = useState(String(job.pay))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    const p = Number(pay)
    if (!suburb.trim()) return setError('Suburb is required.')
    if (pay === '' || Number.isNaN(p) || p < 0) return setError('Pay must be $0 or more.')
    setSaving(true)
    await onSave({ driverId: driverId || null, date, time: time || null, pickup: pickup.trim(), dropoff: dropoff.trim(), suburb: suburb.trim(), details: details.trim(), pay: p })
    setSaving(false)
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <label>
          Driver
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">— Unassigned —</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date *
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label>
          Pickup
          <input type="text" value={pickup} onChange={(e) => setPickup(e.target.value)} />
        </label>
        <label>
          Drop-off
          <input type="text" value={dropoff} onChange={(e) => setDropoff(e.target.value)} />
        </label>
        <label className="span-2">
          Suburb *
          <SuburbInput value={suburb} onChange={setSuburb} required />
        </label>
        <label>
          Pay ($) *
          <input type="number" min="0" step="1" value={pay} onChange={(e) => setPay(e.target.value)} required />
        </label>
        <label className="span-2">
          Additional note
          <input type="text" value={details} onChange={(e) => setDetails(e.target.value)} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-gold" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}
