import { dealerLedger, byId, fdate, officeCostHead, officeCostWhat, fmt, invSubtotal, lineAmount, FREE_LINE, invTaxLines, invTotal, taxSettings, tk, type Db, type Invoice } from '@shared/domain'
import { COMPANY_NAME, companyLogo } from '@/config/brand'
import { Barcode } from '@/components/barcode/Barcode'
import type { InvoiceCopy } from './invoiceCopy'

type DocInvoice = Pick<Invoice, 'id' | 'status' | 'date' | 'dealerId' | 'terms' | 'lines' | 'discount' | 'received'> & Partial<Pick<Invoice, 'invoiceNo' | 'taxes' | 'officeCosts' | 'officeNote' | 'approval' | 'soldBy'>>

const TITLE: Record<Invoice['status'], string> = { draft: 'Draft invoice', pending: 'Invoice – waiting for approval', declined: 'Invoice – declined', final: 'Invoice' }

/** Both copies one after the other (each starts on its own page when printed). */
export function InvoiceCopies({ db, inv }: { db: Db; inv: DocInvoice }) {
  return (
    <>
      <InvoiceDoc db={db} inv={inv} copy="customer" />
      <InvoiceDoc db={db} inv={inv} copy="office" />
    </>
  )
}

/**
 * The printable invoice: the live preview, old invoices and printing.
 *   copy="customer"  what the dealer gets: goods, prices, discount, tax, total, paid, due
 *   copy="office"    the same plus the company's own costs of this sale (transport fare, COD charge…),
 *                    what is left after them, the office note and who made / approved the bill.
 *                    Only these office costs reach the company's accounts (as expenses).
 * With `estimate`, the page becomes a price estimate: no payment lines, and how long the prices hold.
 */
export function InvoiceDoc({ db, inv, estimate, copy }: { db: Db; inv: DocInvoice; estimate?: { validUntil: string; note: string }; copy?: InvoiceCopy }) {
  const dealer = byId(db.dealers, inv.dealerId)
  const co = db.company
  const total = invTotal(inv)
  const debt = !estimate && inv.status === 'final' && dealer
    ? dealerLedger(db, dealer.id).debts.find((d) => d.id === inv.id) : undefined
  const due = Math.max(0, debt?.out ?? (total - (inv.received || 0)))
  const credited = debt?.credited || 0
  const received = total - due - credited
  const contact = [co.address, co.phone].filter(Boolean).join(' · ')
  const tax = taxSettings(db)
  const taxLines = invTaxLines(inv)
  return (
    <div className="invoice">
      <div className="inv-top">
        <div className="inv-brand">
          <img className="inv-logo" src={companyLogo(co)} alt={co.name || COMPANY_NAME} />
          <div>
            <div className="inv-co">{co.name || 'Your company'}</div>
            {contact && <div className="inv-muted">{contact}</div>}
            {tax.taxNo && <div className="inv-muted">{tax.taxNoLabel}: {tax.taxNo}</div>}
          </div>
        </div>
        <div className="inv-right">
          {copy && !estimate && <div className={`inv-copy ${copy}`}>{copy === 'office' ? 'Office copy' : 'Customer copy'}</div>}
          <div className="inv-title">{estimate ? 'Estimate' : TITLE[inv.status]}</div>
          <div className="inv-muted">{inv.invoiceNo || inv.id} · {fdate(inv.date)}</div>
          {inv.status === 'final' && !estimate && <Barcode className="inv-barcode" value={inv.id} height={30} />}
        </div>
      </div>
      <div className="inv-top">
        <div>
          <div className="inv-muted">{estimate ? 'For' : 'Bill to'}</div>
          <div className="inv-strong">{dealer?.name || 'Choose a dealer'}</div>
          {dealer && <div className="inv-muted">{[dealer.address, dealer.area, dealer.phone].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="inv-right">
          <div className="inv-muted">Payment</div>
          <div className="inv-strong">{inv.terms === 'credit' ? `Credit · due in ${dealer?.days || 0} days` : 'Cash on delivery'}</div>
        </div>
      </div>
      <table className="inv-lines">
        <thead>
          <tr><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr>
        </thead>
        <tbody>
          {inv.lines.map((l, i) => {
            const p = byId(db.products, l.productId)
            return (
              <tr key={i}>
                <td>{p?.name || l.name}{l.free && <span className="inv-muted"> · {FREE_LINE[l.free].label}</span>}</td>
                <td className="r">{fmt(l.qty)} {p?.unit || l.unit}</td>
                <td className="r">{l.free ? '0.00' : fmt(l.price)}</td>
                <td className="r">{l.free ? '0.00' : <>{fmt(lineAmount(l))}{l.discount ? <div className="inv-muted">less {fmt(l.discount)}</div> : null}</>}</td>
              </tr>
            )
          })}
          {!inv.lines.length && <tr><td colSpan={4} className="inv-muted">No products added yet</td></tr>}
        </tbody>
      </table>
      <div className="inv-sum">
        <div><span>Subtotal</span><span>{tk(invSubtotal(inv))}</span></div>
        {inv.discount > 0 && <div><span>Discount</span><span>{tk(inv.discount)}</span></div>}
        {taxLines.map((t) => <div key={t.name}><span>{t.name}{t.inclusive ? ' (included)' : ''}</span><span>{tk(t.amount)}</span></div>)}
        <div className="total"><span>{estimate ? 'Estimated total' : 'Total'}</span><span>{tk(total)}</span></div>
        {!estimate && <div><span>Paid</span><span>{tk(received)}</span></div>}
        {credited > 0 && <div><span>Credits</span><span>{tk(credited)}</span></div>}
        {!estimate && <div className="strong"><span>{inv.terms === 'cod' && due > 0 ? 'Due (cash on delivery)' : 'Due'}</span><span>{tk(due)}</span></div>}
      </div>
      {copy === 'office' && !estimate && <OfficePart db={db} inv={inv} total={total} />}
      {estimate && <p className="inv-note">{estimate.validUntil ? `Prices hold until ${fdate(estimate.validUntil)}. ` : ''}{estimate.note} Please confirm and we will send the bill.</p>}
      {co.invoiceNote && copy !== 'office' && <p className="inv-note">{co.invoiceNote}</p>}
      <div className="inv-sign">
        <span>Received by</span>
        <span>Authorised signature</span>
      </div>
    </div>
  )
}

/** Office copy only: the company's costs of this sale, what is left after them, the note and the approval. */
function OfficePart({ db, inv, total }: { db: Db; inv: DocInvoice; total: number }) {
  const costs = inv.officeCosts ?? []
  const spent = costs.reduce((s, c) => s + c.amount, 0)
  const a = inv.approval
  const seller = byId(db.employees, inv.soldBy)
  return (
    <div className="inv-office">
      <div className="inv-muted">For the office – the customer does not see this part</div>
      <table className="inv-lines">
        <thead><tr><th>Company cost of this sale</th><th>Paid by</th><th className="r">Amount</th></tr></thead>
        <tbody>
          {costs.map((c, i) => (
            <tr key={i}><td>{[officeCostHead(c), officeCostWhat(c)].filter(Boolean).join(' · ')}</td><td>{c.method}</td><td className="r">{fmt(c.amount)}</td></tr>
          ))}
          {!costs.length && <tr><td colSpan={3} className="inv-muted">No company costs on this bill</td></tr>}
        </tbody>
      </table>
      <div className="inv-sum">
        <div><span>Bill total</span><span>{tk(total)}</span></div>
        <div><span>Company costs</span><span>− {tk(spent)}</span></div>
        <div className="strong"><span>Left after company costs</span><span>{tk(total - spent)}</span></div>
      </div>
      {inv.officeNote && <p className="inv-note"><b>Office note:</b> {inv.officeNote}</p>}
      <div className="inv-muted">
        {seller ? `Sold by ${seller.name}. ` : ''}
        {a?.submittedByName || a?.submittedOn ? `Sent for approval${a.submittedByName ? ` by ${a.submittedByName}` : ''}${a.submittedOn ? ` on ${fdate(a.submittedOn)}` : ''}. ` : ''}
        {inv.status === 'final' && (a?.decidedByName || a?.decidedOn) ? `Approved${a.decidedByName ? ` by ${a.decidedByName}` : ''}${a.decidedOn ? ` on ${fdate(a.decidedOn)}` : ''}${a.note ? ` – ${a.note}` : ''}.` : ''}
        {inv.status === 'declined' && a?.note ? `Declined: ${a.note}` : ''}
      </div>
    </div>
  )
}
