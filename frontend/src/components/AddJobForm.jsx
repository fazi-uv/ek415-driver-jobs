import { useState } from 'react'
import SuburbInput from './SuburbInput.jsx'
import { todayISO } from '../lib.js'

// Add Job — Faraz's own manual job entry (7 Dec 2026), SEPARATE from
// Post a Job, which stays exactly as it is. The COMPLETE driver list
// sits at the top — every driver from the live drivers data, name +
// home suburb where set — as selectable chips; tapping one picks that
// driver for this job. Then the job fields (pickup, drop-off, suburb,
// date + time, pay, note) and submit — the job is added straight to
// the chosen driver (status "accepted") and shows in Admin Jobs and
// Estimate like any other job. One job per submit; the driver is
// required here (unlike Post a Job, where no chip means open board).
// Same glass frame, same field sizes and same Date/Time equal halves
// as Post a Job — one form standard across the project.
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
    if (!driverId) return setError('Pick a driver first — choose one from the list above.')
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
        <div className="span-2">
          <span className="field-label">Driver — pick one *</span>
          {drivers.length === 0 ? (
            <p className="muted small">No drivers yet — add one in the Drivers section first, then come back to add their job.</p>
          ) : (
            <>
              <p className="muted small" style={{ margin: '0 0 0.5rem' }}>
                These are the drivers — which driver&apos;s job do you want to add?
              </p>
              <div className="chip-row driver-pick" role="group" aria-label="Pick the driver for this job">
                {drivers.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={driverId === d.id ? 'chip driver-pick-chip active' : 'chip driver-pick-chip'}
                    aria-pressed={driverId === d.id}
                    onClick={() => setDriverId(driverId === d.id ? '' : d.id)}
                  >
                    <span className="driver-pick-name">{d.name}</span>
                    {d.homeSuburb && <span className="driver-pick-sub">{d.homeSuburb}</span>}
                  </button>
                ))}
              </div>
              {selected && (
                <p className="muted small" style={{ margin: '0.4rem 0 0' }}>
                  This job goes straight to {selected.name}.
                </p>
              )}
            </>
          )}
        </div>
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
        {/* Date + Time: one full-width row of two equal halves, each
            exactly the same height, padding and font as every other
            field — they stay side by side even at 375px. */}
        <div className="span-2 datetime-row">
          <label>
            Date *
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            Time
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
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
