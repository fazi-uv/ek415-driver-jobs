import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'

// Address field with auto-suggestion from GET /api/suburbs?q= only.
// Free-text entry is always allowed — a value need not come from the list.
// Never Google Maps (Faraz's key is browser-restricted).
// `fillWith`: 'suburb' (default — tapping a suggestion fills the suburb
// short name, for the Suburb field) or 'display' (fills the full address
// line, for Pickup / Drop-off fields). Tapping a suggestion always fills
// the field.
export default function SuburbInput({ value, onChange, placeholder = 'Suburb (e.g. Paddington)', required = false, inputId, fillWith = 'suburb' }) {
  const [suggestions, setSuggestions] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const timer = useRef(null)
  const boxRef = useRef(null)

  useEffect(() => {
    return () => clearTimeout(timer.current)
  }, [])

  // Close the dropdown when tapping elsewhere.
  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  function handleChange(e) {
    const v = e.target.value
    onChange(v)
    setActive(-1)
    clearTimeout(timer.current)
    const q = v.trim()
    if (q.length < 2) {
      setSuggestions([])
      setOpen(false)
      return
    }
    timer.current = setTimeout(async () => {
      try {
        const list = await api.suburbs(q)
        setSuggestions(list)
        setOpen(list.length > 0)
      } catch {
        setSuggestions([])
        setOpen(false)
      }
    }, 250)
  }

  function pick(s) {
    onChange(fillWith === 'display' ? s.display : s.suburb)
    setSuggestions([])
    setOpen(false)
  }

  function onKeyDown(e) {
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(suggestions[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="suburb-box" ref={boxRef}>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={handleChange}
        onKeyDown={onKeyDown}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
      />
      {open && suggestions.length > 0 && (
        <ul className="suburb-list" role="listbox">
          {suggestions.map((s, i) => (
            <li
              key={`${s.suburb}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(s)
              }}
            >
              {s.display}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
