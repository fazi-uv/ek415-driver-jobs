import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmtMoney, fmtDay, fmtTime12, fmtDate, todayISO } from '../lib.js'
import { isIOS, buildStandaloneHtml, shareOrDownloadFile, safeFilename } from '../printDoc.js'

// Print-friendly All Jobs weekly report (Faraz, 7 Dec 2026). Rendered
// through a portal into document.body — outside the app shell — so the
// print stylesheet can hide the whole app and show only this clean
// report. Calls window.print() once mounted; clears itself on
// afterprint (which also fires when the user cancels the dialog).
// Brand is EK415 (gold EK monogram + "EK415 Driver Jobs").
// Data is always real, for the week open in All Jobs — nothing sample,
// nothing hardcoded. Daily tables, the week total and every driver's
// total all come from the same jobs, so they reconcile: the day tables
// add up to the week total, and the driver sections (+ any jobs not
// accepted yet) add up to the same week total. Every day of the week
// gets its own table — Day | Suburb | Amount, then that day's total
// below (Faraz, 7 Dec 2026). Every driver section starts with its own
// at-a-glance column — Jobs performed, Total earned, Paid, Still owed —
// so one look shows how many jobs that driver did and how much they
// earned, and below it the section lists each of that driver's jobs
// (date, route, suburb, amount) with the driver's total underneath
// (Faraz, 7 Dec 2026). Fulfilled state shows as "JNF" (Job not
// fulfilled), never "GNF".
//
// report = {
//   weekLabel, weekRange, jobCount, weekTotal,
//   dayTables: [{ date, jobs: [{ id, date, time, pickup, dropoff,
//     suburb, pay, paymentStatus, fulfilled }], total }],
//   driverSections: [{ name, suburb, jobs: [{ id, date, time, pickup,
//     dropoff, suburb, pay, paymentStatus, fulfilled }], total,
//     paidTotal, owedTotal }],
//   unaccepted: { jobs, total } | null,
//   issued
// }
export default function AllJobsPrint({ report, onDone }) {
  // iPhone (Faraz, 8 Dec 2026): iOS Safari ignores window.print() — it
  // does nothing and 'afterprint' never fires, so the Print button looked
  // dead. On iOS show the report on screen instead, with Download /
  // Share so Faraz can Save to Files and Share → Print from there.
  const [preview, setPreview] = useState(false)
  const bodyRef = useRef(null)
  useEffect(() => {
    if (!report) return undefined
    if (isIOS()) {
      setPreview(true)
      return undefined
    }
    const t = setTimeout(() => window.print(), 150)
    const done = () => onDone()
    window.addEventListener('afterprint', done)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', done)
    }
  }, [report, onDone])

  // Lock the page behind the on-screen preview while it is open.
  useEffect(() => {
    if (!preview) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [preview])

  if (!report) return null

  const download = async () => {
    if (!bodyRef.current) return
    const html = buildStandaloneHtml(
      `EK415 All Jobs — ${report.weekLabel}`,
      bodyRef.current.outerHTML,
    )
    await shareOrDownloadFile(`EK415-all-jobs-${safeFilename(report.weekLabel)}.html`, html)
  }

  return createPortal(
    <div className={`print-alljobs${preview ? ' print-preview' : ''}`} ref={bodyRef} role="document" aria-label="All Jobs weekly report">
      {preview && (
        <div className="print-actions">
          <p className="print-actions-note">
            iPhone par Print dialog nahi khulta — report upar dikh rahi hai. Download dabao, phir Files se kholo
            aur Share → Print chuno, ya Save to Files se PDF banao.
          </p>
          <div className="print-actions-btns">
            <button type="button" className="btn btn-gold" onClick={download}>
              ⬇ Download / Share
            </button>
            <button type="button" className="btn btn-outline" onClick={() => window.print()}>
              🖨 Print
            </button>
            <button type="button" className="btn btn-ghost" onClick={onDone}>
              Close
            </button>
          </div>
        </div>
      )}
      <div className="aj-head">
        <span className="aj-monogram" aria-hidden="true">
          EK
        </span>
        <span className="aj-brand">
          <strong>EK415 Driver Jobs</strong>
          <span>All Jobs — Weekly Report</span>
        </span>
      </div>
      <div className="aj-meta">
        <div>
          <span>Week</span>
          <strong>{report.weekLabel}</strong>
        </div>
        <div>
          <span>Period</span>
          <strong>{report.weekRange || '—'}</strong>
        </div>
        <div>
          <span>Jobs</span>
          <strong>{report.jobCount}</strong>
        </div>
        <div>
          <span>Week total</span>
          <strong>{fmtMoney(report.weekTotal)}</strong>
        </div>
        <div>
          <span>Issued</span>
          <strong>{report.issued || fmtDate(todayISO())}</strong>
        </div>
      </div>

      {/* One table per day (Faraz, 7 Dec 2026): first the Day, then the
          Suburb the job went to, then the Amount — and below the jobs
          that day's total. Every day of the week gets its own table,
          even a day with no jobs ($0). The day tables add up to the
          week total below. */}
      <h2 className="aj-h">Daily breakdown — one table per day</h2>
      {(report.dayTables || []).length === 0 ? (
        <p>No jobs in this week.</p>
      ) : (
        report.dayTables.map((g) => (
          <section className="aj-day-section" key={g.date}>
            <h3 className="aj-day-head">
              <span>{fmtDay(g.date)}</span>
              <span>
                {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''} · {fmtMoney(g.total)}
              </span>
            </h3>
            <table className="aj-table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Suburb</th>
                  <th className="money">Amount</th>
                </tr>
              </thead>
              <tbody>
                {g.jobs.length === 0 ? (
                  <tr>
                    <td>{fmtDay(g.date)}</td>
                    <td>No jobs this day.</td>
                    <td className="money">{fmtMoney(0)}</td>
                  </tr>
                ) : (
                  g.jobs.map((j) => (
                    <tr key={j.id}>
                      <td>{fmtDay(j.date)}</td>
                      <td>{j.suburb || j.dropoff || '—'}</td>
                      <td className="money">{fmtMoney(j.pay)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    {fmtDay(g.date)} total · {g.jobs.length} job{g.jobs.length !== 1 ? 's' : ''}
                  </td>
                  <td className="money">{fmtMoney(g.total)}</td>
                </tr>
              </tfoot>
            </table>
          </section>
        ))
      )}

      <h2 className="aj-h">Driver totals</h2>
      <table className="aj-table">
        <thead>
          <tr>
            <th>Driver</th>
            <th>Jobs</th>
            <th className="money">Total</th>
            <th className="money">Paid</th>
            <th className="money">Still owed</th>
          </tr>
        </thead>
        <tbody>
          {report.driverSections.length === 0 ? (
            <tr>
              <td colSpan={5}>No accepted jobs in this week.</td>
            </tr>
          ) : (
            report.driverSections.map((s) => (
              <tr key={s.name}>
                <td>
                  {s.name}
                  {s.suburb ? ` · ${s.suburb}` : ''}
                </td>
                <td>{s.jobs.length}</td>
                <td className="money">{fmtMoney(s.total)}</td>
                <td className="money">{fmtMoney(s.paidTotal)}</td>
                <td className="money">{fmtMoney(s.owedTotal)}</td>
              </tr>
            ))
          )}
          {report.unaccepted && (
            <tr>
              <td>Not accepted yet</td>
              <td>{report.unaccepted.jobs.length}</td>
              <td className="money">{fmtMoney(report.unaccepted.total)}</td>
              <td className="money">{fmtMoney(0)}</td>
              <td className="money">{fmtMoney(report.unaccepted.total)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Week total</td>
            <td className="money">{fmtMoney(report.weekTotal)}</td>
            <td className="money">
              {fmtMoney(report.driverSections.reduce((s, x) => s + x.paidTotal, 0))}
            </td>
            <td className="money">
              {fmtMoney(report.driverSections.reduce((s, x) => s + x.owedTotal, 0) + (report.unaccepted ? report.unaccepted.total : 0))}
            </td>
          </tr>
        </tfoot>
      </table>

      {report.driverSections.map((s) => (
        <section className="aj-driver-section" key={s.name}>
          <h3 className="aj-driver-head">
            <span>
              {s.name}
              {s.suburb ? ` · ${s.suburb}` : ''}
            </span>
            <span>
              {s.jobs.length} job{s.jobs.length !== 1 ? 's' : ''} · {fmtMoney(s.total)}
            </span>
          </h3>
          {/* This driver's own column, at a glance (Faraz, 7 Dec 2026):
              how many jobs they performed and how much they earned —
              jobs count + total amount, plus Paid vs Still owed. */}
          <div className="aj-driver-summary">
            <div>
              <span>Jobs performed</span>
              <strong>{s.jobs.length}</strong>
            </div>
            <div>
              <span>Total earned</span>
              <strong>{fmtMoney(s.total)}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{fmtMoney(s.paidTotal)}</strong>
            </div>
            <div>
              <span>Still owed</span>
              <strong>{fmtMoney(s.owedTotal)}</strong>
            </div>
          </div>
          <table className="aj-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Route</th>
                <th>Suburb</th>
                <th className="money">Amount</th>
                <th>Paid</th>
                <th>Fulfilled</th>
              </tr>
            </thead>
            <tbody>
              {s.jobs.map((j) => (
                <tr key={j.id}>
                  <td>
                    {fmtDay(j.date)}
                    {j.time ? ` · ${fmtTime12(j.time)}` : ''}
                  </td>
                  <td>
                    {j.pickup ? `${j.pickup} → ` : ''}
                    {j.dropoff || j.suburb}
                  </td>
                  <td>{j.suburb || '—'}</td>
                  <td className="money">{fmtMoney(j.pay)}</td>
                  <td>{j.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</td>
                  <td>{j.fulfilled ? '✓ Fulfilled' : 'JNF'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>
                  {s.name} total · {s.jobs.length} job{s.jobs.length !== 1 ? 's' : ''}
                </td>
                <td className="money">{fmtMoney(s.total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </section>
      ))}

      {report.unaccepted && (
        <section className="aj-driver-section">
          <h3 className="aj-driver-head">
            <span>Not accepted yet</span>
            <span>
              {report.unaccepted.jobs.length} job{report.unaccepted.jobs.length !== 1 ? 's' : ''} ·{' '}
              {fmtMoney(report.unaccepted.total)}
            </span>
          </h3>
          <div className="aj-driver-summary">
            <div>
              <span>Jobs performed</span>
              <strong>{report.unaccepted.jobs.length}</strong>
            </div>
            <div>
              <span>Total earned</span>
              <strong>{fmtMoney(report.unaccepted.total)}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{fmtMoney(0)}</strong>
            </div>
            <div>
              <span>Still owed</span>
              <strong>{fmtMoney(report.unaccepted.total)}</strong>
            </div>
          </div>
          <table className="aj-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Route</th>
                <th>Suburb</th>
                <th className="money">Amount</th>
                <th>Paid</th>
                <th>Fulfilled</th>
              </tr>
            </thead>
            <tbody>
              {report.unaccepted.jobs.map((j) => (
                <tr key={j.id}>
                  <td>
                    {fmtDay(j.date)}
                    {j.time ? ` · ${fmtTime12(j.time)}` : ''}
                  </td>
                  <td>
                    {j.pickup ? `${j.pickup} → ` : ''}
                    {j.dropoff || j.suburb}
                  </td>
                  <td>{j.suburb || '—'}</td>
                  <td className="money">{fmtMoney(j.pay)}</td>
                  <td>Unpaid</td>
                  <td>—</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Not accepted yet total</td>
                <td className="money">{fmtMoney(report.unaccepted.total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      {/* Per-week total and grand total (Faraz, 7 Dec 2026): the day
          tables and the driver tables above both add up to this. */}
      <h2 className="aj-h">Week total</h2>
      <div className="aj-week-total">
        <div>
          <span>Jobs this week</span>
          <strong>{report.jobCount}</strong>
        </div>
        <div>
          <span>Week total · Grand total</span>
          <strong>{fmtMoney(report.weekTotal)}</strong>
        </div>
        <div>
          <span>Paid</span>
          <strong>{fmtMoney(report.driverSections.reduce((s, x) => s + x.paidTotal, 0))}</strong>
        </div>
        <div>
          <span>Still owed</span>
          <strong>
            {fmtMoney(
              report.driverSections.reduce((s, x) => s + x.owedTotal, 0) +
                (report.unaccepted ? report.unaccepted.total : 0),
            )}
          </strong>
        </div>
      </div>

      <p className="aj-foot">
        Generated from EK415 Driver Jobs · {report.issued || fmtDate(todayISO())} · The daily tables, driver tables
        and the week total all come from the same jobs, so they match.
      </p>
    </div>,
    document.body,
  )
}
