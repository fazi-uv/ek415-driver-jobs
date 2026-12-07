import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { fmtMoney, fmtDay, fmtTime12, fmtDate, todayISO } from '../lib.js'

// Print-friendly All Jobs weekly report (Faraz, 7 Dec 2026). Rendered
// through a portal into document.body — outside the app shell — so the
// print stylesheet can hide the whole app and show only this clean
// report. Calls window.print() once mounted; clears itself on
// afterprint (which also fires when the user cancels the dialog).
// Brand is EK415 (gold EK monogram + "EK415 Driver Jobs").
// Data is always real, for the week open in All Jobs — nothing sample,
// nothing hardcoded. Daily totals, the week total and every driver's
// total all come from the same jobs, so they reconcile: the day totals
// add up to the week total, and the driver sections (+ any jobs not
// accepted yet) add up to the same week total. Every driver section
// starts with its own at-a-glance column — Jobs performed, Total
// earned, Paid, Still owed — so one look shows how many jobs that
// driver did and how much they earned, and below it the section lists
// each of that driver's jobs (date, route, suburb, amount) with the
// driver's total underneath (Faraz, 7 Dec 2026). Fulfilled state shows
// as "JNF" (Job not fulfilled), never "GNF".
//
// report = {
//   weekLabel, weekRange, jobCount, weekTotal,
//   dayGroups: [{ date, jobs, total }],
//   driverSections: [{ name, suburb, jobs: [{ id, date, time, pickup,
//     dropoff, suburb, pay, paymentStatus, fulfilled }], total,
//     paidTotal, owedTotal }],
//   unaccepted: { jobs, total } | null,
//   issued
// }
export default function AllJobsPrint({ report, onDone }) {
  useEffect(() => {
    if (!report) return undefined
    const t = setTimeout(() => window.print(), 150)
    const done = () => onDone()
    window.addEventListener('afterprint', done)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', done)
    }
  }, [report, onDone])

  if (!report) return null

  return createPortal(
    <div className="print-alljobs" role="document" aria-label="All Jobs weekly report">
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

      <h2 className="aj-h">Daily totals</h2>
      <table className="aj-table">
        <thead>
          <tr>
            <th>Day</th>
            <th>Jobs</th>
            <th className="money">Total</th>
          </tr>
        </thead>
        <tbody>
          {report.dayGroups.length === 0 ? (
            <tr>
              <td colSpan={3}>No jobs in this week.</td>
            </tr>
          ) : (
            report.dayGroups.map((g) => (
              <tr key={g.date}>
                <td>{fmtDay(g.date)}</td>
                <td>{g.jobs}</td>
                <td className="money">{fmtMoney(g.total)}</td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>
              Week total · {report.jobCount} job{report.jobCount !== 1 ? 's' : ''}
            </td>
            <td className="money">{fmtMoney(report.weekTotal)}</td>
          </tr>
        </tfoot>
      </table>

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

      <p className="aj-foot">
        Generated from EK415 Driver Jobs · {report.issued || fmtDate(todayISO())} · Daily totals, driver totals and the
        week total all come from the same jobs, so they match.
      </p>
    </div>,
    document.body,
  )
}
