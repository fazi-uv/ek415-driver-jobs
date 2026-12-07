import { useState } from 'react'
import SuburbInput from './SuburbInput.jsx'
import IconPickerField from './IconPickerField.jsx'
import { todayISO } from '../lib.js'

// Shared job form — one row = one job, layout as in screenshot 05
// (Post a Job): DRIVER chips, PICKUP / DROP-OFF with address
// suggestions, SUBURB, then DATE / TIME / PAY / NOTE.
// - Admin posts (showDriver=false): the DRIVER chips are OPTIONAL —
//   no chip = the job goes to the open board, any driver can accept it.
//   Tapping a chip assigns the job straight to that driver (status
//   "accepted", driverId set); tapping the same chip again clears it.
//   "+ More" shows every driver, not just the first three.
// - Estimate manual add (showDriver=true): the driver select stays —
//   a manual entry belongs to a driver from the start, so a driver is
//   required there.
// `onSubmit(rows)` receives the cleaned rows [{driverId, date, pickup,
// dropoff, suburb, details, pay, ...extra}]. `extra` is merged into
// every row. "Add more" appends a blank row; each row can be removed
// (when > 1 row).
function shortName(name) {
  const parts = (name || '').trim().split(/\s+/)
  if (parts.length < 2) return parts[0] || '—'
  return `${parts[0]} ${parts[1][0]}.`
}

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
  const [showAllDrivers, setShowAllDrivers] = useState(false)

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
        // Open board: no driver at post time. A chip-picked driver means
        // the job is assigned to them at once (status "accepted").
        driverId: r.driverId || null,
        date: r.date,
        time: r.time || null, // pickup time, HH:MM — optional
        pickup: r.pickup.trim(),
        dropoff: r.dropoff.trim(),
        suburb: r.suburb.trim(),
        details: r.details.trim(),
        pay,
        ...(r.driverId ? { status: 'accepted' } : {}),
        ...extra,
      })
    }
    await onSubmit(cleaned, {
      reset: () => setRows([blankRow()]),
    })
  }

  const chipDrivers = showAllDrivers ? drivers : drivers.slice(0, 3)

  return (
    <form className="job-form glass-frame" onSubmit={handleSubmit}>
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
            {showDriver ? (
              <label className="span-2">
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
            ) : (
              <div className="span-2">
                <span className="field-label">Driver</span>
                {drivers.length === 0 ? (
                  <p className="muted small">No drivers yet — add one in the Drivers tab first, or post without a driver and any driver can accept it.</p>
                ) : (
                  <div className="chip-row" role="group" aria-label="Assign to a driver (optional)">
                    {chipDrivers.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={row.driverId === d.id ? 'chip active' : 'chip'}
                        aria-pressed={row.driverId === d.id}
                        onClick={() => setRow(i, { driverId: row.driverId === d.id ? '' : d.id })}
                      >
                        {shortName(d.name)}
                      </button>
                    ))}
                    {drivers.length > 3 && (
                      <button
                        type="button"
                        className="chip"
                        onClick={() => setShowAllDrivers((s) => !s)}
                        aria-expanded={showAllDrivers}
                      >
                        {showAllDrivers ? '− Less' : '+ More'}
                      </button>
                    )}
                  </div>
                )}
                <p className="muted small" style={{ margin: '0.4rem 0 0' }}>
                  {row.driverId
                    ? 'This job goes straight to the driver you picked.'
                    : 'No driver picked — the job goes on the open board and any driver can accept it.'}
                </p>
              </div>
            )}
            <label className="span-2">
              Pickup — Start typing an address
              <SuburbInput
                value={row.pickup}
                onChange={(v) => setRow(i, { pickup: v })}
                placeholder="Start typing an address"
                fillWith="display"
                inputId={`pickup-${i}`}
              />
            </label>
            <label className="span-2">
              Drop-off — Start typing an address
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
            {/* Date + Time: SEPARATE full-width rows (Faraz, 7 Dec 2026,
                live fix — iPhone 12 Pro Max) — Date on its own row
                above, Time on its own row below. The visible control
                is an icon-picker row (gold calendar/clock icon +
                left-aligned value); the native input stays transparent
                underneath so tapping the row opens the native iOS
                picker. Never side by side. */}
            <label className="span-2">
              Date *
              <IconPickerField kind="date" value={row.date} onChange={(v) => setRow(i, { date: v })} placeholder="Pick a date" required ariaLabel="Date" />
            </label>
            <label className="span-2">
              Time
              <IconPickerField kind="time" value={row.time} onChange={(v) => setRow(i, { time: v })} placeholder="Pick a time" ariaLabel="Time" />
            </label>
            <label className="span-2">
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
        <button type="submit" className="btn btn-gold btn-big" disabled={submitting} style={{ width: '100%' }}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
