import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, hasPin, setPin } from '../api.js'
import { fmtMoney, fmtDate, fmtDateTime, fmtDay, fmtTime12, fmtWeekRange, groupByDay, mondayOf, sameJSON, scrollMainToTop, sumPay, todayISO, weekEndOf } from '../lib.js'
import JobForm from '../components/JobForm.jsx'
import AddJobForm from '../components/AddJobForm.jsx'
import LoginPanel from '../components/LoginPanel.jsx'
import BottomBar from '../components/BottomBar.jsx'
import SuburbInput from '../components/SuburbInput.jsx'
import IconPickerField from '../components/IconPickerField.jsx'
import InvoicePrint from '../components/Invoice.jsx'
import AllJobsPrint from '../components/AllJobsPrint.jsx'
import { pushLayer, closeLayer, goBackOne } from '../history.js'
import { EstimateView } from './Estimate.jsx'

// /admin — Faraz only. Login screen (User ID "fraz admin" + admin PIN),
// then sections, one at a time: Home (dashboard) · Post Job · Drivers ·
// Jobs · Weeks · Estimate (the full Estimate view embedded) · Messages
// (all drivers, with a notification badge on any driver with unread
// messages; tap a driver to open the chat). The layout is the 10
// screenshots Faraz sent (7 Dec 2026) — clean premium dark, flat gold,
// NO glow. The bottom bar is Home · Drivers · Post (round gold +) ·
// Weeks · Chat; Jobs and Estimate stay reachable from the top tab row
// (desktop), from Home ("See all" / "Estimate — pay summary"), and
// from a week card tap. Estimate lives ONLY here — there is no
// standalone /estimate portal (two portals only: Admin + Driver).
// Posted jobs go to the open board in the Drivers Job Portal — any driver
// can accept one (or Faraz can tap a driver chip in Post a Job to assign
// it straight to that driver). Accepted jobs are saved in D1 and show
// here under the accepting driver's name, with pay and time.
// DRIVER LOGINS: every driver has a User ID + personal PIN, both set by
// Faraz in the Drivers tab — tap a driver to open their panel: the login
// strip at the top shows the allotted User ID (✎ Edit) and the PIN
// pre-filled below it; editing either updates automatically (auto-save,
// no Save button). Faraz gives each driver their User ID + PIN personally;
// the driver logs in with them in the Drivers tab. PINs are only ever
// fetched/shown in this admin panel (admin PIN required).
// MESSAGES: the admin menu's Messages section lists ALL drivers — every
// driver, not just ones who messaged. A driver with unread messages shows a
// notification badge on their row. Tapping a driver opens the two-way chat
// with them; Faraz replies there and the driver sees the reply in their
// Contact Us tab. One thread per driver, always.
// FULFILMENT + PAY: in Jobs, each accepted job has a FULFIL switch (JNF =
// Job not fulfilled / Job fulfilled) and a PAY switch (Paid / Unpaid). Both
// auto-save on tap; the driver sees the same state in Find Jobs.
const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'post', label: 'Post Job' },
  { id: 'drivers', label: 'Drivers' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'weeks', label: 'Weeks' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'messages', label: 'Messages' },
]

// Bottom bar (screenshot): Home · Drivers · Post (round gold +) · Weeks · Chat.
// The round + Post button opens the full-screen Post a Job form directly
// (Faraz, 7 Dec 2026, live fix) — see its onClick in the BottomBar below.
const BOTTOM_TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'drivers', label: 'Drivers', icon: 'list' },
  { id: 'post', label: 'Post', round: true },
  { id: 'weeks', label: 'Weeks', icon: 'grid' },
  { id: 'messages', label: 'Chat', icon: 'mail' },
]

// Bottom-bar icons (inline SVG, no emoji): home, list, grid, mail, phone.
export function BarIcon({ name }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }
  if (name === 'home') return (<svg {...common}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></svg>)
  if (name === 'list') return (<svg {...common}><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" fill="currentColor" stroke="none" /><circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="3.5" cy="18" r="1" fill="currentColor" stroke="none" /></svg>)
  if (name === 'grid') return (<svg {...common}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>)
  if (name === 'mail') return (<svg {...common}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m2 7 10 6L22 7" /></svg>)
  if (name === 'cash') return (<svg {...common}><path d="M12 2v20" /><path d="M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 1.8 2.6 5 3.2 5 1.4 5 3.3-2.2 3-5 3-5-1.1-5-3" /></svg>)
  if (name === 'user') return (<svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" /></svg>)
  // Solid gold handset matching Faraz's screenshot (7 Dec 2026, evening):
  // classic tilted handset, filled, in EK415 gold #e8b93a. Faraz sent the
  // exact shape he wants — the earlier gold OUTLINE handset was replaced
  // by this filled one. (Before that, a text glyph rendered RED on iOS.)
  if (name === 'phone') return (<svg viewBox="0 0 24 24" fill="#e8b93a" stroke="none" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" /></svg>)
  return null
}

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

// Initials for the gold avatar circles ("Ahmed Raza" -> "AR").
export function initials(name) {
  return (name || '?')
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export default function AdminPage() {
  const [unlocked, setUnlocked] = useState(hasPin())
  const [pinError, setPinError] = useState('')
  const [tab, setTab] = useState('home') // Dashboard first, like the design
  const [jobsView, setJobsView] = useState('all') // Jobs tab: 'all' = All Jobs by week, 'drivers' = Drivers Jobs
  const [drivers, setDrivers] = useState([])
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [jobs, setJobs] = useState([])
  const [acceptedAll, setAcceptedAll] = useState([]) // all accepted jobs, any week — Dashboard totals
  const [openDriverId, setOpenDriverId] = useState(null) // driver panel open in Drivers tab
  const [driverJobs, setDriverJobs] = useState({}) // driverId -> that driver's accepted jobs
  const [driverSearch, setDriverSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [posting, setPosting] = useState(false)
  const [postOpen, setPostOpen] = useState(false) // full-screen Post a Job form open
  const [addOpen, setAddOpen] = useState(false) // full-screen Add Driver form open
  const [addJobOpen, setAddJobOpen] = useState(false) // full-screen Add Job form open (separate from Post a Job)
  const [editingJob, setEditingJob] = useState(null) // job being edited
  const [detailJob, setDetailJob] = useState(null) // Recent job tapped → full job detail
  const [allJobsPrint, setAllJobsPrint] = useState(null) // All Jobs weekly print report (Faraz, 7 Dec 2026)
  const [editingDriver, setEditingDriver] = useState(null) // driver being edited
  const [threads, setThreads] = useState([]) // driver chat threads (admin Messages section)
  // Real presence (Dec 2026): { admin: bool, drivers: { [driverId]: true } }.
  // A driver is Online ONLY while their app is open and heartbeating
  // (last_seen <60s) — never faked. The admin's own presence is true
  // while this panel is open; drivers see it in their Contact Us chat.
  const [presence, setPresence] = useState({ admin: true, drivers: {} })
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
  // Live message pop-up (Faraz's requirement): when a driver message
  // arrives while the panel is open — on ANY tab, not just Messages — a
  // banner pops up at the top of the screen with the driver's name +
  // message preview, next to the badge and the "tun" ding. Tapping it
  // opens that driver's chat. The refs below track the previous poll so
  // only genuinely NEW messages pop up, and so the banner is suppressed
  // when Faraz is already looking at that very thread.
  const [msgAlert, setMsgAlert] = useState(null) // { driverId, driverName, body } | null
  const prevThreadsRef = useRef(null) // driverId -> { unreadCount, lastBody, lastAt }
  const tabRef = useRef(tab)
  const selectedThreadRef = useRef(selectedThread)
  useEffect(() => {
    tabRef.current = tab
  }, [tab])
  useEffect(() => {
    selectedThreadRef.current = selectedThread
  }, [selectedThread])

  // One-step-back history (Faraz, 7 Dec 2026): every tab switch pushes
  // its own history entry, so the phone back button walks back through
  // the tabs instead of jumping to login. The layer's onClose restores
  // the tab the user came from — and it calls setTab directly, never
  // goTab, or going back would push a new layer of its own.
  function goTab(t) {
    if (t === tab) return
    const prev = tab
    setTab(t)
    pushLayer(`admin-tab:${t}`, () => setTab(prev))
    scrollMainToTop()
  }

  // Full-screen overlays push a layer on open and close through it, so
  // back (phone button, ‹ arrow, left-edge swipe) closes just the
  // overlay and lands back on the screen underneath.
  function openPostForm() {
    setPostOpen(true)
    pushLayer('post-form', () => setPostOpen(false))
  }
  function closePostForm() {
    if (!closeLayer('post-form')) setPostOpen(false)
  }
  function openAddForm() {
    setAddOpen(true)
    pushLayer('add-driver-form', () => setAddOpen(false))
  }
  function closeAddForm() {
    if (!closeLayer('add-driver-form')) setAddOpen(false)
  }
  // Add Job is its OWN form, separate from Post a Job (Faraz, 7 Dec 2026):
  // a driver dropdown at the top, pick one, fill in the job — it is
  // added straight to that driver. Same history-layer pattern as the
  // other full-screen forms, so back closes just this form.
  function openAddJob() {
    setAddJobOpen(true)
    pushLayer('add-job-form', () => setAddJobOpen(false))
  }
  function closeAddJob() {
    if (!closeLayer('add-job-form')) setAddJobOpen(false)
  }
  function openEditJob(job) {
    setEditingJob(job)
    pushLayer('edit-job', () => setEditingJob(null))
  }
  function closeEditJob() {
    if (!closeLayer('edit-job')) setEditingJob(null)
  }
  function openDetailJob(job) {
    setDetailJob(job)
    pushLayer('job-detail', () => setDetailJob(null))
  }
  function closeDetailJob() {
    if (!closeLayer('job-detail')) setDetailJob(null)
  }
  function openEditDriver(driver) {
    setEditingDriver(driver)
    pushLayer('edit-driver', () => setEditingDriver(null))
  }
  function closeEditDriver() {
    if (!closeLayer('edit-driver')) setEditingDriver(null)
  }

  // Fixed chat shell: when the thread loads or a new message arrives,
  // the messages list scrolls to the newest message (the list is the
  // only scrollable region; header and input never move).
  const chatListRef = useRef(null)
  useEffect(() => {
    const el = chatListRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [threadMessages])

  // A pop-up banner dismisses itself after 10s (Faraz can also tap ✕ or
  // open the chat — either way it goes away and the badge stays).
  useEffect(() => {
    if (!msgAlert) return undefined
    const timer = window.setTimeout(() => setMsgAlert(null), 10000)
    return () => window.clearTimeout(timer)
  }, [msgAlert])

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
  // PIN and drop back to the PIN gate. The menu also toggles the
  // new-message sound: App dispatches 'ek415:toggle-sound' and Admin
  // answers with 'ek415:sound-state' so the menu label stays correct.
  useEffect(() => {
    const lock = () => {
      setPin('')
      setUnlocked(false)
      setPinError('')
    }
    window.addEventListener('ek415:admin-lock', lock)
    return () => window.removeEventListener('ek415:admin-lock', lock)
  }, [])

  useEffect(() => {
    window.addEventListener('ek415:toggle-sound', toggleSound)
    return () => window.removeEventListener('ek415:toggle-sound', toggleSound)
  })

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ek415:sound-state', { detail: { soundOn } }))
  }, [soundOn])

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
      const [ds, ws, acc] = await Promise.all([api.listDrivers(true), api.listWeeks(), api.listJobs({ status: 'accepted' })])
      setDrivers(ds)
      setWeeks(ws)
      setAcceptedAll(acc)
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
  // new message, never on every poll — AND pop a banner at the top of the
  // screen with the driver's name + message preview, on whatever tab
  // Faraz has open. The first load only sets the baseline, so messages
  // that were already there do not ding or pop up.
  const loadThreads = useCallback(async (quiet = false) => {
    try {
      const ts = await api.listThreads()
      setThreads((prev) => (sameJSON(prev, ts.threads) ? prev : ts.threads))
      setUnreadCount(ts.unreadCount)
      // Which thread(s) gained unread messages since the last poll?
      const prevMap = prevThreadsRef.current
      const newMap = new Map(ts.threads.map((t) => [t.driverId, { unreadCount: t.unreadCount, lastBody: t.lastBody, lastAt: t.lastAt }]))
      if (prevMap) {
        let best = null
        for (const t of ts.threads) {
          const prev = prevMap.get(t.driverId)
          if (prev && t.unreadCount > prev.unreadCount && t.lastBody) {
            if (!best || (t.lastAt || '') > (best.lastAt || '')) best = t
          }
        }
        // Don't pop up when Faraz is already looking at that very thread.
        if (best && !(tabRef.current === 'messages' && selectedThreadRef.current === best.driverId)) {
          setMsgAlert({ driverId: best.driverId, driverName: best.driverName, body: best.lastBody })
        }
      }
      prevThreadsRef.current = newMap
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

  // Real presence: heartbeat as admin + refresh who is online, every 15s
  // while the panel is open (same cadence as the threads poll). A driver
  // counts as Online only while their app is open and heartbeating.
  useEffect(() => {
    if (!unlocked) return undefined
    let cancelled = false
    async function beat() {
      try {
        await api.heartbeat('admin')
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
  }, [unlocked])

  // Open one driver's thread: load it, mark their messages read, and
  // refresh the threads list so the unread badge clears. The thread is
  // a history layer — back (phone button, ‹ arrow, left-edge swipe)
  // closes just the chat and lands back on the Messages list.
  async function openThread(driverId) {
    setSelectedThread(driverId)
    pushLayer(`chat-thread:${driverId}`, () => setSelectedThread(null))
    setMsgAlert((a) => (a && a.driverId === driverId ? null : a))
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

  // Jobs + weeks, silently refreshed every 15s while the panel is open.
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

  // Add a driver (Add Driver form). Returns true on success, false on
  // failure — the full-screen form closes only on success, so a failed
  // save keeps the form (and what Faraz typed) on screen.
  async function saveNewDriver(data) {
    try {
      const d = await api.createDriver(data)
      setDrivers((ds) => [...ds, d])
      setNotice(`Driver ${d.name} added.`)
      return true
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
      return false
    }
  }

  async function postJobs(rows, { reset }) {
    setError('')
    setNotice('')
    setPosting(true)
    try {
      for (const row of rows) await api.createJob(row)
      const assigned = rows[0] && rows[0].driverId ? drivers.find((d) => d.id === rows[0].driverId) : null
      setNotice(
        assigned
          ? `Job posted straight to ${assigned.name}.`
          : rows.length > 1
            ? `${rows.length} jobs posted to drivers.`
            : 'Job posted — drivers can see it now.',
      )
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
      return true
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
      return false
    } finally {
      setPosting(false)
    }
  }

  // Job fulfillment: Faraz taps "Job fulfilled" / "JNF" on an accepted job.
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

  // Set/change/clear one driver's User ID and/or PIN, from their panel's
  // login strip. Called by the strip's auto-save (on edit, no Save button).
  async function saveDriverLogin(id, patch) {
    try {
      const updated = await api.updateDriver(id, patch)
      setDrivers((ds) => ds.map((x) => (x.id === id ? updated : x)))
      return updated
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
      throw err
    }
  }

  // Open a driver's full-screen detail in the Drivers tab (or Jobs →
  // Drivers Jobs): load that driver's accepted jobs once. Tapping
  // again, or Back / Close in the detail, closes it — through the
  // history layer, so the phone back button closes just the panel.
  async function toggleDriverPanel(driver) {
    if (openDriverId === driver.id) {
      if (!closeLayer(`driver-detail:${driver.id}`)) setOpenDriverId(null)
      return
    }
    setOpenDriverId(driver.id)
    pushLayer(`driver-detail:${driver.id}`, () => setOpenDriverId(null))
    if (!driverJobs[driver.id]) {
      try {
        const js = await api.listJobs({ driverId: driver.id, status: 'accepted' })
        setDriverJobs((prev) => ({ ...prev, [driver.id]: js }))
      } catch (err) {
        if (!handleAuthError(err)) setError(err.message)
      }
    }
  }

  // Job payment: Faraz taps Paid / Unpaid on an accepted job (Jobs tab).
  async function setJobPayment(job, paymentStatus) {
    if (job.paymentStatus === paymentStatus) return
    try {
      const updated = await api.setPayment(job.id, paymentStatus)
      setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)))
      setAcceptedAll((js) => js.map((j) => (j.id === updated.id ? updated : j)))
      setNotice(
        updated.paymentStatus === 'paid'
          ? `Marked paid — ${updated.suburb} ${fmtMoney(updated.pay)}.`
          : `Marked unpaid — ${updated.suburb} ${fmtMoney(updated.pay)}.`,
      )
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  const selectedWeek = weeks.find((w) => w.weekStart === week)
  const dayGroups = groupByDay(jobs)
  const weekTotal = sumPay(jobs)

  // Print — All Jobs weekly report (Faraz, 7 Dec 2026): one table per
  // day (Day | Suburb | Amount, then that day's total), the per-week
  // total and each driver's total, each driver in their own separate
  // section. Everything comes from the jobs already loaded
  // for the selected week — nothing hardcoded, nothing sampled — so the
  // day totals add up to the week total, and the driver sections (+ any
  // jobs not accepted yet) add up to the same week total. Sections are
  // grouped by the job's own driverId, so a job can never fall out of
  // the report even if its driver was later removed.
  function buildAllJobsPrint() {
    const sortJobs = (a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return (a.time || '').localeCompare(b.time || '')
    }
    const byDriver = new Map()
    for (const j of jobs) {
      if (!j.driverId) continue
      if (!byDriver.has(j.driverId)) byDriver.set(j.driverId, [])
      byDriver.get(j.driverId).push(j)
    }
    const driverSections = [...byDriver.entries()]
      .map(([driverId, dj]) => {
        const d = drivers.find((x) => x.id === driverId)
        const list = [...dj].sort(sortJobs)
        const total = sumPay(list)
        return {
          name: d ? d.name : dj[0].driverName || 'Driver',
          suburb: d && d.homeSuburb ? d.homeSuburb : '',
          jobs: list,
          total,
          paidTotal: sumPay(list.filter((j) => j.paymentStatus === 'paid')),
          owedTotal: sumPay(list.filter((j) => j.paymentStatus !== 'paid')),
        }
      })
      .sort((a, b) => b.total - a.total)
    const unacceptedJobs = jobs.filter((j) => !j.driverId)
    // Daily tables (Faraz, 7 Dec 2026): one table per day of the week —
    // Day | Suburb | Amount, then that day's total below. All 7 days of
    // the selected week are listed, even a day with no jobs ($0), so the
    // printed report always covers the whole week. Jobs inside a day are
    // in time order, same as the driver sections.
    const dayTables = []
    if (selectedWeek) {
      const [wy, wm, wd] = selectedWeek.weekStart.split('-').map(Number)
      for (let i = 0; i < 7; i++) {
        const dt = new Date(wy, wm - 1, wd + i)
        const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
        const list = jobs.filter((j) => j.date === iso).sort(sortJobs)
        dayTables.push({ date: iso, jobs: list, total: sumPay(list) })
      }
    } else {
      for (const g of dayGroups) dayTables.push({ date: g.date, jobs: [...g.jobs].sort(sortJobs), total: g.total })
    }
    return {
      weekLabel: selectedWeek ? selectedWeek.label : 'All Jobs',
      weekRange: selectedWeek ? fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd) : '',
      jobCount: jobs.length,
      weekTotal,
      dayTables,
      driverSections,
      unaccepted: unacceptedJobs.length
        ? { jobs: [...unacceptedJobs].sort(sortJobs), total: sumPay(unacceptedJobs) }
        : null,
      issued: fmtDate(todayISO()),
    }
  }

  // Dashboard totals, from all accepted jobs (any week).
  const today = todayISO()
  const thisMonday = mondayOf(today)
  const thisMonth = today.slice(0, 7)
  const todayTotal = sumPay(acceptedAll.filter((j) => j.date === today))
  const weekTotalAll = sumPay(acceptedAll.filter((j) => j.weekStart === thisMonday))
  const monthTotal = sumPay(acceptedAll.filter((j) => j.date.slice(0, 7) === thisMonth))
  const owedTotal = sumPay(acceptedAll.filter((j) => j.paymentStatus === 'owed'))

  // Per-driver totals for the Drivers list (all accepted jobs, any
  // week) — shown right-aligned in each driver's row, with a bold
  // totals footer under the list. Same data as everywhere else.
  const driverTotals = useMemo(() => {
    const m = new Map()
    for (const j of acceptedAll) {
      const e = m.get(j.driverId) || { count: 0, total: 0 }
      e.count += 1
      e.total += Number(j.pay) || 0
      m.set(j.driverId, e)
    }
    return m
  }, [acceptedAll])
  // Drivers list search (same fields as before) — the list, its header
  // and its totals footer all read from this one filtered list, so the
  // footer always matches the rows on screen.
  const visibleDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase()
    if (!q) return drivers
    return drivers.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.username || '').toLowerCase().includes(q) ||
        (d.vehicle || '').toLowerCase().includes(q) ||
        (d.homeSuburb || '').toLowerCase().includes(q) ||
        (d.notes || '').toLowerCase().includes(q),
    )
  }, [drivers, driverSearch])
  const visibleTotals = useMemo(() => {
    let jobs = 0
    let total = 0
    for (const d of visibleDrivers) {
      const t = driverTotals.get(d.id)
      if (t) {
        jobs += t.count
        total += t.total
      }
    }
    return { jobs, total }
  }, [visibleDrivers, driverTotals])
  const recentJobs = [...acceptedAll]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 5)

  // Weeks tab data: month total (current month, accepted jobs) + per-week
  // job counts and driver counts (distinct drivers per week, from the
  // accepted jobs). Progress bars are relative to the biggest week.
  const monthJobs = acceptedAll.filter((j) => j.date.slice(0, 7) === thisMonth)
  const monthLabel = new Date(`${thisMonth}-01T00:00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })
  const monthDrivers = new Set(monthJobs.map((j) => j.driverId)).size
  const latestWeekStart = weeks.length ? weeks[weeks.length - 1].weekStart : null
  const maxWeekTotal = Math.max(0, ...weeks.map((w) => w.total))
  function driversInWeek(weekStart) {
    return new Set(acceptedAll.filter((j) => j.weekStart === weekStart).map((j) => j.driverId)).size
  }

  if (!unlocked) {
    return (
      <section className="page page-admin">
        {pinError && <p className="error">{pinError}</p>}
        <LoginPanel initialRole="admin" lockRole onAdminUnlock={() => setUnlocked(true)} />
      </section>
    )
  }

  return (
    <section className="page page-admin">
      {/* Admin header: gold EK monogram + EK415 brand, the original style
          from the login hero (Faraz, 7 Dec 2026 evening: where the header
          said "Driver Jobs", EK415 should show instead). The F avatar
          (opens the profile menu) stays as is. The admin lock AND the
          message-sound toggle live ONLY in the profile menu (avatar, top
          corner) — nothing else in the header. */}
      <div className="screen-head">
        <div className="head-brand">
          <span className="head-monogram" aria-hidden="true">EK</span>
          <span className="head-brand-text">EK415</span>
        </div>
        <button
          type="button"
          className="avatar"
          onClick={() => window.dispatchEvent(new Event('ek415:open-menu'))}
          aria-label="Admin profile menu"
        >
          F
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {loading && <p className="muted">Loading…</p>}

      {/* Live message pop-up: a driver message that arrives while the
          panel is open shows right here, on top of whatever tab Faraz has
          open — driver name + message preview. Tap to open that chat. */}
      {msgAlert && (
        <div className="notify-banner" role="alert">
          <button
            type="button"
            className="notify-banner-main"
            onClick={() => {
              goTab('messages')
              openThread(msgAlert.driverId)
              setMsgAlert(null)
            }}
          >
            <strong>New message from {msgAlert.driverName}</strong>
            <span>{msgAlert.body}</span>
            <span className="notify-toast-action">Open chat →</span>
          </button>
          <button
            type="button"
            className="notify-toast-close"
            aria-label="Dismiss notification"
            onClick={() => setMsgAlert(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="tab-bar" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => goTab(t.id)}
          >
            {t.label}
            {t.id === 'messages' && unreadCount > 0 && <span className="tab-badge">{unreadCount}</span>}
          </button>
        ))}
      </div>

      {tab === 'home' && (
        <div className="dash">
          <div>
            <p className="dash-greet">Assalamualaikum, Faraz</p>
            <p className="dash-date">{fmtDate(today)}</p>
          </div>
          <div className="stat-row">
            <div className="stat">
              <span>Today</span>
              <strong>{fmtMoney(todayTotal)}</strong>
            </div>
            <div className="stat">
              <span>This Week</span>
              <strong>{fmtMoney(weekTotalAll)}</strong>
            </div>
            <div className="stat">
              <span>This Month</span>
              <strong>{fmtMoney(monthTotal)}</strong>
            </div>
            <div className="stat gold-border">
              <span>Still Owed</span>
              <strong>{fmtMoney(owedTotal)}</strong>
            </div>
          </div>
          <div className="dash-actions">
            <button type="button" className="btn btn-gold" onClick={() => { goTab('post'); openPostForm() }}>
              + Post a Job
            </button>
            {/* Homepage: "+ Add a Job" beside "+ Post a Job" (Faraz, 7 Dec
                2026, live fix) — it opens the separate manual Add Job
                form. "+ Add Driver" is NOT here any more; it stays in
                the Drivers section only. */}
            <button type="button" className="btn btn-outline" onClick={() => openAddJob()}>
              + Add a Job
            </button>
          </div>
          <div className="card">
            <div className="section-head">
              <h3>Recent jobs</h3>
              <button type="button" className="see-all" onClick={() => goTab('jobs')}>
                See all
              </button>
            </div>
            {recentJobs.length === 0 ? (
              <p className="muted">No accepted jobs yet — post a job and a driver will pick it up.</p>
            ) : (
              <ul className="recent-list">
                {recentJobs.map((j) => (
                  <li key={j.id} className="recent-job recent-job-click" onClick={() => openDetailJob(j)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') openDetailJob(j) }} title="Tap for full job detail">
                    <span className="recent-ava" aria-hidden="true">{initials(j.driverName)}</span>
                    <span className="recent-main">
                      <strong>{j.driverName || '—'}</strong>
                      <span className="muted small">
                        {j.pickup ? `${j.pickup} → ` : ''}
                        {j.dropoff || j.suburb}
                      </span>
                    </span>
                    <span className="recent-side">
                      <span className="money">{fmtMoney(j.pay)}</span>
                      <span className={`badge ${j.paymentStatus}`}>{j.paymentStatus === 'paid' ? 'Paid' : 'Owed'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="link-gold" onClick={() => goTab('estimate')}>
              Estimate — pay summary →
            </button>
          </div>
        </div>
      )}

      {tab === 'post' && (
        <div>
          <div className="screen-head" style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="back-btn" onClick={() => goBackOne()} aria-label="Back">
              ‹
            </button>
            <h2 className="screen-head-title plain" style={{ flex: 1 }}>Post a Job</h2>
          </div>
          <p className="muted small">No driver picked? The job goes on the open board — any driver can accept it. Pick a driver chip to send it straight to them.</p>
          {/* Post a Job lives behind ONE gold button (Faraz, 7 Dec 2026):
              the form itself opens full-screen — same fields as before
              (driver chips, pickup/drop-off with suggestions, suburb,
              date/time, pay, note). On submit the job posts and it goes
              back to the Jobs view, on the new job's week. Beside it,
              "Add Job" opens the SEPARATE Add Job form (driver dropdown
              at the top, manual job entry) — Post a Job itself is untouched. */}
          <div className="dash-actions">
            <button type="button" className="btn btn-gold" onClick={() => openPostForm()}>
              + Post a Job
            </button>
            <button type="button" className="btn btn-gold" onClick={() => openAddJob()}>
              Add Job
            </button>
          </div>
          {postOpen && (
            <div className="post-job-overlay" role="dialog" aria-label="Post a job">
              <div className="screen-head">
                <button type="button" className="back-btn" onClick={() => closePostForm()} aria-label="Back">
                  ‹
                </button>
                <h2 className="screen-head-title plain" style={{ flex: 1 }}>Post a Job</h2>
              </div>
              <p className="muted small">No driver picked? The job goes on the open board — any driver can accept it. Pick a driver chip to send it straight to them.</p>
              <JobForm
                drivers={drivers}
                showDriver={false}
                onSubmit={async (rows, opts) => {
                  const ok = await postJobs(rows, opts)
                  if (ok) {
                    closePostForm()
                    goTab('jobs')
                  }
                }}
                submitLabel="Post job"
                submitting={posting}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'drivers' && (
        <>
          <div>
            <div className="screen-head" style={{ marginBottom: '0.75rem' }}>
              <button type="button" className="back-btn" onClick={() => goBackOne()} aria-label="Back">
                ‹
              </button>
              <h2 className="screen-head-title plain" style={{ flex: 1 }}>Drivers</h2>
            </div>
            {/* "+ Add Driver" is the main button here (Faraz, 7 Dec 2026,
                corrected): it opens the Add Driver form full-screen, as
                before update #6. "Add Job" lives beside "+ Post a Job"
                in the Post tab — it is NOT in the Drivers section. */}
            <button type="button" className="btn btn-gold" onClick={() => openAddForm()}>
              + Add Driver
            </button>
            {addOpen && (
              <div className="full-form-overlay" role="dialog" aria-label="Add driver">
                <div className="screen-head">
                  <button type="button" className="back-btn" onClick={() => closeAddForm()} aria-label="Back">
                    ‹
                  </button>
                  <h2 className="screen-head-title plain" style={{ flex: 1 }}>Add Driver</h2>
                </div>
                <DriverForm
                  drivers={drivers}
                  onSave={async (data) => {
                    const ok = await saveNewDriver(data)
                    if (ok) closeAddForm()
                  }}
                />
              </div>
            )}
          </div>
          <div className="card">
            <div className="section-head">
              <h3>Drivers ({drivers.length})</h3>
            </div>
            <p className="muted small">
              Tap a driver&apos;s name to open their full-screen detail — their User ID and PIN at the top, then
              Today / Week / Month / Range tabs with that period&apos;s jobs, money, and Paid vs Still owed.
            </p>
            <input
              type="search"
              className="driver-search"
              value={driverSearch}
              onChange={(e) => setDriverSearch(e.target.value)}
              placeholder="Search for driver"
              aria-label="Search drivers"
            />
            {drivers.length === 0 ? (
              <p className="muted">No drivers yet — add one with the button above.</p>
            ) : (
              <>
              <div className="job-rows-head">
                <span>Driver</span>
                <span>Jobs · Amount</span>
              </div>
              <ul className="driver-list">
                {visibleDrivers
                  .map((d) => {
                    const t = driverTotals.get(d.id) || { count: 0, total: 0 }
                    return (
                    <li key={d.id} className={openDriverId === d.id ? 'open' : ''}>
                      <button type="button" className="driver-head" onClick={() => toggleDriverPanel(d)} aria-expanded={openDriverId === d.id}>
                        <span className="driver-ava" aria-hidden="true">{initials(d.name)}</span>
                        <span className="driver-head-main">
                          <strong>{d.name}</strong>
                          <span className={`presence-pill ${presence.drivers[d.id] ? 'on' : 'off'}`}>
                            <span className={presence.drivers[d.id] ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
                            {presence.drivers[d.id] ? 'Online' : 'Offline'}
                          </span>
                          <span className="muted small">
                            {d.username ? `@${d.username}` : 'No User ID yet'}
                            {d.homeSuburb ? ` · ${d.homeSuburb}` : ''}
                            {d.vehicle ? ` · ${d.vehicle}` : ''}
                          </span>
                        </span>
                        <span className="driver-head-total">
                          {t.count} job{t.count !== 1 ? 's' : ''} · {fmtMoney(t.total)}
                        </span>
                        <span className="driver-chev" aria-hidden="true">{openDriverId === d.id ? '▴' : '▾'}</span>
                      </button>
                      {openDriverId === d.id && (
                        <DriverPanel
                          driver={d}
                          jobs={driverJobs[d.id] || null}
                          weeks={weeks}
                          onSaveLogin={saveDriverLogin}
                          onEdit={() => openEditDriver(d)}
                          onDelete={() => deleteDriver(d)}
                          onClose={() => toggleDriverPanel(d)}
                          online={!!presence.drivers[d.id]}
                        />
                      )}
                    </li>
                    )
                  })}
              </ul>
              <div className="driver-list-total">
                <span>
                  {visibleDrivers.length} driver{visibleDrivers.length !== 1 ? 's' : ''}
                </span>
                <span>
                  <strong>
                    {visibleTotals.jobs} jobs · {fmtMoney(visibleTotals.total)}
                  </strong>
                </span>
              </div>
              </>
            )}
            {/* Edit-driver modal now lives at the page root (after the
                Edit-job modal) so it opens from the chat header and the
                Jobs tab too, not just the Drivers tab. */}
          </div>
        </>
      )}

      {tab === 'jobs' && (
        <div>
          <div className="screen-head" style={{ marginBottom: '0.75rem' }}>
            <div style={{ flex: 1 }}>
              <h2 className="screen-head-title plain">Jobs</h2>
              <p className="screen-head-sub">Today · {fmtDay(today)} · you set the status</p>
            </div>
            <button
              type="button"
              className="avatar"
              onClick={() => window.dispatchEvent(new Event('ek415:open-menu'))}
              aria-label="Admin profile menu"
            >
              F
            </button>
          </div>
          {/* All Jobs / Drivers Jobs — two views of the same jobs. All Jobs
              is the week-by-week card list; Drivers Jobs lists every driver
              and opens that driver's full-screen detail (Today / Week /
              Month tabs, User ID + PIN at the top). */}
          <div className="jobs-view-switch" role="tablist" aria-label="Jobs view">
            <button
              type="button"
              role="tab"
              aria-selected={jobsView === 'all'}
              className={jobsView === 'all' ? 'active' : ''}
              onClick={() => setJobsView('all')}
            >
              All Jobs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={jobsView === 'drivers'}
              className={jobsView === 'drivers' ? 'active' : ''}
              onClick={() => setJobsView('drivers')}
            >
              Drivers Jobs
            </button>
          </div>
          {jobsView === 'all' && (
            <>
              <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
              {selectedWeek && (
                <p className="muted">
                  {selectedWeek.label} · {fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd)} · {jobs.length} jobs ·{' '}
                  <strong className="gold">{fmtMoney(weekTotal)}</strong>
                </p>
              )}
              {/* Print all jobs (Faraz, 7 Dec 2026): prints this week's
                  jobs — daily totals, the week total and each driver's
                  total, each driver in their own section. */}
              <div className="jobs-print-row">
                <button
                  type="button"
                  className="btn btn-gold btn-small"
                  disabled={jobs.length === 0}
                  title="Print this week's jobs — daily totals, week total and each driver's total"
                  onClick={() => setAllJobsPrint(buildAllJobsPrint())}
                >
                  🖨 Print all jobs
                </button>
              </div>
              <p className="muted small">
                JNF = Job not fulfilled. Tap a FULFIL or PAY switch — it saves automatically, and the driver sees the
                same state in Find Jobs.
              </p>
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
                    <div className="admin-job-cards">
                      {g.jobs.map((job) => (
                        <div key={job.id} className="admin-job-card">
                          <div className="admin-job-head">
                            <span className="driver-ava" aria-hidden="true">{initials(job.driverName)}</span>
                            <span className="admin-job-name">
                              <strong>{job.driverName || 'Not accepted yet'}</strong>
                              <span className="muted small">
                                {fmtDay(job.date)}
                                {job.time ? ` · ${fmtTime12(job.time)}` : ''}
                                {job.pickup ? ` · ${job.pickup} → ` : ' · '}
                                {job.dropoff || job.suburb}
                              </span>
                            </span>
                            <span className="money">{fmtMoney(job.pay)}</span>
                          </div>
                          {job.status === 'accepted' ? (
                            <>
                              <div className="admin-job-switches">
                              <div className="admin-job-switch">
                                <span>Fulfil</span>
                                <span className="pill-switch" role="group" aria-label={`Fulfillment for ${job.suburb} job`}>
                                  <button
                                    type="button"
                                    className={job.fulfilled ? 'pill-opt fulfilled-on' : 'pill-opt'}
                                    aria-pressed={job.fulfilled}
                                    onClick={() => setJobFulfilled(job, true)}
                                  >
                                    ✓ Fulfilled
                                  </button>
                                  <button
                                    type="button"
                                    className={job.fulfilled ? 'pill-opt' : 'pill-opt jnf-on'}
                                    aria-pressed={!job.fulfilled}
                                    title="Job not fulfilled"
                                    aria-label="Job not fulfilled"
                                    onClick={() => setJobFulfilled(job, false)}
                                  >
                                    ✕ JNF
                                  </button>
                                </span>
                              </div>
                              <div className="admin-job-switch">
                                <span>Pay</span>
                                <span className="pill-switch" role="group" aria-label={`Payment for ${job.suburb} job`}>
                                  <button
                                    type="button"
                                    className={job.paymentStatus === 'paid' ? 'pill-opt paid-on' : 'pill-opt'}
                                    aria-pressed={job.paymentStatus === 'paid'}
                                    onClick={() => setJobPayment(job, 'paid')}
                                  >
                                    ✓ Paid
                                  </button>
                                  <button
                                    type="button"
                                    className={job.paymentStatus === 'owed' ? 'pill-opt unpaid-on' : 'pill-opt'}
                                    aria-pressed={job.paymentStatus === 'owed'}
                                    onClick={() => setJobPayment(job, 'owed')}
                                  >
                                    ✕ Unpaid
                                  </button>
                                </span>
                              </div>
                              </div>
                            </>
                          ) : (
                            <span className="badge posted">Not accepted yet</span>
                          )}
                          <div className="row-actions">
                            <button type="button" className="btn btn-outline btn-small" onClick={() => openEditJob(job)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-danger btn-small" onClick={() => deleteJob(job)}>
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </>
          )}
          {jobsView === 'drivers' && (
            <>
              <p className="muted small">
                Tap a driver to open their full-screen detail — Today / Week / Month / Range tabs with that period&apos;s jobs,
                money, and Paid vs Still owed, plus their User ID and PIN at the top.
              </p>
              {drivers.length === 0 ? (
                <p className="muted">No drivers yet — add one in the Drivers tab.</p>
              ) : (
                <>
                <div className="job-rows-head">
                  <span>Driver</span>
                  <span>Jobs · Amount</span>
                </div>
                <ul className="driver-list">
                  {drivers.map((d) => {
                    const dj = acceptedAll.filter((j) => j.driverId === d.id)
                    return (
                      <li key={d.id} className={openDriverId === d.id ? 'open' : ''}>
                        <button
                          type="button"
                          className="driver-head"
                          onClick={() => toggleDriverPanel(d)}
                          aria-expanded={openDriverId === d.id}
                        >
                          <span className="driver-ava" aria-hidden="true">{initials(d.name)}</span>
                          <span className="driver-head-main">
                            <strong>{d.name}</strong>
                            <span className={`presence-pill ${presence.drivers[d.id] ? 'on' : 'off'}`}>
                              <span className={presence.drivers[d.id] ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
                              {presence.drivers[d.id] ? 'Online' : 'Offline'}
                            </span>
                            <span className="muted small">
                              {d.username ? `@${d.username}` : 'No User ID yet'}
                              {d.homeSuburb ? ` · ${d.homeSuburb}` : ''}
                              {d.vehicle ? ` · ${d.vehicle}` : ''}
                            </span>
                          </span>
                          <span className="jobs-driver-total">
                            {dj.length} jobs · <strong>{fmtMoney(sumPay(dj))}</strong>
                          </span>
                          <span className="driver-chev" aria-hidden="true">{openDriverId === d.id ? '▴' : '▾'}</span>
                        </button>
                        {openDriverId === d.id && (
                          <DriverPanel
                            driver={d}
                            jobs={driverJobs[d.id] || null}
                            weeks={weeks}
                            onSaveLogin={saveDriverLogin}
                            onEdit={() => openEditDriver(d)}
                            onDelete={() => deleteDriver(d)}
                            onClose={() => toggleDriverPanel(d)}
                            online={!!presence.drivers[d.id]}
                          />
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div className="driver-list-total">
                  <span>
                    {drivers.length} driver{drivers.length !== 1 ? 's' : ''}
                  </span>
                  <span>
                    <strong>
                      {acceptedAll.length} jobs · {fmtMoney(sumPay(acceptedAll))}
                    </strong>
                  </span>
                </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'weeks' && (
        <div>
          <div className="screen-head" style={{ marginBottom: '0.75rem' }}>
            <div style={{ flex: 1 }}>
              <h2 className="screen-head-title plain">Weeks</h2>
              <p className="screen-head-sub">{monthLabel}</p>
            </div>
            <button
              type="button"
              className="avatar"
              onClick={() => window.dispatchEvent(new Event('ek415:open-menu'))}
              aria-label="Admin profile menu"
            >
              F
            </button>
          </div>
          <div className="weeks-list">
            <div className="card week-total-card">
              <span className="week-total-label">Month Total · {monthLabel.split(' ')[0]}</span>
              <div className="week-total-amount">{fmtMoney(monthTotal)}</div>
              <span className="week-total-meta">
                {monthJobs.length} jobs · {monthDrivers} drivers
              </span>
            </div>
            {weeks.length === 0 ? (
              <p className="muted">No weeks yet — post a job and weeks appear here.</p>
            ) : (
              [...weeks].reverse().map((w) => (
                <button
                  key={w.weekStart}
                  type="button"
                  className={w.weekStart === latestWeekStart ? 'week-item current' : 'week-item'}
                  onClick={() => {
                    setWeek(w.weekStart)
                    goTab('jobs')
                    scrollMainToTop()
                  }}
                >
                  <span className="week-item-head">
                    <strong>
                      {w.label} {w.weekStart === latestWeekStart && <span className="current-pill">Current</span>}
                    </strong>
                    <span className="money">{fmtMoney(w.total)}</span>
                  </span>
                  <span className="week-item-meta">
                    {fmtWeekRange(w.weekStart, w.weekEnd).replace(/ \d{4}$/, '')} · {w.jobCount} jobs · {driversInWeek(w.weekStart)} drivers
                  </span>
                  <span className="week-progress" aria-hidden="true">
                    <span
                      className="week-progress-fill"
                      style={{ display: 'block', width: maxWeekTotal > 0 ? `${Math.round((w.total / maxWeekTotal) * 100)}%` : '0%' }}
                    />
                  </span>
                </button>
              ))
            )}
          </div>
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
          <div className="section-head">
            <h3>
              Messages
              {unreadCount > 0 && <span className="tab-badge"> {unreadCount} unread</span>}
            </h3>
          </div>
          {selectedThread ? (
            <div className="chat-view chat-fullscreen">
              {(() => {
                const t = threads.find((x) => x.driverId === selectedThread)
                const d = drivers.find((x) => x.id === selectedThread)
                const name = t?.driverName || d?.name || 'Driver'
                const suburb = d?.homeSuburb || null
                // Real presence: Online ONLY while this driver's app is
                // open and heartbeating — otherwise Offline, never faked.
                const online = !!presence.drivers[selectedThread]
                return (
                  <div className="chat-view-head">
                    <button type="button" className="back-btn" onClick={() => { if (!closeLayer(`chat-thread:${selectedThread}`)) setSelectedThread(null) }} aria-label="All conversations">
                      ‹
                    </button>
                    {/* Faraz, 7 Dec 2026: the driver's profile icon in the
                        chat header is tappable — it opens that driver's
                        profile so he can add/edit the phone number and
                        the rest of the profile right from the chat. */}
                    {d ? (
                      <button type="button" className="avatar sm chat-head-avatar" onClick={() => openEditDriver(d)} aria-label={`View and edit ${name}'s profile`} title="View and edit profile">
                        {initials(name)}
                      </button>
                    ) : (
                      <span className="avatar sm static" aria-hidden="true">{initials(name)}</span>
                    )}
                    <span className="chat-head-info">
                      <strong>{name}</strong>
                      <span className="chat-head-online">
                        <span className={online ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
                        {online ? 'Online' : 'Offline'}{suburb ? ` · ${suburb}` : ''}
                      </span>
                    </span>
                    {d?.phone && (
                      <a className="chat-head-call" href={`tel:${d.phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${name}`}>
                        <BarIcon name="phone" />
                      </a>
                    )}
                  </div>
                )
              })()}
              {threadLoading && threadMessages.length === 0 ? (
                <p className="muted">Loading conversation…</p>
              ) : threadMessages.length === 0 ? (
                <p className="muted">No messages in this conversation yet.</p>
              ) : (
                <ul className="chat-list" ref={chatListRef}>
                  <li className="chat-day-pill">
                    {threadMessages.length && threadMessages[0].createdAt.slice(0, 10) === today ? 'Today' : fmtDay(threadMessages[0]?.createdAt.slice(0, 10) || today)}
                  </li>
                  {threadMessages.map((m) => (
                    <li key={m.id} className={m.senderRole === 'admin' ? 'chat-msg me' : 'chat-msg them'}>
                      <span className="chat-body">{m.body}</span>
                      <span className="chat-time">
                        {fmtDateTime(m.createdAt)}
                        {m.senderRole === 'admin' ? ' ✓✓' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <form className="chat-input" onSubmit={sendReply}>
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Message ${threads.find((t) => t.driverId === selectedThread)?.driverName?.split(' ')[0] || 'driver'}…`}
                  maxLength={2000}
                  required
                />
                <button type="submit" className="send-round" disabled={sendingReply} aria-label="Send message">
                  ➤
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
                        <span className="avatar sm static" aria-hidden="true">{initials(t.driverName)}</span>
                        <span className="thread-item-main">
                          <span className="thread-name">
                            <strong>{t.driverName}</strong>
                            <span className={`presence-pill ${presence.drivers[t.driverId] ? 'on' : 'off'}`}>
                              <span className={presence.drivers[t.driverId] ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
                              {presence.drivers[t.driverId] ? 'Online' : 'Offline'}
                            </span>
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

      {/* Mobile bottom bar (screenshot): Home · Drivers · Post (round gold
          + button, raised in the centre) · Weeks · Chat. FIXED (Faraz,
          7 Dec 2026): stuck in one place at the bottom, always visible,
          never moving — all content sits above it. On phones the top
          tab row hides and this bar takes over. The round + Post button
          opens the full-screen Post a Job form DIRECTLY (Faraz, 7 Dec
          2026, live fix) — same as the "+ Post a Job" button, not just
          the Post tab. */}
      <BottomBar label="Admin sections">
          {BOTTOM_TABS.map((t) =>
            t.round ? (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? 'page' : undefined}
                className={`post-round-btn ${tab === t.id ? 'active' : ''}`}
                aria-label="Post a job"
                onClick={() => {
                  // Round + Post (Faraz, 7 Dec 2026, live fix): open the
                  // full-screen Post a Job form at once — Pickup,
                  // Drop-off, Suburb, Date, Time, Pay, all aligned —
                  // instead of only switching to the Post tab. Same as
                  // the "+ Post a Job" button on the homepage.
                  goTab(t.id)
                  openPostForm()
                }}
              >
                <span className="post-round" aria-hidden="true">＋</span>
                <span className="post-round-label">Post</span>
              </button>
            ) : (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? 'page' : undefined}
                className={tab === t.id ? 'active' : ''}
                onClick={() => {
                  goTab(t.id)
                }}
              >
                <BarIcon name={t.icon} />
                {t.label}
                {t.id === 'messages' && unreadCount > 0 && <span className="tab-badge">{unreadCount}</span>}
              </button>
            ),
          )}
      </BottomBar>

      {/* Add Job — its OWN full-screen form (Faraz, 7 Dec 2026), separate
          from Post a Job, which stays exactly as it is. Rendered at the
          page root so it opens from the homepage and anywhere else it
          is called from. A driver dropdown sits at the top of the
          form; Faraz picks one, fills in the job, and it is added
          straight to that driver — it shows in Jobs and Estimate like
          any other job. */}
      {addJobOpen && (
        <div className="add-job-overlay" role="dialog" aria-label="Add job">
          <div className="screen-head">
            <button type="button" className="back-btn" onClick={() => closeAddJob()} aria-label="Back">
              ‹
            </button>
            <h2 className="screen-head-title plain" style={{ flex: 1 }}>Add Job</h2>
          </div>
          <p className="muted small">Pick the driver this job is for, then fill in the job — it is added straight to them and shows in Jobs and Estimate.</p>
          <AddJobForm
            drivers={drivers}
            onSubmit={async (rows, opts) => {
              const ok = await postJobs(rows, opts)
              if (ok) {
                closeAddJob()
                goTab('jobs')
              }
            }}
            submitLabel="Add job"
            submitting={posting}
          />
        </div>
      )}

      {editingJob && (
        <div className="modal-backdrop" onClick={() => closeEditJob()}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <button type="button" className="back-btn" onClick={() => closeEditJob()} aria-label="Back">
                ‹
              </button>
              <h3>Edit job</h3>
            </div>
            <JobEditForm
              job={editingJob}
              drivers={drivers}
              onSave={async (patch) => {
                try {
                  const updated = await api.updateJob(editingJob.id, patch)
                  setJobs((js) => js.map((j) => (j.id === updated.id ? updated : j)))
                  closeEditJob()
                  setNotice('Job updated.')
                } catch (err) {
                  if (!handleAuthError(err)) setError(err.message)
                }
              }}
              onCancel={() => closeEditJob()}
            />
          </div>
        </div>
      )}

      {/* Edit driver — at the page root (Faraz, 7 Dec 2026) so it opens
          from anywhere: the Drivers tab, the Jobs tab, and the driver's
          profile icon in the chat header. Same form as Add Driver
          (name, phone, vehicle, home suburb, notes); saving updates the
          driver through the backend, so the in-chat Call button dials
          the new number straight away. */}
      {editingDriver && (
        <div className="modal-backdrop" onClick={() => closeEditDriver()}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <button type="button" className="back-btn" onClick={() => closeEditDriver()} aria-label="Back">
                ‹
              </button>
              <h3>Edit driver</h3>
            </div>
            <DriverForm
              drivers={drivers}
              initial={editingDriver}
              onSave={async (data) => {
                try {
                  const updated = await api.updateDriver(editingDriver.id, data)
                  setDrivers((ds) => ds.map((x) => (x.id === editingDriver.id ? updated : x)))
                  closeEditDriver()
                  setNotice(`Driver ${updated.name} updated.`)
                } catch (err) {
                  if (!handleAuthError(err)) setError(err.message)
                }
              }}
              onCancel={() => closeEditDriver()}
            />
          </div>
        </div>
      )}

      {/* Full job detail (Faraz, 7 Dec 2026): tapping a Recent job on
          Home opens the whole job — driver, date/time, route, note,
          pay, and its Fulfilled/JNF + Paid/Unpaid state. View only;
          changes happen in Jobs. */}
      {detailJob && (
        <div className="modal-backdrop" onClick={() => closeDetailJob()}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <button type="button" className="back-btn" onClick={() => closeDetailJob()} aria-label="Back">
                ‹
              </button>
              <h3>Job detail</h3>
            </div>
            <dl className="job-detail">
              <div>
                <dt>Driver</dt>
                <dd>{detailJob.driverName || 'Not accepted yet'}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>
                  {fmtDay(detailJob.date)}
                  {detailJob.time ? ` · ${detailJob.time}` : ''}
                </dd>
              </div>
              <div>
                <dt>Pickup</dt>
                <dd>{detailJob.pickup || '—'}</dd>
              </div>
              <div>
                <dt>Drop-off</dt>
                <dd>{detailJob.dropoff || detailJob.suburb}</dd>
              </div>
              <div>
                <dt>Suburb</dt>
                <dd>{detailJob.suburb}</dd>
              </div>
              {detailJob.details && (
                <div>
                  <dt>Note</dt>
                  <dd>{detailJob.details}</dd>
                </div>
              )}
              <div>
                <dt>Pay</dt>
                <dd>{fmtMoney(detailJob.pay)}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd className="driver-job-badges">
                  {detailJob.fulfilled ? (
                    <span className="badge fulfilled">✓ Fulfilled</span>
                  ) : (
                    <span className="badge not-fulfilled" title="Job not fulfilled">JNF</span>
                  )}
                  <span className={`badge ${detailJob.paymentStatus}`}>
                    {detailJob.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                  </span>
                </dd>
              </div>
            </dl>
            <div className="form-actions">
              <button type="button" className="btn btn-gold" onClick={() => closeDetailJob()}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Jobs print report — rendered at the page root (portal into
          document.body); the print stylesheet shows only the report. */}
      <AllJobsPrint report={allJobsPrint} onDone={() => setAllJobsPrint(null)} />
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

// Driver detail panel (Drivers tab and Jobs → Drivers Jobs): a NEW
// FULL-SCREEN window (in-app overlay, not a browser tab) that opens when
// Faraz taps a driver. Top: the driver's login strip — User ID and PIN,
// ✎ Edit / Reset PIN, auto-saving on edit, typed by Faraz, never
// auto-generated. Below: the schedule in four tabs — TODAY / WEEK /
// MONTH / RANGE (Range = a From–To date filter with presets + Show
// jobs; it pre-fills the driver's most recent week with jobs). The Week tab groups the driver's jobs BY WEEK (Week One /
// Week Two / … with date ranges, newest first, each group headed with
// its label + range + count + total + Paid vs Still owed); every job
// row carries its week label. Each tab shows that period's jobs
// (pickup → drop-off, day + time, suburb, amount), how many jobs, how
// much money, and the Paid vs Still owed split; every job row carries
// its Paid/Unpaid and Fulfilled/JNF pills. A Day / Week / Month
// invoice picker + Print button builds a print-friendly EK415 invoice
// for just that period (no Range in the picker — on the Range tab,
// Print prints the invoice for the chosen range instead). All numbers from this driver's real jobs in
// D1 (today = current day, week = current week Mon–Sun, month =
// current calendar month). Week labels come from /api/weeks — the same
// chronological "Week One" numbering the backend uses.
function DriverPanel({ driver, jobs, weeks = [], onSaveLogin, onEdit, onDelete, onClose, online = false }) {
  const [period, setPeriod] = useState('today') // 'today' | 'week' | 'month' | 'range'
  const [invoicePeriod, setInvoicePeriod] = useState('today') // invoice picker: 'today' | 'week' | 'month' only — no Range (Faraz, 7 Dec 2026)
  const [invoice, setInvoice] = useState(null)
  // Custom date range (Faraz, 7 Dec 2026 — "is date se le ke is date
  // tak"): a From date and a To date filter this driver's jobs.
  // rangeFrom/rangeTo are the APPLIED range (what the list shows);
  // rangeFromDraft/rangeToDraft are what the pickers hold until Faraz
  // taps "Show jobs" — typing a date never flashes a half-picked list.
  const [rangeFrom, setRangeFrom] = useState('')
  const [rangeTo, setRangeTo] = useState('')
  const [rangeFromDraft, setRangeFromDraft] = useState('')
  const [rangeToDraft, setRangeToDraft] = useState('')
  const total = jobs ? jobs.reduce((s, j) => s + (Number(j.pay) || 0), 0) : 0

  // Week labels, from the global weeks list (same numbering as the
  // backend: Week One = earliest week with jobs). Falls back to a
  // plain "Week of Mon 30 Nov" label when the list has not loaded.
  const weekMap = useMemo(() => new Map((weeks || []).map((w) => [w.weekStart, w])), [weeks])
  function weekInfo(weekStart) {
    const w = weekMap.get(weekStart)
    return w ? { label: w.label, weekEnd: w.weekEnd } : { label: `Week of ${fmtDay(weekStart)}`, weekEnd: weekEndOf(weekStart) }
  }
  const weekLabelFor = (j) => weekInfo(j.weekStart || mondayOf(j.date)).label

  // Current periods, from this driver's own jobs.
  const today = todayISO()
  const weekStart = mondayOf(today)
  const month = today.slice(0, 7)
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })
  const todayJobs = (jobs || []).filter((j) => j.date === today)
  const weekJobs = (jobs || []).filter((j) => j.weekStart === weekStart)
  const monthJobs = (jobs || []).filter((j) => (j.date || '').slice(0, 7) === month)
  // Custom range: only this driver's jobs whose date falls inside
  // From–To, both ends included. A From later than To is read as the
  // same range swapped, so the list never flips empty on a typo. With
  // no dates picked yet the range is empty on purpose — the panel shows
  // a "pick a date" hint, never an old list.
  const rangeJobs = useMemo(() => {
    if (!rangeFrom || !rangeTo) return []
    const from = rangeFrom <= rangeTo ? rangeFrom : rangeTo
    const to = rangeFrom <= rangeTo ? rangeTo : rangeFrom
    return (jobs || []).filter((j) => j.date >= from && j.date <= to)
  }, [jobs, rangeFrom, rangeTo])
  // Last day (YYYY-MM-DD) of a YYYY-MM month — for the This Month preset.
  function monthEndOf(monthStr) {
    const [y, m] = monthStr.split('-').map(Number)
    const last = new Date(y, m, 0).getDate()
    return `${monthStr}-${String(last).padStart(2, '0')}`
  }

  // All weeks this driver has jobs in, newest first — the Week tab
  // shows every week as its own headed section with its total.
  const weekGroups = useMemo(() => {
    const byWeek = new Map()
    for (const j of jobs || []) {
      const ws = j.weekStart || mondayOf(j.date)
      if (!byWeek.has(ws)) byWeek.set(ws, [])
      byWeek.get(ws).push(j)
    }
    return [...byWeek.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([ws, js]) => ({
        weekStart: ws,
        jobs: [...js].sort((a, b) => {
          if (a.date !== b.date) return a.date < b.date ? 1 : -1
          return (a.time || '').localeCompare(b.time || '')
        }),
        total: sumPay(js),
      }))
  }, [jobs])

  function pickPeriod(p) {
    // Opening Range with no dates yet pre-fills the driver's most recent
    // week WITH jobs (Week One, 30 Nov–6 Dec, for the seed drivers) — the
    // list shows at once. Pre-filling "this week so far" left Range empty
    // whenever the current week had no jobs yet, which is why it looked
    // broken on Faraz's phone (7 Dec 2026: the current week starts 7 Dec,
    // all 46 real jobs are 30 Nov–6 Dec, so Range opened on 0 jobs / $0).
    if (p === 'range' && (!rangeFrom || !rangeTo)) {
      const latest = weekGroups[0]
      if (latest) {
        const from = latest.weekStart
        const to = weekEndOf(latest.weekStart)
        setRangeFrom(from)
        setRangeTo(to)
        setRangeFromDraft(from)
        setRangeToDraft(to)
      }
    }
    setPeriod(p)
    if (p !== 'range') setInvoicePeriod(p) // the invoice defaults to the period on screen; the picker has no Range
  }

  // Print invoice for one period only: one day's jobs, one week's, one
  // month's, or the custom From–To range — chosen by the Day / Week /
  // Month / Range picker next to Print.
  function buildInvoice(kind) {
    const list = kind === 'today' ? todayJobs : kind === 'week' ? weekJobs : kind === 'range' ? rangeJobs : monthJobs
    const meta =
      kind === 'today'
        ? { label: 'One day', range: fmtDay(today) }
        : kind === 'week'
          ? { label: weekInfo(weekStart).label, range: fmtWeekRange(weekStart, weekInfo(weekStart).weekEnd) }
          : kind === 'range'
            ? { label: 'Custom range', range: rangeFrom && rangeTo ? `${fmtDay(rangeFrom)} – ${fmtDay(rangeTo)}` : '—' }
            : { label: monthLabel, range: monthLabel }
    const totalAmount = sumPay(list)
    const paidTotal = sumPay(list.filter((j) => j.paymentStatus === 'paid'))
    return {
      driverName: driver.name,
      userId: driver.username || '',
      periodLabel: meta.label,
      periodRange: meta.range,
      jobs: [...list].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1
        return (a.time || '').localeCompare(b.time || '')
      }),
      totalJobs: list.length,
      totalAmount,
      paidTotal,
      owedTotal: totalAmount - paidTotal,
    }
  }

  const periods = {
    today: { label: 'Today', sub: fmtDay(today), jobs: todayJobs, empty: 'today' },
    week: { label: 'Week', sub: `${weekInfo(weekStart).label} · ${fmtWeekRange(weekStart, weekInfo(weekStart).weekEnd)}`, jobs: weekJobs, empty: 'this week' },
    month: { label: 'Month', sub: monthLabel, jobs: monthJobs, empty: 'this month' },
    range: {
      label: 'Range',
      sub: rangeFrom && rangeTo ? `${fmtDay(rangeFrom)} – ${fmtDay(rangeTo)}` : 'Pick a From and To date',
      jobs: rangeJobs,
      empty: 'in this range',
    },
  }
  const current = periods[period]
  // Newest day first, times in order within a day.
  const periodJobs = [...current.jobs].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    return (a.time || '').localeCompare(b.time || '')
  })
  const periodTotal = sumPay(current.jobs)
  const periodPaid = sumPay(current.jobs.filter((j) => j.paymentStatus === 'paid'))
  const periodOwed = periodTotal - periodPaid

  return (
    <div className="driver-detail-overlay" role="dialog" aria-label={`Driver detail — ${driver.name}`}>
      <div className="driver-detail-head">
        <button type="button" className="back-btn" onClick={onClose} aria-label="Back to drivers">
          ‹
        </button>
        <div style={{ flex: 1 }}>
          <h2 className="screen-head-title plain">{driver.name}</h2>
          <span className="muted small">
            {driver.username ? `@${driver.username}` : 'No User ID yet'}
            {driver.homeSuburb ? ` · ${driver.homeSuburb}` : ''}
            {driver.phone ? (
              <>
                {' · '}
                {driver.phone}
                {/* Gold handset beside the phone number — tap to call
                    this driver straight from their profile. */}
                <a className="profile-call" href={`tel:${driver.phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${driver.name}`} title="Call this driver">
                  <BarIcon name="phone" />
                </a>
              </>
            ) : (
              ''
            )}
            {driver.vehicle ? ` · ${driver.vehicle}` : ''}
          </span>
          <span className={`presence-pill ${online ? 'on' : 'off'}`}>
            <span className={online ? 'online-dot' : 'offline-dot'} aria-hidden="true" />
            {online ? 'Online now' : 'Offline'}
          </span>
        </div>
      </div>
      <DriverLoginStrip driver={driver} onSave={onSaveLogin} />
      {jobs === null ? (
        <p className="muted small">Loading their jobs…</p>
      ) : (
        <>
          <p className="driver-covered">
            Jobs covered: <strong>{jobs.length} all time</strong> · <strong className="gold">{fmtMoney(total)} earned</strong>
          </p>
          <div className="jobs-view-switch" role="tablist" aria-label="Schedule period">
            {['today', 'week', 'month', 'range'].map((p) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={period === p}
                className={period === p ? 'active' : ''}
                onClick={() => pickPeriod(p)}
              >
                {periods[p].label}
              </button>
            ))}
          </div>
          {period === 'range' && (
            <div className="range-filter">
              <div className="range-filter-row">
                <label>
                  From
                  <IconPickerField kind="date" value={rangeFromDraft} onChange={setRangeFromDraft} placeholder="Pick a date" ariaLabel="From date" />
                </label>
                <label>
                  To
                  <IconPickerField kind="date" value={rangeToDraft} onChange={setRangeToDraft} placeholder="Pick a date" ariaLabel="To date" />
                </label>
                <button
                  type="button"
                  className="btn btn-gold"
                  disabled={!rangeFromDraft || !rangeToDraft}
                  title={!rangeFromDraft || !rangeToDraft ? 'Pick a From and To date first' : 'Show this driver’s jobs in the chosen range'}
                  onClick={() => {
                    setRangeFrom(rangeFromDraft)
                    setRangeTo(rangeToDraft)
                  }}
                >
                  Show jobs
                </button>
              </div>
              <div className="range-presets" role="group" aria-label="Quick ranges">
                <button type="button" onClick={() => { setRangeFrom(today); setRangeTo(today); setRangeFromDraft(today); setRangeToDraft(today) }}>
                  Today
                </button>
                <button type="button" onClick={() => { setRangeFrom(weekStart); setRangeTo(weekEndOf(weekStart)); setRangeFromDraft(weekStart); setRangeToDraft(weekEndOf(weekStart)) }}>
                  This Week
                </button>
                <button type="button" onClick={() => { setRangeFrom(`${month}-01`); setRangeTo(monthEndOf(month)); setRangeFromDraft(`${month}-01`); setRangeToDraft(monthEndOf(month)) }}>
                  This Month
                </button>
              </div>
            </div>
          )}
          <div className="card period-card">
            <span className="muted small">{current.sub}</span>
            <strong className="period-total">{fmtMoney(periodTotal)}</strong>
            <span className="muted small">
              {current.jobs.length} job{current.jobs.length !== 1 ? 's' : ''}{' '}
              {period === 'today' ? 'today' : period === 'week' ? 'this week' : period === 'range' ? 'in this range' : 'this month'}
            </span>
            <div className="period-split">
              <span className="period-paid">Paid {fmtMoney(periodPaid)}</span>
              <span className="period-owed">Still owed {fmtMoney(periodOwed)}</span>
            </div>
          </div>
          {period === 'week' ? (
            <>
              <div className="job-rows-head">
                <span>Day · Job · Suburb</span>
                <span>Amount</span>
              </div>
              {weekGroups.length === 0 ? (
                <p className="muted">No jobs yet.</p>
              ) : (
                weekGroups.map((g) => {
                  const info = weekInfo(g.weekStart)
                  const isCurrent = g.weekStart === weekStart
                  const gPaid = sumPay(g.jobs.filter((j) => j.paymentStatus === 'paid'))
                  return (
                    <div key={g.weekStart} className="week-group">
                      <div className="week-group-head">
                        <span>
                          {info.label} · {fmtWeekRange(g.weekStart, info.weekEnd)}
                        </span>
                        <span className="week-group-total">
                          {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''} · {fmtMoney(g.total)}
                        </span>
                        {isCurrent && (
                          <span className="badge current">Current</span>
                        )}
                        <span className="week-group-split">
                          Paid {fmtMoney(gPaid)} · Still owed {fmtMoney(g.total - gPaid)}
                        </span>
                      </div>
                      <DriverJobRows jobs={g.jobs} weekLabelFor={weekLabelFor} />
                    </div>
                  )
                })
              )}
            </>
          ) : period === 'range' && (!rangeFrom || !rangeTo) ? (
            <p className="muted">Pick a From and To date to see this driver&apos;s jobs in that range.</p>
          ) : periodJobs.length === 0 ? (
            <p className="muted">No jobs {current.empty} yet.</p>
          ) : (
            <>
              <div className="job-rows-head">
                <span>Day · Job · Suburb</span>
                <span>Amount</span>
              </div>
              <DriverJobRows jobs={periodJobs} weekLabelFor={weekLabelFor} />
            </>
          )}
        </>
      )}
      {driver.notes && <p className="muted small">Note: {driver.notes}</p>}
      <div className="invoice-row">
        {/* The invoice period picker has Day / Week / Month only — no
            Range (Faraz, 7 Dec 2026). On the Range tab the picker does
            not apply: Print prints the invoice for the chosen range. */}
        {period === 'range' ? (
          <span className="muted small">
            Custom range · {rangeFrom && rangeTo ? `${fmtDay(rangeFrom)} – ${fmtDay(rangeTo)}` : '—'}
          </span>
        ) : (
          <div className="jobs-view-switch" role="group" aria-label="Invoice period">
            {['today', 'week', 'month'].map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={invoicePeriod === p}
                className={invoicePeriod === p ? 'active' : ''}
                onClick={() => setInvoicePeriod(p)}
              >
                {p === 'today' ? 'Day' : p === 'week' ? 'Week' : 'Month'}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn-gold btn-small"
          disabled={period === 'range' && (!rangeFrom || !rangeTo)}
          title={period === 'range' && (!rangeFrom || !rangeTo) ? 'Pick a From and To date first' : 'Print invoice for this period'}
          onClick={() => setInvoice(buildInvoice(period === 'range' ? 'range' : invoicePeriod))}
        >
          🖨 Print invoice
        </button>
      </div>
      <div className="row-actions">
        <button type="button" className="btn btn-outline btn-small" onClick={onEdit}>
          Edit
        </button>
        <button type="button" className="btn btn-danger btn-small" onClick={onDelete}>
          Delete
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>
          Close
        </button>
      </div>
      <InvoicePrint invoice={invoice} onDone={() => setInvoice(null)} />
    </div>
  )
}

// One individual job row inside a Today / Week / Month tab. Every row
// shows all four facts Faraz asked for (7 Dec 2026): (1) which job —
// pickup → drop-off, (2) which day — date/day + time, (3) which suburb,
// (4) how much amount — plus the week label and the two states Faraz
// sets in Jobs (Fulfilled/JNF + Paid/Unpaid). No row shows only a
// route or amount.
function DriverJobRows({ jobs, weekLabelFor }) {
  return (
    <ul className="driver-job-rows">
      {jobs.map((j) => (
        <li key={j.id}>
          <span className="driver-job-when">
            {fmtDay(j.date)}
            {j.time ? ` · ${fmtTime12(j.time)}` : ''}
            {weekLabelFor ? ` · ${weekLabelFor(j)}` : ''}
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
              <span className="badge not-fulfilled" title="Job not fulfilled">JNF</span>
            )}
            <span className={`badge ${j.paymentStatus}`}>{j.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

// Login strip — the "Login — allotted by you" box at the top of a driver's
// panel. The allotted User ID sits on top with just an ✎ Edit option; below
// it a PIN field pre-filled with the existing PIN. Editing the User ID or
// PIN updates automatically on edit (auto-save, debounced ~600ms, no Save
// button) and flashes "✓ Updated". PINs are digits only, max 6. Only the
// admin panel ever renders this — it is the only place logins are managed.
function DriverLoginStrip({ driver, onSave }) {
  const [editing, setEditing] = useState(false)
  const [userId, setUserId] = useState(driver.username || '')
  const [pin, setPinValue] = useState(driver.pin || '')
  const [savedAt, setSavedAt] = useState(0)
  const [stripError, setStripError] = useState('')
  const timerRef = useRef(null)

  // Follow the driver record when it changes from the outside (e.g. after
  // a save returns the updated driver) — but never while typing.
  const typingRef = useRef(false)
  useEffect(() => {
    if (!typingRef.current) {
      setUserId(driver.username || '')
      setPinValue(driver.pin || '')
    }
  }, [driver.username, driver.pin])

  useEffect(() => () => clearTimeout(timerRef.current), [])

  function flashSaved() {
    setSavedAt(Date.now())
    setTimeout(() => setSavedAt(0), 1800)
  }

  function scheduleSave(patch) {
    clearTimeout(timerRef.current)
    typingRef.current = true
    timerRef.current = setTimeout(async () => {
      typingRef.current = false
      setStripError('')
      try {
        await onSave(driver.id, patch)
        flashSaved()
      } catch (err) {
        setStripError(err.message || 'Could not save — try again.')
      }
    }, 600)
  }

  function onUserIdChange(v) {
    setUserId(v)
    scheduleSave({ username: v })
  }

  function onPinChange(v) {
    const digits = v.replace(/\D/g, '').slice(0, 6)
    setPinValue(digits)
    scheduleSave({ pin: digits })
  }

  async function clearPin() {
    if (!window.confirm(`Remove the login PIN for ${driver.name}? They will not be able to log in until a new PIN is set.`)) return
    setStripError('')
    try {
      await onSave(driver.id, { pin: '' })
      setPinValue('')
      flashSaved()
    } catch (err) {
      setStripError(err.message || 'Could not save — try again.')
    }
  }

  return (
    <div className="login-strip glass-frame">
      <div className="login-strip-head">
        <span>Login — allotted by you</span>
        <button type="button" className="btn btn-gold btn-small" onClick={() => setEditing((e) => !e)}>
          {editing ? 'Done' : '✎ Edit'}
        </button>
      </div>
      {editing && (
        <p className="muted small">Type the new User ID or PIN — it updates automatically as you type, no save button.</p>
      )}
      <label>
        User ID
        <input
          type="text"
          value={userId}
          readOnly={!editing}
          onChange={(e) => onUserIdChange(e.target.value)}
          placeholder="Type a User ID for this driver"
          autoComplete="off"
        />
      </label>
      <label>
        PIN
        <span className="pin-field">
          <input
            type="text"
            inputMode="numeric"
            value={pin}
            readOnly={!editing}
            onChange={(e) => onPinChange(e.target.value)}
            placeholder="Type a PIN"
            autoComplete="off"
            aria-label={`Login PIN for ${driver.name}`}
          />
          {savedAt > 0 && <span className="saved-flash">✓ Updated</span>}
        </span>
      </label>
      {driver.pin && editing && (
        <button type="button" className="btn btn-ghost btn-small" onClick={clearPin}>
          Reset PIN
        </button>
      )}
      {stripError && <p className="error small">{stripError}</p>}
    </div>
  )
}

// Add Driver form (screenshot 04): FULL NAME, PHONE, VEHICLE, HOME SUBURB
// (field + quick-pick chips), NOTES — then, in Add mode only, the User ID
// and login PIN, both typed by Faraz (nothing auto-generated). In Edit
// mode the login strip in the driver's panel is used instead.
function DriverForm({ initial, drivers = [], onSave, onCancel }) {
  const [name, setName] = useState(initial?.name || '')
  const [phone, setPhone] = useState(initial?.phone || '')
  const [vehicle, setVehicle] = useState(initial?.vehicle || '')
  const [homeSuburb, setHomeSuburb] = useState(initial?.homeSuburb || '')
  const [notes, setNotes] = useState(initial?.notes || '')
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [saving, setSaving] = useState(false)

  // Quick-pick chips for Home Suburb: the suburbs the other drivers live
  // in, most common first, then the usual airport-run bases.
  const chipSuburbs = (() => {
    const counts = new Map()
    for (const d of drivers) {
      const s = (d.homeSuburb || '').trim()
      if (s) counts.set(s, (counts.get(s) || 0) + 1)
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s)
    for (const s of ['Parramatta', 'Auburn', 'Blacktown']) if (!ranked.includes(s)) ranked.push(s)
    return ranked.slice(0, 6)
  })()

  async function submit(e) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    // onSave returns false when the save failed (e.g. duplicate User ID
    // or a network error) — in that case keep the form and what Faraz
    // typed on screen so he can fix it; only reset after a real save.
    const ok = await onSave({
      name: name.trim(),
      phone: phone.trim(),
      vehicle: vehicle.trim(),
      homeSuburb: homeSuburb.trim(),
      notes: notes.trim(),
      // Add mode only: the User ID and login PIN, both typed by Faraz —
      // nothing is auto-generated. When editing, the login strip in the
      // driver's panel is used instead.
      ...(initial
        ? {}
        : {
            ...(username.trim() ? { username: username.trim() } : {}),
            ...(pin.trim() ? { pin: pin.trim() } : {}),
          }),
    })
    setSaving(false)
    if (ok === false) return
    if (!initial) {
      setName('')
      setPhone('')
      setVehicle('')
      setHomeSuburb('')
      setNotes('')
      setUsername('')
      setPin('')
    }
  }

  return (
    <form className="driver-form glass-frame" onSubmit={submit}>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <label>
          Full Name *
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Driver name" required />
        </label>
        <label>
          Phone
          <span className="phone-field-row">
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="04XX XXX XXX" />
            {/* Gold handset beside the number — as soon as a number is
                typed/saved it appears here, and tapping it calls the
                driver straight from the profile. */}
            {phone.trim() && (
              <a className="profile-call" href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${name.trim() || 'driver'}`} title="Call this driver">
                <BarIcon name="phone" />
              </a>
            )}
          </span>
        </label>
        <label>
          Vehicle
          <input type="text" value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="Toyota Camry · White" />
        </label>
        <label>
          Home Suburb
          <SuburbInput value={homeSuburb} onChange={setHomeSuburb} placeholder="e.g. Parramatta" inputId={initial ? 'edit-home-suburb' : 'home-suburb'} />
        </label>
        {chipSuburbs.length > 0 && (
          <div className="chip-row" role="group" aria-label="Pick a home suburb">
            {chipSuburbs.map((s) => (
              <button
                key={s}
                type="button"
                className={homeSuburb.trim().toLowerCase() === s.toLowerCase() ? 'chip active' : 'chip'}
                aria-pressed={homeSuburb.trim().toLowerCase() === s.toLowerCase()}
                onClick={() => setHomeSuburb(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <label>
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Airport runs preferred…" rows={2} />
        </label>
        {!initial && (
          <>
            <label>
              User ID
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Type a User ID (optional)"
                autoComplete="off"
              />
            </label>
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
            <p className="muted small">
              Driver login — you set it yourself. Nothing is auto-generated — you type both. The driver signs in with
              exactly these; change them any time in the driver&apos;s panel below.
            </p>
          </>
        )}
      </div>
      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-gold btn-big" disabled={saving} style={{ width: '100%' }}>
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
    <form className="glass-frame" onSubmit={submit}>
      <div className="form-grid">
        <label className="span-2">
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
        {/* Date + Time: SEPARATE full-width rows (Faraz, 7 Dec 2026,
            live fix — iPhone 12 Pro Max) — Date on its own row above,
            Time on its own row below. The visible control is an
            icon-picker row (gold calendar/clock icon + left-aligned
            value); the native input stays transparent underneath so
            tapping the row opens the native iOS picker. Never side
            by side. */}
        <div className="span-2 datetime-row">
          <label>
            Date *
            <IconPickerField kind="date" value={date} onChange={setDate} placeholder="Pick a date" required ariaLabel="Date" />
          </label>
          <label>
            Time
            <IconPickerField kind="time" value={time} onChange={setTime} placeholder="Pick a time" ariaLabel="Time" />
          </label>
        </div>
        <label className="span-2">
          Pickup
          <SuburbInput value={pickup} onChange={setPickup} placeholder="Start typing an address" fillWith="display" inputId="edit-pickup" />
        </label>
        <label className="span-2">
          Drop-off
          <SuburbInput value={dropoff} onChange={setDropoff} placeholder="Start typing an address" fillWith="display" inputId="edit-dropoff" />
        </label>
        <label className="span-2">
          Suburb *
          <SuburbInput value={suburb} onChange={setSuburb} required />
        </label>
        <label className="span-2">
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
