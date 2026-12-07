import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { fmtMoney, fmtDay, fmtTime12, fmtDate, todayISO } from '../lib.js'

// Print-friendly invoice (Faraz, 7 Dec 2026). Rendered through a portal
// into document.body — outside the app shell — so the print stylesheet
// can hide the whole app and show only this clean white invoice.
// Calls window.print() once mounted; clears itself on afterprint
// (which also fires when the user cancels the dialog).
// Brand is EK415 (gold EK monogram + "EK415 Driver Jobs").
// Data is always real, for one driver and one period only — nothing
// sample, nothing hardcoded. Fulfilled state shows as "JNF"
// (Job not fulfilled), never "GNF".
//
// invoice = {
//   driverName, userId, periodLabel, periodRange,
//   jobs: [{ id, date, time, pickup, dropoff, suburb, pay,
//            paymentStatus, fulfilled }],
//   totalJobs, totalAmount, paidTotal, owedTotal
// }
export default function InvoicePrint({ invoice, onDone }) {
  useEffect(() => {
    if (!invoice) return undefined
    const t = setTimeout(() => window.print(), 150)
    const done = () => onDone()
    window.addEventListener('afterprint', done)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', done)
    }
  }, [invoice, onDone])

  if (!invoice) return null

  return createPortal(
    <div className="print-invoice" role="document" aria-label="Invoice">
      <div className="inv-head">
        <span className="inv-monogram" aria-hidden="true">
          EK
        </span>
        <span className="inv-brand">
          <strong>EK415 Driver Jobs</strong>
          <span>Driver invoice</span>
        </span>
      </div>
      <div className="inv-meta">
        <div>
          <span>Driver</span>
          <strong>{invoice.driverName}</strong>
        </div>
        <div>
          <span>User ID</span>
          <strong>{invoice.userId || '—'}</strong>
        </div>
        <div>
          <span>Period</span>
          <strong>
            {invoice.periodLabel}
            {invoice.periodRange ? ` · ${invoice.periodRange}` : ''}
          </strong>
        </div>
        <div>
          <span>Issued</span>
          <strong>{fmtDate(todayISO())}</strong>
        </div>
      </div>
      <table className="inv-table">
        <thead>
          <tr>
            <th>Day</th>
            <th>Job</th>
            <th>Suburb</th>
            <th>Amount</th>
            <th>Paid</th>
            <th>Fulfilled</th>
          </tr>
        </thead>
        <tbody>
          {invoice.jobs.length === 0 ? (
            <tr>
              <td colSpan={6}>No jobs in this period.</td>
            </tr>
          ) : (
            invoice.jobs.map((j) => (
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
            ))
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>
              Total · {invoice.totalJobs} job{invoice.totalJobs !== 1 ? 's' : ''}
            </td>
            <td className="money">{fmtMoney(invoice.totalAmount)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
      <div className="inv-totals">
        <div>
          <span>Total jobs</span>
          <strong>{invoice.totalJobs}</strong>
        </div>
        <div>
          <span>Total amount</span>
          <strong>{fmtMoney(invoice.totalAmount)}</strong>
        </div>
        <div>
          <span>Paid</span>
          <strong>{fmtMoney(invoice.paidTotal)}</strong>
        </div>
        <div>
          <span>Still owed</span>
          <strong>{fmtMoney(invoice.owedTotal)}</strong>
        </div>
      </div>
      <p className="inv-foot">Generated from EK415 Driver Jobs · {fmtDate(todayISO())}</p>
    </div>,
    document.body,
  )
}
