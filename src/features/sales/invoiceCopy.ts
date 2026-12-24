import { OFFICE_COST_HEAD } from '@shared/domain'

/** The names of a sale's company costs – the same heads the expenses get when the bill is approved. */
export const OFFICE_COST_LABEL = OFFICE_COST_HEAD
/** customer: what the dealer gets · office: the same plus the company's own costs of the sale */
export type InvoiceCopy = 'customer' | 'office'
