import type { ReactNode } from 'react'
import { moneySymbol } from '@shared/domain'
import { cls } from './cls'

export function Field({ label, hint, wide, error, children }: { label: ReactNode; hint?: ReactNode; wide?: boolean; error?: string; children: ReactNode }) {
  return (
    <label className={cls('field', wide && 'wide', error && 'has-error')}>
      {/* "(Tk)" in a label shows the company's own currency */}
      <span className="field-label">{typeof label === 'string' ? label.replace('(Tk)', `(${moneySymbol()})`) : label}</span>
      {children}
      {error ? <small className="field-error" role="alert">{error}</small> : hint && <small>{hint}</small>}
    </label>
  )
}
