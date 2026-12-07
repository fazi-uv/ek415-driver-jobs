import { useEffect, useRef, useState } from 'react'
import { api, getDriverLogin, setDriverLogin } from '../api.js'
import { showToast } from '../notify.js'
import { fmtMoney, fmtDateTime, fmtDay, fmtTime12, fmtWeekRange, mondayOf, sameJSON, scrollMainToTop, sumPay, todayISO, weekEndOf } from '../lib.js'
import LoginPanel from '../components/LoginPanel.jsx'
import BottomBar from '../components/BottomBar.jsx'
import { WeekPicker, BarIcon, initials } from './Admin.jsx'
import { pushLayer, closeLayer, goBackOne } from '../history.js'

// Admin contact number for the driver's Contact Us chat Call button
// (Faraz, 7 Dec 2026): the Call button dials this number. It is used
// ONLY for the in-chat Call button — never shown anywhere else, and
// never replaced with an invented number; only Faraz changes it.
const ADMIN_CONTACT_PHONE = '+61426808094'

// /driver — Drivers Job Portal (drivers only), layout as in screenshots
// 08/09 (7 Dec 2026): "Find Jobs" (NEW jobs only — the open board a
// driver can accept; an accepted job leaves Find Jobs at once and shows
// in Earnings instead), "My Earnings" (ALL accepted jobs, all weeks by
// default, with a This week switch — total with a Paid / Still owed
// split bar, today + month stats, payment history), and the full-screen
// Contact Us chat. Clean premium dark, flat gold, NO glow.
// LOGIN FIRST: a driver enters their USER ID (the one Faraz allotted them
// — or their name, until Faraz sets a User ID) + the personal PIN Faraz
// gave them, and taps Sign In. The login is remembered on the phone (when
// Remember me is on), shown as "Logged in as …", with a Switch option.
// The PIN itself is never stored in the browser.
// OPEN BOARD: all posted jobs show here for every driver — not filtered
// by driver. The logged-in driver taps Accept on any open job; it leaves
// the board (and Find Jobs) at once and appears under their name in the
// Estimate tab of the Admin panel (and in Admin → Jobs), and in this
// driver's Earnings — with its pay. Drivers cannot edit pay or any job
// field — Accept only. Find Jobs shows ONLY new/open jobs: today's open
// jobs in a timeline with an Accept Job button, plus the other open jobs
// below. Accepted jobs are never listed here — they live in Earnings.
// MARK AS DONE: after the drop, the driver taps "Mark as Done" on their
// accepted job in Earnings — it is marked fulfilled (one-way; only Faraz
// can un-mark it from Admin Jobs). Faraz sees the same state in Find Jobs.
// CONTACT US: a full chat tab — the logged-in driver sees their whole
// conversation with Faraz and sends messages from the input at the bottom.
// Faraz replies from the Admin panel's Messages tab. One thread per driver:
// a driver only ever sees their own conversation, never other drivers'.

// "09:30" -> "09:30 AM" (screenshot style, zero-padded).
// "HH:MM" -> minutes since midnight (for sorting / "in progress" logic).
function timeMinutes(hhmm) {
  if (!hhmm) return 24 * 60 + 1 // untimed jobs sort last
  const [h, m] = hhmm.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return 24 * 60 + 1
  return h * 60 + m
}

function nowMinutes() {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

export default function DriverPage() {
  const [drivers, setDrivers] = useState([])
  const [login, setLogin] = useState(() => getDriverLogin())
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [posted, setPosted] = useState([]) // open board — all posted jobs, any driver
  const [accepted, setAccepted] = useState([]) // this driver's accepted jobs, selected week
  const [acceptedAll, setAcceptedAll] = useState([]) // this driver's accepted jobs, all weeks (Earnings)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [acceptingId, setAcceptingId] = useState(null)
  const [markingId, setMarkingId] = useState(null)
  const [view, setView] = useState('mine') // 'mine' = Find Jobs, 'earnings' = My Earnings, 'contact' = message Faraz
  const [earnScope, setEarnScope] = useState('all') // Earnings: 'all' = every accepted job, all weeks (default); 'week' = the selected week only
  const [contactText, setContactText] = useState('')
  const [sendingContact, setSendingContact] = useState(false)
  const [thread, setThread] = useState([])
  const [threadLoading, setThreadLoading] = useState(false)
  // Real presence (Dec 2026): { admin: bool, drivers: {...} }. Faraz is
  // Online ONLY while his admin panel is open and heartbeating — never
  // faked. This driver's own heartbeat keeps them Online for Faraz.
  const [presence, setPresence] = useState({ admin: false, drivers: {} })

  const VIEWS = [
    { id: 'mine', label: 'Find Jobs', icon: 'grid' },
    { id: 'earnings', label: 'Earnings', icon: 'cash' },
    { id: 'contact', label: 'Chat', icon: 'mail' },
  ]

  const driverId = login?.id || ''

  // The profile side menu (in the app header) talks to this page through
  // events: 'ek415:driver-view' switches sections (Find Jobs / Earnings /
  // Contact Us), 'ek415:driver-login-change' keeps the login state in
  // sync when the driver logs out from the menu.
  useEffect(() => {
    const syncLogin = () => setLogin(getDriverLogin())
    const onView = (e) => {
      if (e.detail === 'mine' || e.detail === 'earnings' || e.detail === 'contact') {
        goView(e.detail)
      } else if (e.detail === 'board') {
        goView('mine')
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

  // All-weeks accepted jobs for Earnings (loaded once per login).
  useEffect(() => {
    if (!driverId) {
      setAcceptedAll([])
      return
    }
    let cancelled = false
    api
      .listJobs({ status: 'accepted', driverId })
      .then((js) => !cancelled && setAcceptedAll(js))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [driverId])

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
  const prevPostedIdsRef = useRef(null) // Set of ALL posted job ids (any week), or null until first load
  const prevThreadLastRef = useRef(null) // id of the last chat message seen, or null until first load
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = view
  }, [view])

  // One-step-back history (Faraz, 7 Dec 2026): every view switch pushes
  // its own history entry, so the phone back button walks back through
  // the views instead of jumping to login. The layer's onClose restores
  // the view the driver came from — it calls setView directly, never
  // goView, or going back would push a new layer of its own. viewRef
  // (not the render's `view`) is read so menu/toast handlers never go
  // stale.
  function goView(v) {
    if (v === viewRef.current) return
    const prev = viewRef.current
    setView(v)
    pushLayer(`driver-view:${v}`, () => setView(prev))
    scrollMainToTop()
  }
  useEffect(() => {
    weeksRef.current = weeks
  }, [weeks])

  // Fixed chat shell: when the thread loads or a new message arrives,
  // the messages list scrolls to the newest message (the list is the
  // only scrollable region; header and input never move).
  const chatListRef = useRef(null)
  useEffect(() => {
    const el = chatListRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [thread])

  useEffect(() => {
    if (!week) {
      setPosted([])
      setAccepted([])
      return
    }
    let cancelled = false
    async function load(first) {
      try {
        // NOTE: this order must match the Promise.all array below exactly.
        // accAll is 3rd — it was appended last by mistake (75c63c7), which
        // shifted ws/ms/postedAll/accAll by one: the chat thread was read
        // as the posted-jobs list, so every new chat message popped a
        // false "New job posted" banner, and weeks/Earnings got the wrong
        // lists too.
        const [p, a, accAll, ws, ms, postedAll] = await Promise.all([
          api.listJobs({ week, status: 'posted' }),
          driverId ? api.listJobs({ week, status: 'accepted', driverId }) : Promise.resolve([]),
          // Earnings (all weeks) — refresh it on every poll too, so a job
          // Faraz deletes in Admin disappears from Earnings and its totals
          // within 15s instead of staying until the driver logs out.
          driverId ? api.listJobs({ status: 'accepted', driverId }) : Promise.resolve([]),
          api.listWeeks(),
          // Background thread check: a reply from Faraz pops up on top of
          // the phone even when the driver is on Find Jobs / Earnings —
          // the chat tab itself only polls while it is open.
          driverId ? api.getThread(driverId) : Promise.resolve([]),
          // ALL open-board jobs, any week — the new-job banner must fire
          // for a job Faraz posts into ANY week, not just the week this
          // driver is looking at. The board itself stays week-scoped;
          // tapping the banner jumps to the new job's week.
          api.listJobs({ status: 'posted' }),
        ])
        if (cancelled) return
        // New open-board jobs since the last poll → banner on top of the
        // screen ("New job posted: <suburb> — $<pay>"). The first load
        // only sets the baseline — jobs already on the board do not pop.
        // Tapping it jumps to that job's week in Find Jobs.
        if (prevPostedIdsRef.current) {
          const fresh = postedAll.filter((j) => !prevPostedIdsRef.current.has(j.id))
          for (const j of fresh.slice(0, 3)) {
            showToast({
              title: 'New job posted',
              body: `${j.suburb} — ${fmtMoney(j.pay)}`,
              actionLabel: 'Open Find Jobs',
              onAction: () => {
                if (j.weekStart && j.weekStart !== week) setWeek(j.weekStart)
                goView('mine')
              },
            })
          }
        }
        prevPostedIdsRef.current = new Set(postedAll.map((j) => j.id))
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
            onAction: () => goView('contact'),
          })
        }
        if (last) prevThreadLastRef.current = last.id
        setPosted((prev) => (sameJSON(prev, p) ? prev : p))
        setAccepted((prev) => (sameJSON(prev, a) ? prev : a))
        setAcceptedAll((prev) => (sameJSON(prev, accAll) ? prev : accAll))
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

  // Real presence: heartbeat as this driver + refresh Faraz's status,
  // every 15s while logged in (same cadence as the board poll). While
  // this app is open the driver shows Online in Faraz's panel; when it
  // closes, the heartbeat stops and they flip to Offline within a minute.
  useEffect(() => {
    if (!driverId) return undefined
    let cancelled = false
    async function beat() {
      try {
        await api.heartbeat('driver', driverId)
        const p = await api.getPresence()
        if (!cancelled) setPresence((prev) => (sameJSON(prev, p) ? prev : p))
      } catch {
        // Silent: a failed background poll just tries again next cycle.
      }
    }
    beat()
    const timer = setInterval(beat, 15000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [driverId])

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
    setAcceptedAll([])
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
      setAcceptedAll((js) => [...js, updated])
      setNotice(`Accepted — ${job.suburb} ${fmtMoney(job.pay)} is now yours. Find it in Earnings.`)
    } catch (err) {
      setError(err.status === 409 ? 'That job was already accepted by someone else.' : err.message)
    } finally {
      setAcceptingId(null)
    }
  }

  // Mark as Done: the driver taps it after the drop — the job is marked
  // fulfilled (one-way; only Faraz can un-mark it from Admin Jobs).
  async function markDone(job) {
    setError('')
    setNotice('')
    if (!driverId) {
      setError('Log in above first.')
      return
    }
    setMarkingId(job.id)
    try {
      const updated = await api.fulfillJobDriver(job.id, driverId)
      setAccepted((js) => js.map((j) => (j.id === updated.id ? updated : j)))
      setAcceptedAll((js) => js.map((j) => (j.id === updated.id ? updated : j)))
      setNotice(`Marked done — ${updated.suburb} ${fmtMoney(updated.pay)}.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setMarkingId(null)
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
  const today = todayISO()
  const thisMonth = today.slice(0, 7)
  const monthLabel = new Date(`${thisMonth}-01T00:00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })
  const owed = sumPay(accepted.filter((j) => j.paymentStatus === 'owed'))

  // --- Find Jobs timeline (screenshot 08) ---
  // Faraz's rule (7 Dec 2026): Find Jobs shows ONLY new/open jobs — the
  // ones a driver can still accept. An accepted job leaves Find Jobs at
  // once (the board API only ever returns status=posted, and accept()
  // drops it from `posted` immediately); accepted jobs live in Earnings.
  const todayAccepted = accepted.filter((j) => j.date === today)
  const todayPosted = posted.filter((j) => j.date === today)
  const todayTimeline = [...todayPosted].sort((a, b) => timeMinutes(a.time) - timeMinutes(b.time))
  const otherPosted = posted.filter((j) => j.date !== today)
  // Greeting line: on Find Jobs it counts today's NEW jobs; on Earnings
  // and Chat it counts the driver's own accepted jobs today.
  const greetJobs = view === 'mine' ? todayPosted : todayAccepted
  const greetTotal = sumPay(greetJobs)

  // --- Earnings (screenshot 09) ---
  const weekAccepted = acceptedAll.filter((j) => j.weekStart === week)
  const weekPaid = sumPay(weekAccepted.filter((j) => j.paymentStatus === 'paid'))
  const weekOwed = sumPay(weekAccepted.filter((j) => j.paymentStatus === 'owed'))
  const weekTotal = sumPay(weekAccepted)
  const todayEarned = acceptedAll.filter((j) => j.date === today)
  const monthEarned = acceptedAll.filter((j) => j.date.slice(0, 7) === thisMonth)
  // Payment history: past weeks (not the selected one), newest first.
  const pastWeeks = weeks.filter((w) => w.weekStart !== week).slice().reverse()
  function weekHistory(w) {
    const js = acceptedAll.filter((j) => j.weekStart === w.weekStart)
    const total = sumPay(js)
    const allPaid = js.length > 0 && js.every((j) => j.paymentStatus === 'paid')
    const paidAt = js.map((j) => j.settledAt).filter(Boolean).sort().pop()
    return { jobs: js, total, allPaid, paidAt }
  }

  // --- Earnings scope (Faraz, 7 Dec 2026): "All jobs" is the default —
  // EVERY accepted job, all weeks. "This week" narrows to the selected
  // week. The hero totals follow the scope, so the top always matches
  // the list below it.
  const allTotal = sumPay(acceptedAll)
  const allPaid = sumPay(acceptedAll.filter((j) => j.paymentStatus === 'paid'))
  const allOwed = allTotal - allPaid
  const earnTotal = earnScope === 'all' ? allTotal : weekTotal
  const earnPaid = earnScope === 'all' ? allPaid : weekPaid
  const earnOwed = earnScope === 'all' ? allOwed : weekOwed
  const earnCount = earnScope === 'all' ? acceptedAll.length : weekAccepted.length
  // All accepted jobs, grouped by week, newest week first — the list IS
  // acceptedAll, grouped, so no accepted job can be missing.
  const earnGroups = (() => {
    const byWeek = new Map()
    for (const j of acceptedAll) {
      const ws = j.weekStart || mondayOf(j.date)
      if (!byWeek.has(ws)) byWeek.set(ws, [])
      byWeek.get(ws).push(j)
    }
    return [...byWeek.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([ws, js]) => {
        const info = weeks.find((w) => w.weekStart === ws)
        return {
          weekStart: ws,
          label: info ? info.label : `Week of ${fmtDay(ws)}`,
          range: info ? fmtWeekRange(ws, info.weekEnd) : fmtWeekRange(ws, weekEndOf(ws)),
          jobs: js,
          total: sumPay(js),
        }
      })
  })()

  // One accepted-job row in Earnings: where (pickup → drop-off, suburb),
  // which date + time, amount, Paid/Unpaid + Fulfilled/JNF.
  function sortJobsNewest(list) {
    return [...list].sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1
      return (a.time || '').localeCompare(b.time || '')
    })
  }
  function earnJobRows(list) {
    return sortJobsNewest(list).map((j) => (
      <li key={j.id}>
        <span className="driver-job-when">
          {fmtDay(j.date)}
          {j.time ? ` · ${fmtTime12(j.time)}` : ''}
        </span>
        <span className="money">{fmtMoney(j.pay)}</span>
        <span className="driver-job-route">
          {j.pickup ? `${j.pickup} → ` : ''}
          {j.dropoff || j.suburb}
        </span>
        <span className="driver-job-suburb">Suburb: {j.suburb || '—'}</span>
        <span className="driver-job-badges">
          {j.fulfilled ? (
            <span className="badge fulfilled">Fulfilled</span>
          ) : (
            <span className="badge not-fulfilled" title="Job not fulfilled">
              JNF
            </span>
          )}
          <span className={`badge ${j.paymentStatus}`}>
            {j.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
          </span>
        </span>
      </li>
    ))
  }

  function jobStatusPill(job) {
    if (job.status === 'accepted') {
      if (job.fulfilled) return <span className="status-pill fulfilled">Fulfilled</span>
      return timeMinutes(job.time) <= nowMinutes() ? (
        <span className="status-pill in-progress">In Progress</span>
      ) : (
        <span className="status-pill upcoming">Upcoming</span>
      )
    }
    return <span className="status-pill upcoming">Upcoming</span>
  }

  function timelineJobCard(job) {
    const isAccepted = job.status === 'accepted'
    return (
      <div key={job.id} className="timeline-job">
        <div className="timeline-job-head">
          <span className="timeline-job-time">{job.time ? fmtTime12(job.time) : fmtDay(job.date)}</span>
          {jobStatusPill(job)}
          <span className="money">{fmtMoney(job.pay)}</span>
        </div>
        <div className="timeline">
          <div className="timeline-stop">
            <div className="timeline-dot-col">
              <span className="timeline-dot" aria-hidden="true" />
              <span className="timeline-line" aria-hidden="true" />
            </div>
            <div className="timeline-stop-main">
              <strong>{job.pickup || '—'}</strong>
              <span className="muted">Pickup{job.details ? ` · ${job.details}` : ''}</span>
            </div>
          </div>
          <div className="timeline-stop">
            <div className="timeline-dot-col">
              <span className="timeline-dot hollow" aria-hidden="true" />
            </div>
            <div className="timeline-stop-main">
              <strong>{job.dropoff || job.suburb}</strong>
              <span className="muted">Drop-off · {job.suburb}</span>
            </div>
          </div>
        </div>
        {isAccepted ? (
          <>
            {job.fulfilled ? (
              <div className="timeline-job-foot">
                <span className="badge fulfilled">✓ Fulfilled</span>
                <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</span>
              </div>
            ) : (
              <>
                <button type="button" className="btn btn-gold" disabled={markingId === job.id} onClick={() => markDone(job)}>
                  {markingId === job.id ? 'Saving…' : 'Mark as Done'}
                </button>
                <div className="timeline-job-foot">
                  <span className="badge not-fulfilled" title="Job not fulfilled">JNF</span>
                  <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</span>
                </div>
              </>
            )}
          </>
        ) : (
          <button
            type="button"
            className="btn btn-outline"
            disabled={acceptingId === job.id || !login}
            title={login ? 'Accept this job' : 'Log in above first'}
            onClick={() => accept(job)}
          >
            {acceptingId === job.id ? 'Accepting…' : 'Accept Job'}
          </button>
        )}
      </div>
    )
  }

  if (!login) {
    return (
      <section className="page page-driver">
        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}
        <LoginPanel initialRole="driver" lockRole onDriverLogin={doDriverLogin} />
        <p className="muted" style={{ textAlign: 'center' }}>
          Log in with your User ID and the personal PIN Faraz gave you, then accept any open job. Accepted jobs move
          to your name in the Admin panel. You cannot change pay or any job details.
        </p>
      </section>
    )
  }

  const firstName = login.name.split(' ')[0]

  return (
    <section className="page page-driver">
      {/* Screenshot header: DRIVER JOBS + the driver's avatar (opens the
          profile menu). (Faraz, 7 Dec 2026: generated ek415-logo.png
          removed — header back to the original "Driver Jobs" title
          exactly as before update #6.) */}
      <div className="screen-head">
        <h2 className="screen-head-title">Driver Jobs</h2>
        <button
          type="button"
          className="avatar"
          onClick={() => window.dispatchEvent(new Event('ek415:open-menu'))}
          aria-label="Driver profile menu"
        >
          {initials(login.name)}
        </button>
      </div>
      <div>
        <p className="dash-greet">Assalamualaikum, {firstName}</p>
        <p className="dash-date">
          Today · {fmtDay(today)} · {greetJobs.length} {view === 'mine' ? 'new' : ''} job{greetJobs.length !== 1 ? 's' : ''} ·{' '}
          <strong className="gold">{fmtMoney(greetTotal)}</strong>
        </p>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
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

      <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
      {selectedWeek && (
        <p className="muted">
          {selectedWeek.label} · {fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd)}
        </p>
      )}

      {loading && <p className="muted">Loading jobs…</p>}

      {view === 'mine' && (
        <>
          <div className="section-head">
            <h3>Find Jobs</h3>
          </div>
          <p className="muted small">Only new jobs — once you accept one, it leaves here and shows in Earnings.</p>
          <div className="stat-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <div className="stat">
              <span>New jobs this week</span>
              <strong>
                {posted.length} jobs · {fmtMoney(sumPay(posted))}
              </strong>
            </div>
            <div className="stat">
              <span>Still owed to you</span>
              <strong className="gold">{fmtMoney(owed)}</strong>
            </div>
          </div>

          <div className="timeline-jobs">
            {todayTimeline.length === 0 ? (
              <p className="muted">No new jobs today — check the open jobs below, or pick another week above.</p>
            ) : (
              todayTimeline.map((job) => timelineJobCard(job))
            )}
          </div>

          {otherPosted.length > 0 && (
            <>
              <div className="section-head">
                <h3>More open jobs</h3>
              </div>
              <div className="timeline-jobs">{otherPosted.map((job) => timelineJobCard(job))}</div>
            </>
          )}
        </>
      )}

      {view === 'earnings' && (
        <>
          <div className="screen-head" style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="back-btn" onClick={() => goBackOne()} aria-label="Back">
              ‹
            </button>
            <div style={{ flex: 1 }}>
              <h2 className="screen-head-title plain">My Earnings</h2>
              <p className="screen-head-sub">
                {login.name} · {selectedWeek ? selectedWeek.label : ''}
              </p>
            </div>
          </div>
          <div className="jobs-view-switch" role="tablist" aria-label="Earnings scope">
            <button
              type="button"
              role="tab"
              aria-selected={earnScope === 'all'}
              className={earnScope === 'all' ? 'active' : ''}
              onClick={() => setEarnScope('all')}
            >
              All jobs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={earnScope === 'week'}
              className={earnScope === 'week' ? 'active' : ''}
              onClick={() => setEarnScope('week')}
            >
              This week
            </button>
          </div>
          <div className="card earn-hero">
            <span className="earn-hero-label">
              {earnScope === 'all' ? 'All jobs' : 'This Week'} · {earnCount} Job{earnCount !== 1 ? 's' : ''}
            </span>
            <div className="earn-hero-amount">{fmtMoney(earnTotal)}</div>
            <div className="earn-split" role="img" aria-label={`Paid ${fmtMoney(earnPaid)}, still owed ${fmtMoney(earnOwed)}`}>
              <span className="earn-split-paid" style={{ width: earnTotal > 0 ? `${Math.round((earnPaid / earnTotal) * 100)}%` : '0%' }} />
              <span className="earn-split-owed" style={{ width: earnTotal > 0 ? `${Math.round((earnOwed / earnTotal) * 100)}%` : '0%' }} />
            </div>
            <div className="earn-legend">
              <span>
                <span className="dot paid" aria-hidden="true" />
                Paid <strong>{fmtMoney(earnPaid)}</strong>
              </span>
              <span>
                <span className="dot owed" aria-hidden="true" />
                Still owed <strong>{fmtMoney(earnOwed)}</strong>
              </span>
            </div>
          </div>
          <div className="stat-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <div className="stat">
              <span>Today</span>
              <strong>
                {fmtMoney(sumPay(todayEarned))} · {todayEarned.length} job{todayEarned.length !== 1 ? 's' : ''}
              </strong>
            </div>
            <div className="stat">
              <span>This Month</span>
              <strong>{fmtMoney(sumPay(monthEarned))}</strong>
            </div>
          </div>
          {/* All accepted jobs (Faraz, 7 Dec 2026): the default "All jobs"
              view is the driver's complete accepted history — every job,
              grouped by week, newest first, with where it was (pickup →
              drop-off, suburb), which date, the amount, and Paid/Unpaid +
              Fulfilled/JNF. "This week" narrows to the selected week. */}
          <div>
            <div className="section-head">
              <h3>
                {earnScope === 'all'
                  ? `Your jobs — all time · ${earnCount} job${earnCount !== 1 ? 's' : ''}`
                  : `Your jobs — ${selectedWeek ? selectedWeek.label : 'this week'} · ${earnCount} job${earnCount !== 1 ? 's' : ''}`}
              </h3>
            </div>
            {earnCount === 0 ? (
              <p className="muted">No jobs in this period yet — accept an open job in Find Jobs and it shows here.</p>
            ) : earnScope === 'all' ? (
              earnGroups.map((g) => {
                const gPaid = sumPay(g.jobs.filter((j) => j.paymentStatus === 'paid'))
                return (
                  <div key={g.weekStart} className="week-group">
                    <div className="week-group-head">
                      <span>
                        {g.label} · {g.range}
                      </span>
                      <span className="week-group-total">
                        {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''} · {fmtMoney(g.total)}
                      </span>
                      <span className="week-group-split">
                        Paid {fmtMoney(gPaid)} · Still owed {fmtMoney(g.total - gPaid)}
                      </span>
                    </div>
                    <ul className="driver-job-rows">{earnJobRows(g.jobs)}</ul>
                  </div>
                )
              })
            ) : (
              <>
                <div className="job-rows-head">
                  <span>Day · Job · Suburb</span>
                  <span>Amount</span>
                </div>
                <ul className="driver-job-rows">{earnJobRows(weekAccepted)}</ul>
              </>
            )}
          </div>
          <div>
            <div className="section-head">
              <h3>Payment history</h3>
            </div>
            {pastWeeks.length === 0 ? (
              <p className="muted">No earlier weeks yet — your settled weeks will show here.</p>
            ) : (
              <div className="pay-history">
                {pastWeeks.map((w) => {
                  const h = weekHistory(w)
                  if (h.jobs.length === 0) return null
                  return (
                    <div key={w.weekStart} className="history-row">
                      <span className="history-row-main">
                        <strong>
                          {w.label} {h.allPaid ? 'settled' : ''}
                        </strong>
                        <span className="muted">
                          {h.jobs.length} jobs
                          {h.allPaid && h.paidAt ? ` · paid ${fmtDay(h.paidAt.slice(0, 10))}` : ''}
                          {!h.allPaid ? ` · ${fmtMoney(sumPay(h.jobs.filter((j) => j.paymentStatus === 'owed')))} still owed` : ''}
                        </span>
                      </span>
                      <span className="history-row-side">
                        <span className="money">{fmtMoney(h.total)}</span>
                        <span className={`badge ${h.allPaid ? 'paid' : 'owed'}`}>{h.allPaid ? 'Paid' : 'Owed'}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}

      {view === 'contact' && (
        <div className="chat-fullscreen">
          <div className="chat-fullscreen-head">
            <button type="button" className="back-btn" onClick={() => { if (!closeLayer('driver-view:contact')) setView('mine') }} aria-label="Back to Find Jobs">
              ‹
            </button>
            <span className="avatar sm static" aria-hidden="true">F</span>
            <span className="chat-head-info">
              <strong>Faraz</strong>
              <span className="chat-head-online">
                <span className={presence.admin ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
                {presence.admin ? 'Online' : 'Offline'} · EK415
              </span>
            </span>
            {ADMIN_CONTACT_PHONE && (
              <a className="chat-head-call" href={`tel:${ADMIN_CONTACT_PHONE.replace(/[^\d+]/g, '')}`} aria-label="Call Faraz">
                <BarIcon name="phone" />
              </a>
            )}
          </div>
          <p className="muted small chat-fullscreen-note">Your conversation with Faraz — only you and Faraz see it.</p>
          {threadLoading && thread.length === 0 ? (
            <p className="muted">Loading conversation…</p>
          ) : thread.length === 0 ? (
            <p className="muted">No messages yet — say hello below.</p>
          ) : (
            <ul className="chat-list chat-fullscreen-list" ref={chatListRef}>
              <li className="chat-day-pill">
                {thread[0].createdAt.slice(0, 10) === today ? 'Today' : fmtDay(thread[0].createdAt.slice(0, 10))}
              </li>
              {thread.map((m) => (
                <li key={m.id} className={m.senderRole === 'driver' ? 'chat-msg me' : 'chat-msg them'}>
                  <span className="chat-body">{m.body}</span>
                  <span className="chat-time">
                    {fmtDateTime(m.createdAt)}
                    {m.senderRole === 'driver' ? ' ✓✓' : ''}
                  </span>
                  {/* Read receipt — driver's own messages only: "Sent"
                      until Faraz opens the thread, then "View". The
                      thread refreshes every 10s, so the status flips
                      without reloading. */}
                  {m.senderRole === 'driver' && <span className="chat-status">{m.isRead ? 'View' : 'Sent'}</span>}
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
            <button type="submit" className="send-round" disabled={sendingContact} aria-label="Send message">
              ➤
            </button>
          </form>
        </div>
      )}

      {/* Mobile bottom bar (screenshot 08/09): Find Jobs · Earnings · Chat ·
          Profile. FIXED (Faraz, 7 Dec 2026): stuck in one place at the
          bottom, always visible, never moving — all content sits above
          it. Profile opens the side menu. */}
      <BottomBar label="Driver sections">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-current={view === v.id ? 'page' : undefined}
              className={view === v.id ? 'active' : ''}
              onClick={() => goView(v.id)}
            >
              <BarIcon name={v.icon} />
              {v.label}
            </button>
          ))}
          <button type="button" onClick={() => window.dispatchEvent(new Event('ek415:open-menu'))} aria-label="Profile menu">
            <BarIcon name="user" />
            Profile
          </button>
      </BottomBar>
    </section>
  )
}
