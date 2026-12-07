import { useState } from 'react'
import SuburbInput from './SuburbInput.jsx'
import { todayISO } from '../lib.js'

// Shared job form. One row = one job.
// - Admin posts: each row is sent as-is (default status "posted"). The post
//   form has NO driver field (showDriver=false) — the job is unassigned and
//   appears on the open board in the Drivers Portal.
// - Estimate manual add: rows are sent with status "accepted", source "manual"
//   so they appear in the totals immediately (API.md). The driver field stays
//   (showDriver=true) — a manual entry belongs to a driver from the start.
// "Add more" appends a blank row; each row can be removed (when > 1 row).
// `onSubmit(rows)` receives the cleaned rows [{driverId, date, pickup, dropoff,
// suburb, details, pay, ...extra}]. `extra` is merged into every row.
export default function JobForm({
  drivers,
  onSubmit,
  submitLabel = 'Add job',
  extra = {},
  allowAddMore = false,
  initialRows,
  submitting = false,
  showDriver = true,
}) {
  const blankRow = () => ({
    driverId: '',
    date: todayISO(),
    time: '',
    pickup: '',
    dropoff: '',
    suburb: '',
    details: '',
    pay: '',
  })
  const [rows, setRows] = useState(initialRows && initialRows.length ? initialRows : [blankRow()])
  const [error, setError] = useState('')

  function setRow(i, patch) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
  }

  function addRow() {
    setRows((rs) => [...rs, blankRow()])
  }

  function removeRow(i) {
    setRows((rs) => (rs.length > 1 ? rs.filter((_, idx) => idx !== i) : rs))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    // Validate + clean every row before sending anything.
    const cleaned = []
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const label = rows.length > 1 ? `Row ${i + 1}: ` : ''
      if (showDriver && !r.driverId) return setError(`${label}Pick a driver.`)
      if (!r.date) return setError(`${label}Pick a date.`)
      if (!r.suburb.trim()) return setError(`${label}Suburb is required.`)
      const pay = Number(r.pay)
      if (r.pay === '' || Number.isNaN(pay) || pay < 0) {
        return setError(`${label}Pay must be $0 or more.`)
      }
      cleaned.push({
        driverId: showDriver ? r.driverId : null, // open board: no driver at post time
        date: r.date,
        time: r.time || null, // pickup time, HH:MM — optional
        pickup: r.pickup.trim(),
        dropoff: r.dropoff.trim(),
        suburb: r.suburb.trim(),
        details: r.details.trim(),
        pay,
        ...extra,
      })
    }
    await onSubmit(cleaned, {
      reset: () => setRows([blankRow()]),
    })
  }

  return (
    <form className="job-form" onSubmit={handleSubmit}>
      {rows.map((row, i) => (
        <fieldset className="job-row" key={i}>
          {rows.length > 1 && (
            <div className="job-row-head">
              <span>Job {i + 1}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => removeRow(i)}>
                Remove
              </button>
            </div>
          )}
          <div className="form-grid">
            {showDriver && (
              <label>
                Driver *
                <select value={row.driverId} onChange={(e) => setRow(i, { driverId: e.target.value })} required>
                  <option value="">— Pick a driver —</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Date *
              <input type="date" value={row.date} onChange={(e) => setRow(i, { date: e.target.value })} required />
            </label>
            <label>
              Time
              <input type="time" value={row.time} onChange={(e) => setRow(i, { time: e.target.value })} />
            </label>
            <label>
              Pickup
              <SuburbInput
                value={row.pickup}
                onChange={(v) => setRow(i, { pickup: v })}
                placeholder="Start typing an address"
                fillWith="display"
                inputId={`pickup-${i}`}
              />
            </label>
            <label>
              Drop-off
              <SuburbInput
                value={row.dropoff}
                onChange={(v) => setRow(i, { dropoff: v })}
                placeholder="Start typing an address"
                fillWith="display"
                inputId={`dropoff-${i}`}
              />
            </label>
            <label className="span-2">
              Suburb *
              <SuburbInput
                value={row.suburb}
                onChange={(v) => setRow(i, { suburb: v })}
                required
                inputId={`suburb-${i}`}
              />
            </label>
            <label>
              Pay ($) *
              <input
                type="number"
                min="0"
                step="1"
                inputMode="decimal"
                value={row.pay}
                onChange={(e) => setRow(i, { pay: e.target.value })}
                placeholder="65"
                required
              />
            </label>
            <label className="span-2">
              Additional note
              <input
                type="text"
                value={row.details}
                onChange={(e) => setRow(i, { details: e.target.value })}
                placeholder="Anything to note (optional)"
              />
            </label>
          </div>
        </fieldset>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="form-actions">
        {allowAddMore && (
          <button type="button" className="btn btn-outline" onClick={addRow}>
            + Add more
          </button>
        )}
        <button type="submit" className="btn btn-gold" disabled={submitting}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
