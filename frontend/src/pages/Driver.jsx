import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { fmtMoney, fmtDay, fmtWeekRange, groupByDay, sumPay } from '../lib.js'
import { WeekPicker } from './Admin.jsx'

// /driver — Drivers Job Portal (drivers only).
// A driver picks their own name (no PIN in v1). They see ONLY their jobs:
// posted jobs waiting for them (Accept button) and their accepted jobs.
// Drivers cannot edit pay or any job field — Accept only.
export default function DriverPage() {
  const [drivers, setDrivers] = useState([])
  const [driverId, setDriverId] = useState('')
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState('')
  const [posted, setPosted] = useState([])
  const [accepted, setAccepted] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [acceptingId, setAcceptingId] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.listDrivers(), api.listWeeks()])
      .then(([ds, ws]) => {
        if (cancelled) return
        setDrivers(ds)
        setWeeks(ws)
        if (ws.length) setWeek(ws[ws.length - 1].weekStart)
      })
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!driverId || !week) {
      setPosted([])
      setAccepted([])
      return
    }
    let cancelled = false
    setLoading(true)
    Promise.all([
      api.listJobs({ week, status: 'posted', driverId }),
      api.listJobs({ week, status: 'accepted', driverId }),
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

  async function accept(job) {
    setError('')
    setNotice('')
    setAcceptingId(job.id)
    try {
      const updated = await api.acceptJob(job.id)
      setPosted((js) => js.filter((j) => j.id !== job.id))
      setAccepted((js) => [...js, updated].sort((a, b) => (a.date < b.date ? -1 : 1)))
      setNotice(`Accepted — ${job.suburb} ${fmtMoney(job.pay)} is now in your jobs.`)
    } catch (err) {
      setError(err.status === 409 ? 'That job was already accepted.' : err.message)
    } finally {
      setAcceptingId(null)
    }
  }

  const driver = drivers.find((d) => d.id === driverId)
  const selectedWeek = weeks.find((w) => w.weekStart === week)
  const owed = sumPay(accepted.filter((j) => j.paymentStatus === 'owed'))
  const acceptedGroups = groupByDay(accepted)

  return (
    <section className="page">
      <h2>Drivers Job Portal</h2>
      <p className="muted">Pick your name to see your jobs. Accept the jobs you will do — you cannot change pay or any job details.</p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="card">
        <label className="driver-pick">
          I am
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">— Pick your name —</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {driver && (
        <>
          <WeekPicker weeks={weeks} week={week} onChange={setWeek} />
          {selectedWeek && (
            <p className="muted">
              {selectedWeek.label} · {fmtWeekRange(selectedWeek.weekStart, selectedWeek.weekEnd)}
            </p>
          )}

          <div className="stat-row">
            <div className="stat">
              <span>Waiting for you</span>
              <strong>{posted.length} jobs</strong>
            </div>
            <div className="stat">
              <span>Accepted this week</span>
              <strong>{accepted.length} jobs · {fmtMoney(sumPay(accepted))}</strong>
            </div>
            <div className="stat">
              <span>Total owed to you (this week)</span>
              <strong className="gold">{fmtMoney(owed)}</strong>
            </div>
          </div>

          {loading && <p className="muted">Loading your jobs…</p>}

          <div className="card">
            <h3>Jobs waiting for you ({posted.length})</h3>
            {posted.length === 0 ? (
              <p className="muted">No jobs waiting — check back soon, or pick another week above.</p>
            ) : (
              <ul className="job-cards">
                {posted.map((job) => (
                  <li key={job.id} className="job-card">
                    <div className="job-card-main">
                      <strong className="suburb">{job.suburb}</strong>
                      <span className="muted">{fmtDay(job.date)}</span>
                      <span>
                        {job.pickup ? `${job.pickup} → ` : ''}
                        {job.dropoff || '—'}
                      </span>
                      {job.details && <span className="muted small">{job.details}</span>}
                    </div>
                    <div className="job-card-side">
                      <span className="money big">{fmtMoney(job.pay)}</span>
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={acceptingId === job.id}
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
                  <table className="jobs-table">
                    <thead>
                      <tr>
                        <th>Route / suburb</th>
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
                          <td className="money">{fmtMoney(job.pay)}</td>
                          <td>
                            <span className={`badge ${job.paymentStatus}`}>{job.paymentStatus}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </section>
  )
}
