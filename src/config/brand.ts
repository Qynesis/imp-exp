/**
 * Names and images that identify the product. Change them here only.
 * Qyndms is the product; each customer company (tenant) has its own name and logo in its books,
 * e.g. the demo company "Star Bangla Demo".
 */
export const BRAND = 'Qyndms'
/** What the product is, in a few words. */
export const BRAND_LINE = 'Distribution and trade management'
/** The software maker, shown as “Powered by …”. */
export const POWERED_BY = 'Qynesis'
/** The demo customer's logo (kept for old links). */
export const DEMO_TENANT_LOGO = '/brand-logo.png'

/**
 * This app is Starbangla's: its logo shows wherever the company's logo goes (menu, bills, challans,
 * statements) until another logo is uploaded under Company → Logo.
 */
export const COMPANY_NAME = 'Starbangla'
export const COMPANY_LOGO = '/media/starbangla-logo.webp'
/** The uploaded logo, or Starbangla's. */
export const companyLogo = (co: { logo?: string } | undefined): string => co?.logo || COMPANY_LOGO
