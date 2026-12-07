import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'

// Address field with auto-suggestion from GET /api/suburbs?q= only.
// Free-text entry is always allowed — a value need not come from the list.
// Never Google Maps (Faraz's key is browser-restricted).
// `fillWith`: 'suburb' (default — tapping a suggestion fills the suburb
// short name, for the Suburb field) or 'display' (fills the full address
// line, for Pickup / Drop-off fields). Tapping a suggestion always fills
// the field.
//
// Why the fixes below: on a phone the dropdown must survive touch.
//  * Picking uses onPointerDown (fires on touch AND mouse BEFORE the
//    input blurs). The old onMouseDown-only pick could be lost on mobile,
//    where a tap fires touchstart/touchend first and the synthetic
//    mousedown can arrive after the list has already closed.
//  * Outside-close listens for touchstart too (mobile taps do not fire
//    mousedown first).
//  * Tapping back into a filled field re-fetches — the old code only
//    fetched inside onChange, so a field filled by a previous pick never
//    showed suggestions again without another keystroke.
//  * While fetching, a "Searching…" row is shown so the field visibly
//    answers instead of looking dead (the API layer retries once after
//    ~2s on a dropped connection, which used to feel like nothing).
//  * When the list opens, the box is scrolled into view (block: 'nearest')
//    so the dropdown is never cut off at the bottom of the page's scroll
//    area — the page shell (main) is the scroll container, and a list
//    opening near its bottom edge used to be clipped out of sight.
//  * api.suburbs now always resolves to an array (see api.js), so a
//    failed/empty response can never leave `suggestions` undefined.
export default function SuburbInput({ value, onChange, placeholder = 'Suburb (e.g. Paddington)', required = false, inputId, fillWith = 'suburb' }) {
  const [suggestions, setSuggestions] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [searching, setSearching] = useState(false)
  const timer = useRef(null)
  const boxRef = useRef(null)
  const requestId = useRef(0)

  useEffect(() => {
    return () => clearTimeout(timer.current)
  }, [])

  // Close the dropdown when tapping elsewhere. touchstart matters: on a
  // phone a tap outside fires touchstart, and waiting for the synthetic
  // mousedown is too late / never arrives after a scroll.
  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setOpen(false)
        setSearching(false)
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('touchstart', onDoc, { passive: true })
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('touchstart', onDoc)
    }
  }, [])

  function fetchSuggestions(q) {
    const query = q.trim()
    if (query.length < 2) {
      setSuggestions([])
      setOpen(false)
      setSearching(false)
      return
    }
    const id = ++requestId.current
    setSearching(true)
    setOpen(true)
    api.suburbs(query)
      .then((list) => {
        if (id !== requestId.current) return // a newer keystroke owns the list
        const safe = Array.isArray(list) ? list : []
        setSuggestions(safe)
        setSearching(false)
        setOpen(true)
        setActive(-1)
        // Make sure the list is actually on screen: scroll the box into
        // view (nearest) so the dropdown is not clipped by the bottom of
        // the page's scroll area.
        requestAnimationFrame(() => {
          boxRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        })
      })
      .catch(() => {
        if (id !== requestId.current) return
        setSuggestions([])
        setSearching(false)
        setOpen(false)
      })
  }

  function handleChange(e) {
    const v = e.target.value
    onChange(v)
    setActive(-1)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => fetchSuggestions(v), 180)
  }

  function handleFocus() {
    // Tapping back into a filled field shows suggestions immediately
    // instead of waiting for another keystroke.
    if (value.trim().length >= 2 && suggestions.length === 0) {
      fetchSuggestions(value)
    } else if (suggestions.length > 0) {
      setOpen(true)
    }
  }

  function pick(s) {
    onChange(fillWith === 'display' ? s.display : s.suburb)
    setSuggestions([])
    setOpen(false)
    setSearching(false)
  }

  function onKeyDown(e) {
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && active >= 0 && suggestions[active]) {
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
        onFocus={handleFocus}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
      />
      {open && (searching || suggestions.length > 0) && (
        <ul className="suburb-list" role="listbox">
          {searching && suggestions.length === 0 && (
            <li className="searching" aria-disabled="true">Searching…</li>
          )}
          {suggestions.map((s, i) => (
            <li
              key={`${s.suburb}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              // onPointerDown (not onClick/onMouseDown): on touch devices
              // this fires BEFORE the input's blur closes the list, so a
              // tap on a suggestion actually picks it.
              onPointerDown={(e) => {
                e.preventDefault()
                pick(s)
              }}
              onMouseDown={(e) => e.preventDefault()}
            >
              {s.display}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
