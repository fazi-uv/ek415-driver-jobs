import { fmtDate, fmtTime12 } from '../lib.js'

// Icon picker for Date / Time (Faraz, 7 Dec 2026 — iPhone 12 Pro Max).
//
// Why: the native date/time input's own rendering on iOS Safari still
// looks unset on Faraz's phone even with the WebKit alignment CSS live
// (value centred / box height off). So the VISIBLE control is a neat
// icon row — gold calendar/clock icon + the chosen value as
// left-aligned text — and Faraz sets it himself by tapping the row.
//
// How it still opens the real picker: the native <input type="date">
// / <input type="time"> stays in the DOM, fully transparent, covering
// the whole row. Tapping anywhere on the row taps the native input, so
// iOS opens its native date/time picker wheel; the chosen value flows
// back through the same onChange. Submitted data is unchanged
// (date YYYY-MM-DD, time HH:MM), so jobs, weeks, totals and the
// backend keep working exactly as before. Date still defaults to
// today; Time still starts empty by design — no default invented.
export default function IconPickerField({ kind, value, onChange, placeholder, required = false, ariaLabel }) {
  const isDate = kind === 'date'
  const display = value ? (isDate ? fmtDate(value) : fmtTime12(value)) : ''
  return (
    <span className="icon-picker">
      <span className="icon-picker-ic" aria-hidden="true">
        {isDate ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15.5 13.5" />
          </svg>
        )}
      </span>
      <span className={`icon-picker-val${display ? '' : ' empty'}`}>{display || placeholder}</span>
      <input
        type={kind}
        className="icon-picker-native"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        aria-label={ariaLabel || (isDate ? 'Date' : 'Time')}
      />
    </span>
  )
}
