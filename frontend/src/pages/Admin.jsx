import { useCallback, useEffect, useState } from 'react'
import { api, hasPin, setPin } from '../api.js'
import { fmtMoney, fmtDay, fmtWeekRange, groupByDay, sumPay } from '../lib.js'
import JobForm from '../components/JobForm.jsx'
import PinBar from '../components/PinBar.jsx'
import SuburbInput from '../components/SuburbInput.jsx'
import { EstimateView } from './Estimate.jsx'

// /admin — Faraz only. PIN gate, then four tabs, one section at a time:
// Post Job · Drivers · Jobs · Estimate (the full Estimate view embedded).
// Nothing is all jumbled on one long page — each tab shows only its section.
// Posted jobs go to the open board in the Drivers Job Portal — any driver
// can accept one. Accepted jobs are saved in D1 and show here under the
// accepting driver's name, with pay and time.
// DRIVER LOGINS: every driver has a personal login PIN, set by Faraz in the
// Drivers tab — a PIN box sits in front of every driver row, showing the
// current PIN and a Set button. Faraz gives each driver their name + PIN
// personally; the driver logs in with it in the Drivers tab. PINs are only
// ever fetched/shown in this admin panel (admin PIN required).
const TABS = [
  { id: 'post', label: 'Post Job' },
  { id: 'drivers', label: 'Drivers' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'estimate', label: 'Estimate' },
]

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

  useEffect(() => {
    if (!unlocked || !week) return
    let cancelled = false
    api
      .listJobs({ week })
      .then((js) => !cancelled && setJobs(js))
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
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
      const js = await api.listJobs({ week: week || ws[ws.length - 1]?.weekStart })
      setJobs(js)
    } catch (err) {
      if (!handleAuthError(err)) setError(err.message)
    } finally {
      setPosting(false)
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
        <PinBar onUnlock={() => setUnlocked(true)} />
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

      {/* Mobile bottom bar: same four sections, fixed at the bottom so Faraz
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
