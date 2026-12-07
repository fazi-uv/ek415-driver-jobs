import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, hasPin, setPin } from '../api.js'
import { fmtMoney, fmtDay, fmtTime12, fmtWeekRange, groupByDay, mondayOf, sameJSON, sumPay, todayISO, weekEndOf } from '../lib.js'
import JobForm from '../components/JobForm.jsx'
import InvoicePrint from '../components/Invoice.jsx'
import { WeekPicker } from './Admin.jsx'

// Estimate view — Faraz's pay view (black & gold).
// Reads accepted jobs only. Week selector, per-driver tables grouped by day
// with daily totals, header totals (today / week / month / all), search box,
// click a driver to see only that driver, mark Owed/Paid, settle a driver's
// whole balance, and manual add (posted as accepted + source "manual" so the
// entries appear in the totals immediately).
// Exported as EstimateView so the Admin panel can embed the same view.
// There is NO standalone /estimate route any more — Estimate lives only
// as a tab inside the Admin panel (two portals only: Admin + Driver).
export function EstimateView({ adminMode = false, onAuthError } = {}) {
  const [drivers, setDrivers] = useState([])
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [est, setEst] = useState(null) // /api/estimate for the selected week
  const [allAccepted, setAllAccepted] = useState([]) // for header totals
  const [search, setSearch] = useState('')
  const [focusedDriver, setFocusedDriver] = useState(null) // driverId or null
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  const [pinUnlocked, setPinUnlocked] = useState(hasPin())
  const [invoicePeriod, setInvoicePeriod] = useState('week') // invoice: 'today' | 'week' | 'month'
  const [invoice, setInvoice] = useState(null)

  const refresh = useCallback(async (weekStart) => {
    setLoading(true)
    setError('')
    try {
      const [ws, ds, e, all] = await Promise.all([
        api.listWeeks(),
        api.listDrivers(),
        api.estimate(weekStart || undefined),
        api.listJobs({ status: 'accepted' }),
      ])
      setWeeks(ws)
      setDrivers(ds)
      setEst(e)
      setAllAccepted(all)
      if (!weekStart && e?.weekStart) setWeek(e.weekStart)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  // Silent background refresh every 15s while the Estimate tab is open:
  // weeks, totals and the all-time figures stay current without any
  // loading flash. State only updates when the data actually changed, and
  // a failed poll is silent — it just tries again next cycle.
  useEffect(() => {
    if (!week) return
    let cancelled = false
    async function poll() {
      try {
        const [ws, e, all] = await Promise.all([
          api.listWeeks(),
          api.estimate(week),
          api.listJobs({ status: 'accepted' }),
        ])
        if (cancelled) return
        setWeeks((prev) => (sameJSON(prev, ws) ? prev : ws))
        setEst((prev) => (sameJSON(prev, e) ? prev : e))
        setAllAccepted((prev) => (sameJSON(prev, all) ? prev : all))
      } catch {
        // Silent: a failed background poll just tries again next cycle.
      }
    }
    const timer = setInterval(poll, 15000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [week])

  // Week change: only the estimate view needs reloading.
  useEffect(() => {
    if (!week) return
    let cancelled = false
    api
      .estimate(week)
      .then((e) => !cancelled && setEst((prev) => (sameJSON(prev, e) ? prev : e)))
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [week])

  // If a write comes back 401 the PIN was wrong or missing.
  function handleAuthError(err) {
    if (err.status === 401) {
      setPin('')
      setPinUnlocked(false)
      setError('Admin PIN needed (or wrong PIN) — unlock at the top and try again.')
      if (onAuthError) onAuthError()
      return true
    }
    return false
  }

  async function manualAdd(rows, { reset }) {
    setError('')
    setNotice('')
    setAdding(true)
    try {
      for (const row of rows) await api.createJob(row)
      setNotice(rows.length > 1 ? `${rows.length} jobs added to the estimate.` : 'Job added to the estimate.')
      reset()
      // Show the added job's week at once, like the Post Job tab does.
      const addedWeek = rows.length ? mondayOf(rows[0].date) : null
      const targetWeek = addedWeek || week
      if (addedWeek && addedWeek !== week) setWeek(addedWeek)
      await refresh(targetWeek)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    } finally {
      setAdding(false)
    }
  }

  async function togglePayment(job) {
    const next = job.paymentStatus === 'owed' ? 'paid' : 'owed'
    try {
      const updated = await api.setPayment(job.id, next)
      setEst((e) =>
        e
          ? {
              ...e,
              drivers: e.drivers.map((d) => ({
                ...d,
                jobs: d.jobs.map((j) => (j.id === updated.id ? updated : j)),
                owed: d.jobs.reduce((s, j) => s + (j.id === updated.id ? (updated.paymentStatus === 'owed' ? Number(updated.pay) || 0 : 0) : j.paymentStatus === 'owed' ? Number(j.pay) || 0 : 0), 0),
                paid: d.jobs.reduce((s, j) => s + (j.id === updated.id ? (updated.paymentStatus === 'paid' ? Number(updated.pay) || 0 : 0) : j.paymentStatus === 'paid' ? Number(j.pay) || 0 : 0), 0),
              })),
            }
          : e,
      )
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  async function settle(driverRow) {
    if (driverRow.owed <= 0) return
    if (
      !window.confirm(
        `Settle ${driverRow.name}'s whole balance?\n${fmtMoney(driverRow.owed)} across ${driverRow.jobs.filter((j) => j.paymentStatus === 'owed').length} owed job(s) will be marked paid.`,
      )
    )
      return
    try {
      const res = await api.settleDriver(driverRow.driverId)
      setNotice(`Settled ${driverRow.name}: ${res.settledCount} job(s), ${fmtMoney(res.settledTotal)} marked paid.`)
      await refresh(week)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    }
  }

  // Header totals from all accepted jobs.
  const headerTotals = useMemo(() => {
    const today = todayISO()
    const monthPrefix = today.slice(0, 7)
    return {
      today: sumPay(allAccepted.filter((j) => j.date === today)),
      month: sumPay(allAccepted.filter((j) => j.date.startsWith(monthPrefix))),
      all: sumPay(allAccepted),
    }
  }, [allAccepted])

  const q = search.trim().toLowerCase()
  const visibleDrivers = useMemo(() => {
    if (!est) return []
    let list = est.drivers
    if (focusedDriver) list = list.filter((d) => d.driverId === focusedDriver)
    if (q) list = list.filter((d) => d.name.toLowerCase().includes(q))
    return list
  }, [est, focusedDriver, q])

  const focusedName = focusedDriver ? est?.drivers.find((d) => d.driverId === focusedDriver)?.name : null

  // Print invoice for one driver and one period only — Day (today's
  // jobs), Week (this selected week's jobs) or Month (this calendar
  // month's jobs). Real data for that driver/period only; nothing
  // sample, nothing hardcoded.
  const today = todayISO()
  const monthPrefix = today.slice(0, 7)
  const monthLabel = new Date(`${monthPrefix}-01T00:00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })
  function buildInvoice(d, kind) {
    const list =
      kind === 'today'
        ? allAccepted.filter((j) => j.driverId === d.driverId && j.date === today)
        : kind === 'month'
          ? allAccepted.filter((j) => j.driverId === d.driverId && j.date.startsWith(monthPrefix))
          : d.jobs
    const meta =
      kind === 'today'
        ? { label: 'One day', range: fmtDay(today) }
        : kind === 'month'
          ? { label: monthLabel, range: monthLabel }
          : { label: est?.label || 'One week', range: est ? fmtWeekRange(est.weekStart, est.weekEnd) : '' }
    const totalAmount = sumPay(list)
    const paidTotal = sumPay(list.filter((j) => j.paymentStatus === 'paid'))
    return {
      driverName: d.name,
      userId: drivers.find((x) => x.id === d.driverId)?.username || '',
      periodLabel: meta.label,
      periodRange: meta.range,
      jobs: [...list].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1
        return (a.time || '').localeCompare(b.time || '')
      }),
      totalJobs: list.length,
      totalAmount,
      paidTotal,
      owedTotal: totalAmount - paidTotal,
    }
  }

  return (
    <>
      <h3>Estimate — pay summary</h3>
      <p className="muted">Pay owed per driver, from accepted jobs only.</p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="stat-row">
        <div className="stat">
          <span>Today</span>
          <strong>{fmtMoney(headerTotals.today)}</strong>
        </div>
        <div className="stat">
          <span>This week</span>
          <strong>{fmtMoney(est?.grandTotal ?? 0)}</strong>
        </div>
        <div className="stat">
          <span>This month</span>
          <strong>{fmtMoney(headerTotals.month)}</strong>
        </div>
        <div className="stat">
          <span>All time</span>
          <strong className="gold">{fmtMoney(headerTotals.all)}</strong>
        </div>
      </div>

      <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
      {est && (
        <p className="muted">
          {est.label} · {fmtWeekRange(est.weekStart, est.weekEnd)} · {est.jobCount} jobs ·{' '}
          <strong className="gold">{fmtMoney(est.grandTotal)}</strong>
        </p>
      )}

      <div className="search-row">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search drivers…"
          aria-label="Search drivers"
        />
        {focusedDriver && (
          <button type="button" className="btn btn-outline" onClick={() => setFocusedDriver(null)}>
            ← All drivers
          </button>
        )}
      </div>

      {loading && <p className="muted">Loading…</p>}

      {!loading && est && visibleDrivers.length === 0 && (
        <p className="muted">
          {focusedDriver ? `No jobs for ${focusedName} in this week.` : q ? `No drivers match “${search.trim()}”.` : 'No accepted jobs in this week yet.'}
        </p>
      )}

      {visibleDrivers.map((d) => (
        <div className="card driver-card" key={d.driverId}>
          <div className="driver-head">
            <button type="button" className="driver-name" onClick={() => setFocusedDriver(focusedDriver === d.driverId ? null : d.driverId)}>
              {d.name}
            </button>
            <span className="muted">{d.suburb || '—'}</span>
            <span className="driver-totals">
              Total <strong className="gold">{fmtMoney(d.total)}</strong>
              {' · '}Owed <strong>{fmtMoney(d.owed)}</strong>
              {' · '}Paid <span className="muted">{fmtMoney(d.paid)}</span>
            </span>
            <button
              type="button"
              className="btn btn-gold btn-small"
              disabled={d.owed <= 0}
              title={pinUnlocked ? 'Mark all owed jobs paid' : 'Unlock the admin PIN above first'}
              onClick={() => settle(d)}
            >
              Settle {fmtMoney(d.owed)}
            </button>
          </div>
          <div className="invoice-row">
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
            <button type="button" className="btn btn-gold btn-small" onClick={() => setInvoice(buildInvoice(d, invoicePeriod))}>
              🖨 Print invoice
            </button>
          </div>
          {groupByDay(d.jobs).map((g) => (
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
                      <td className="time">{job.time ? fmtTime12(job.time) : '—'}</td>
                      <td className="money">{fmtMoney(job.pay)}</td>
                      <td>
                        <button
                          type="button"
                          className={`badge badge-btn ${job.paymentStatus}`}
                          title={pinUnlocked ? 'Tap to toggle Owed / Paid' : 'Unlock the admin PIN above first'}
                          onClick={() => togglePayment(job)}
                        >
                          {job.paymentStatus}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan="2">Day total</td>
                    <td className="money">{fmtMoney(g.total)}</td>
                    <td>
                      {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''}
                    </td>
                  </tr>
                </tfoot>
              </table></div>
            </div>
          ))}
        </div>
      ))}

      {est && visibleDrivers.length > 0 && (
        <div className="estimate-grand-total">
          <span>
            {est.label} · {fmtWeekRange(est.weekStart, est.weekEnd)}
          </span>
          <span>
            {est.jobCount} jobs · <strong>{fmtMoney(est.grandTotal)}</strong>
          </span>
          <span>
            Paid {fmtMoney(est.drivers.reduce((s, d) => s + (d.paid || 0), 0))} · Still owed{' '}
            {fmtMoney(est.drivers.reduce((s, d) => s + (d.owed || 0), 0))}
          </span>
        </div>
      )}

      <InvoicePrint invoice={invoice} onDone={() => setInvoice(null)} />

      <div className="card">
        <h3>Add a job manually</h3>
        <p className="muted small">
          Manual entries count as already-done work — they are added as accepted and appear in the totals right away.
          {pinUnlocked ? '' : ' Unlock the admin PIN above to save.'}
        </p>
        <JobForm
          drivers={drivers}
          onSubmit={manualAdd}
          submitLabel="Add to estimate"
          extra={{ status: 'accepted', source: 'manual' }}
          allowAddMore
          submitting={adding}
        />
      </div>
    </>
  )
}
