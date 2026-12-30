import { Icon } from '@/ui'

/** A phone number that dials when tapped. Shows nothing for an empty number. */
export function PhoneLink({ phone, label }: { phone?: string; label?: string }) {
  if (!phone) return null
  return (
    <a className="phone-link" href={`tel:${phone.replace(/[০-৯]/g, (n) => String(n.charCodeAt(0) - 0x09e6)).replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} aria-label={`Call ${label || phone}`}>
      <Icon name="phone" size={14} />{phone}
    </a>
  )
}
