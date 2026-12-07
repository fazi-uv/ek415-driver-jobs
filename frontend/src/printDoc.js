// Print on iPhone (Faraz, 8 Dec 2026): iOS Safari ignores window.print() —
// calling it does nothing and 'afterprint' never fires, so the Print
// button looked dead and the invoice never appeared. On iOS the print
// components show the document on screen instead (see Invoice.jsx /
// AllJobsPrint.jsx), and this helper lets Faraz save it as a file he can
// open in Files and Share → Print, which is the iPhone way to get a PDF.
import { isIOS } from './push.js'

export { isIOS }

// Minimal standalone styles for the downloaded .html file, so it looks
// right on screen and on paper without the app's stylesheet.
const PRINT_CSS = `
body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#000;background:#fff;padding:12px;font-size:13px}
.print-actions{display:none}
.inv-head,.aj-head{display:flex;align-items:center;gap:12px;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:14px}
.inv-monogram,.aj-monogram{width:44px;height:44px;border:2px solid #000;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;flex:none}
.inv-brand,.aj-brand{display:flex;flex-direction:column}
.inv-brand strong,.aj-brand strong{font-size:20px}
.inv-brand span,.aj-brand span{font-size:13px}
.inv-meta,.aj-meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;margin-bottom:14px}
.inv-meta span,.aj-meta span{color:#555;font-size:11px;text-transform:uppercase;letter-spacing:.05em;display:block}
.inv-meta strong,.aj-meta strong{font-size:13px}
table{width:100%;border-collapse:collapse;margin-bottom:14px}
th,td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:12px}
th{background:#eee}
.money{text-align:right;white-space:nowrap}
tfoot td{font-weight:700;background:#f5f5f5}
.inv-totals,.aj-week-total,.aj-driver-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;border-top:2px solid #000;padding-top:10px}
.inv-totals span,.aj-week-total span,.aj-driver-summary span{display:block;color:#555;font-size:11px;text-transform:uppercase}
.inv-totals strong,.aj-week-total strong,.aj-driver-summary strong{font-size:15px}
.aj-h{font-size:15px;margin:18px 0 8px;border-bottom:1px solid #b8860b;padding-bottom:4px}
.aj-day-head,.aj-driver-head{display:flex;justify-content:space-between;gap:12px;font-size:13px;margin:0 0 6px}
.inv-foot,.aj-foot{color:#555;font-size:11px;margin-top:16px}
`

export function buildStandaloneHtml(title, bodyHtml) {
  const safeTitle = String(title || 'EK415').replace(/[<>&"]/g, '')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safeTitle}</title><style>${PRINT_CSS}</style></head><body>${bodyHtml}</body></html>`
}

export function safeFilename(name) {
  return String(name || 'document')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

// Share sheet on iPhone (lets Faraz pick Save to Files / Print), plain
// download everywhere else. Returns 'shared' or 'downloaded'.
export async function shareOrDownloadFile(filename, html) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const file = new File([blob], filename, { type: 'text/html' })
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename })
      return 'shared'
    }
  } catch {
    // Share cancelled or failed — fall through to download.
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'downloaded'
}
