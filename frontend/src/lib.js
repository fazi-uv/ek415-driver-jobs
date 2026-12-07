// Shared helpers: money, dates, week ranges. No API knowledge lives here.

/** $65 / $3,305 — no cents for whole dollars. $0 is real, never hidden. */
export function fmtMoney(n) {
  const num = Number(n) || 0
  return '$' + num.toLocaleString('en-AU', { maximumFractionDigits: 2 })
}

/** YYYY-MM-DD -> "Mon 30 Nov 2026" (weekday + day + short month). */
export function fmtDate(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

/** Short day label for a date inside a day group, e.g. "Mon 30 Nov". */
export function fmtDay(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** ISO timestamp -> "Mon 30 Nov, 2:15 pm" (message timestamps). */
export function fmtDateTime(iso) {
  if (!iso) return ''
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) +
    ', ' + dt.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
}

/** "30 Nov – 6 Dec 2026" for a Mon–Sun week. */
export function fmtWeekRange(weekStart, weekEnd) {
  if (!weekStart || !weekEnd) return ''
  const [sy, sm, sd] = weekStart.split('-').map(Number)
  const [ey, em, ed] = weekEnd.split('-').map(Number)
  const s = new Date(sy, sm - 1, sd)
  const e = new Date(ey, em - 1, ed)
  const start = s.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
  const end = e.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${start} – ${end}`
}

/** Local today as YYYY-MM-DD. */
export function todayISO() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Monday of the week containing `iso` (YYYY-MM-DD). */
export function mondayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  const dow = (dt.getDay() + 6) % 7 // Mon=0 ... Sun=6
  dt.setDate(dt.getDate() - dow)
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** "HH:MM" (24h) -> "06:30 AM" (12h) for display. */
export function fmtTime12(hhmm) {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`
}

/** Sunday (YYYY-MM-DD) of the week starting `weekStart` (a Monday). */
export function weekEndOf(weekStart) {
  if (!weekStart) return ''
  const [y, m, d] = weekStart.split('-').map(Number)
  const dt = new Date(y, m - 1, d + 6)
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Scroll the app's scrollable <main> to the top (the page itself never
    scrolls — see the stable-shell rules in index.css). Falls back to the
    window for any page without a <main>. */
export function scrollMainToTop() {
  const main = document.querySelector('main')
  if (main) main.scrollTo(0, 0)
  else window.scrollTo(0, 0)
}
export function groupByDay(jobs) {
  const groups = []
  const byDate = new Map()
  for (const job of jobs) {
    if (!byDate.has(job.date)) {
      const g = { date: job.date, jobs: [], total: 0 }
      byDate.set(job.date, g)
      groups.push(g)
    }
    const g = byDate.get(job.date)
    g.jobs.push(job)
    g.total += Number(job.pay) || 0
  }
  return groups
}

/** Sum of pay over a job list. */
export function sumPay(jobs) {
  return jobs.reduce((s, j) => s + (Number(j.pay) || 0), 0)
}

/** JSON-equality check for silent background polls: a poll only updates
    React state when the fetched data actually changed. Returning the
    previous state object from a setter tells React nothing changed, so
    there is no re-render — no flicker, no scroll jump, no list reset
    while someone is looking at it. Payloads here are small (a week of
    jobs, a thread of messages), so stringify is cheap. */
export function sameJSON(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}
