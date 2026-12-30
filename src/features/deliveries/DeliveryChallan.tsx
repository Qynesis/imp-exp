import { shipmentValues, subInvoiceNumber } from './shipmentValues'
import { Barcode } from '@/components/barcode/Barcode'
import { COMPANY_NAME, companyLogo } from '@/config/brand'
import { siteLabel, byId, fdate, fmt, tk, invoiceDue, invoiceDelivery, type Db, type Delivery } from '@shared/domain'

/** The challan for one delivery: only what went this time, and what is still to come on the bill. */
export function DeliveryChallan({ db, x, subInvoice = false }: { db: Db; x: Delivery; subInvoice?: boolean }) {
  const co = db.company
  const inv = byId(db.invoices, x.invoiceId)
  const site = byId(db.warehouses || [], x.siteId)
  const dealer = byId(db.dealers, x.dealerId)
  if (subInvoice && (!inv || inv.status !== 'final' || x.cancelled)) return null
  const values = subInvoice && inv ? shipmentValues(inv, x) : null
  const left = !subInvoice && inv ? invoiceDelivery(db, inv).lines.filter((l) => l.remaining > 0) : []
  return (
    <div className="invoice">
      <div className="inv-top">
        <div className="inv-brand">
          <img className="inv-logo" src={companyLogo(co)} alt={co.name || COMPANY_NAME} />
          <div><div className="inv-co">{co.name || 'Your company'}</div><div className="inv-muted">{[co.address, co.phone].filter(Boolean).join(' · ')}</div></div>
        </div>
        <div className="inv-right"><div className="inv-title">{subInvoice ? 'Sub-invoice' : 'Delivery challan'}</div><div className="inv-muted">{subInvoice ? subInvoiceNumber(x) : x.id} · {fdate(x.date)}</div><div className="inv-muted">Against bill {x.invoiceId}</div><Barcode className="inv-barcode" value={x.id} height={30} /></div>
      </div>
      <div className="inv-top">
        <div><div className="inv-muted">To</div><div className="inv-strong">{dealer?.name}</div><div className="inv-muted">{[dealer?.owner, dealer?.address, dealer?.area, dealer?.phone].filter(Boolean).join(' · ')}</div></div>
      </div>
      {site && <p className="inv-muted">Dispatched from {siteLabel(site)}</p>}
      <table className="inv-lines">
        <thead><tr><th>Goods delivered now</th><th className="r">Quantity</th>
          {values && <><th className="r">Rate</th><th className="r">Gross amount</th></>}
        </tr></thead>
        <tbody>{x.lines.map((l, i) => {
          const item = inv?.lines.find((line) => line.productId === l.productId)
          const product = byId(db.products, l.productId)
          const value = values?.lines[i]
          return (
            <tr key={i}>
              <td>{item?.name || product?.name || l.productId}</td>
              <td className="r">{fmt(l.qty)} {item?.unit || product?.unit}</td>
              {values && (value
                ? <><td className="r">{fmt(value.rate)}</td><td className="r">{fmt(value.amount)}</td></>
                : <td className="r" colSpan={2}>See parent invoice</td>)}
            </tr>
          )
        })}</tbody>
      </table>
      {values && <>
        {values.total !== null && <div className="inv-sum"><div><span>Shipment before discounts and tax</span><span>{tk(values.total)}</span></div></div>}
        {inv && dealer && <div className="inv-sum"><div><span>Parent invoice balance</span><span>{tk(Math.max(0, invoiceDue(db, inv)))}</span></div></div>}
        <p className="inv-note">Included in invoice {x.invoiceId}. See that invoice for discounts, tax, payments and balance. No separate payment is due on this shipment.</p>
      </>}
      {left.length > 0 && <p className="inv-note">Still to come on this bill: {left.map((l) => `${fmt(l.remaining)} ${l.unit} ${l.name}`).join(', ')}.</p>}
      {x.note && <p className="inv-note">{x.note}</p>}
      <div className="inv-sign"><span>Driver</span><span>Received by{x.receivedBy ? `: ${x.receivedBy}` : ''} (signature, seal)</span><span>For {co.name || 'the company'}</span></div>
    </div>
  )
}
