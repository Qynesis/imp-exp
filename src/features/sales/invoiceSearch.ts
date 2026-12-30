import type { Dealer, Invoice } from '@shared/domain'

export function invoiceFields(inv: Invoice, dealer?: Dealer) {
  const phone = dealer?.phone || ''
  const digits = phone.replace(/\D/g, '')
  return [inv.id, inv.date, inv.status, dealer?.name || '', dealer?.owner || '', phone, digits, digits.replace(/^880/, '0')]
}

export function matchesInvoice(fields: string[], query: string) {
  const q = query.trim().toLowerCase()
  if (fields.some((s) => s.toLowerCase().includes(q))) return true
  const digits = q.replace(/\D/g, '')
  return !!digits && /^[+()\d\s-]+$/.test(q) && fields.slice(6, 8).some((s) => s.includes(digits))
}

export function matchPattern(pattern: string, fields: string[][]) {
  const regex = new RegExp(pattern, 'iu')
  return fields.flatMap((values, i) => values.some((s) => regex.test(s)) ? [i] : [])
}
