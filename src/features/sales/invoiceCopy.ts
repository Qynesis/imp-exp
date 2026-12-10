import type { OfficeCostKind } from '@shared/domain'

/** The names of a sale's company costs – the same heads the expenses get when the bill is approved. */
export const OFFICE_COST_LABEL: Record<OfficeCostKind, string> = {
  transport: 'Delivery transport', cod: 'COD collection charge', loading: 'Loading and unloading', packing: 'Packing', other: 'Other sales cost',
}
/** customer: what the dealer gets · office: the same plus the company's own costs of the sale */
export type InvoiceCopy = 'customer' | 'office'
