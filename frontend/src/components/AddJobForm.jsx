import { useState } from 'react'
import SuburbInput from './SuburbInput.jsx'
import IconPickerField from './IconPickerField.jsx'
import { todayISO } from '../lib.js'

// Add Job — Faraz's own manual job entry (7 Dec 2026), SEPARATE from
// Post a Job, which stays exactly as it is. The driver picker is a
// DROPDOWN menu inside the field (7 Dec 2026, live fix) — every driver
// from the live drivers data, name + home suburb where set; tapping the
// field opens the list, tapping a name picks that driver for this job.
// No button shapes / chips here. Then the job fields (pickup, drop-off,
// suburb, date + time, pay, note) and submit — the job is added straight
// to the chosen driver (status "accepted") and shows in Admin Jobs and
// Estimate like any other job. One job per submit; the driver is
// required here (unlike Post a Job, where no chip means open board).
// Same glass frame and same field sizes as Post a Job — one form
// standard across the project. Date and Time are on separate
// full-width rows (see .datetime-row), like Post a Job.
export default function AddJobForm({ drivers, onSubmit, submitLabel = 'Add job', submitting = false }) {
  const [driverId, setDriverId] = useState('')
  const [date, setDate] = useState(todayISO())
  const [time, setTime] = useState('')
  const [pickup, setPickup] = useState('')
  const [dropoff, setDropoff] = useState('')
  const [suburb, setSuburb] = useState('')
  const [details, setDetails] = useState('')
  const [pay, setPay] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!driverId) return setError('Pick a driver first — choose one from the dropdown.')
    if (!date) return setError('Pick a date.')
    if (!suburb.trim()) return setError('Suburb is required.')
    const payNum = Number(pay)
    if (pay === '' || Number.isNaN(payNum) || payNum < 0) return setError('Pay must be $0 or more.')
    await onSubmit(
      [
        {
          driverId,
          date,
          time: time || null, // pickup time, HH:MM — optional
          pickup: pickup.trim(),
          dropoff: dropoff.trim(),
          suburb: suburb.trim(),
          details: details.trim(),
          pay: payNum,
          // Assigned to the picked driver at once.
          status: 'accepted',
        },
      ],
      {
        reset: () => {
          setDriverId('')
          setDate(todayISO())
          setTime('')
          setPickup('')
          setDropoff('')
          setSuburb('')
          setDetails('')
          setPay('')
        },
      },
    )
  }

  const selected = drivers.find((d) => d.id === driverId)

  return (
    <form className="job-form glass-frame" onSubmit={handleSubmit}>
      <div className="form-grid">
        <label className="span-2">
          Driver — pick one *
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)} required>
            <option value="">— Pick a driver —</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.homeSuburb ? ` — ${d.homeSuburb}` : ''}
              </option>
            ))}
          </select>
          {drivers.length === 0 && (
            <span className="muted small">No drivers yet — add one in the Drivers section first, then come back to add their job.</span>
          )}
          {selected && (
            <span className="muted small" style={{ marginTop: '0.4rem' }}>
              This job goes straight to {selected.name}.
            </span>
          )}
        </label>
        <label className="span-2">
          Pickup — Start typing an address
          <SuburbInput
            value={pickup}
            onChange={setPickup}
            placeholder="Start typing an address"
            fillWith="display"
            inputId="addjob-pickup"
          />
        </label>
        <label className="span-2">
          Drop-off — Start typing an address
          <SuburbInput
            value={dropoff}
            onChange={setDropoff}
            placeholder="Start typing an address"
            fillWith="display"
            inputId="addjob-dropoff"
          />
        </label>
        <label className="span-2">
          Suburb *
          <SuburbInput value={suburb} onChange={setSuburb} required inputId="addjob-suburb" />
        </label>
        {/* Date + Time: SEPARATE full-width rows (Faraz, 7 Dec 2026,
            live fix — iPhone 12 Pro Max) — Date on its own row above,
            Time on its own row below. The visible control is an
            icon-picker row (gold calendar/clock icon + left-aligned
            value); the native input stays transparent underneath so
            tapping the row opens the native iOS picker. Never side
            by side. */}
        <label className="span-2">
          Date *
          <IconPickerField kind="date" value={date} onChange={setDate} placeholder="Pick a date" required ariaLabel="Date" />
        </label>
        <label className="span-2">
          Time
          <IconPickerField kind="time" value={time} onChange={setTime} placeholder="Pick a time" ariaLabel="Time" />
        </label>
        <label className="span-2">
          Pay ($) *
          <input
            type="number"
            min="0"
            step="1"
            inputMode="decimal"
            value={pay}
            onChange={(e) => setPay(e.target.value)}
            placeholder="65"
            required
          />
        </label>
        <label className="span-2">
          Additional note
          <input
            type="text"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Anything to note (optional)"
          />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="btn btn-gold btn-big" disabled={submitting} style={{ width: '100%' }}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
