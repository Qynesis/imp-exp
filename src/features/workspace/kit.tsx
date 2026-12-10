/**
 * Shared pieces for the business-area screens: a searchable server list, money that may be hidden
 * by the role ("—"), status pills and simple tabs. Every list asks the server for up to 200 rows
 * (its maximum); the table pages and exports them in the browser, and says so when there are more.
 */
import type { ReactNode } from 'react'
import { QueryState, type QueryLike } from '@/core/backend'
import type { Page } from '@/core/backend/types'
import { DataTable, Pill, Segmented, type Column, type SegmentOption } from '@/ui'

const TONES: Record<string, 'good' | 'warn' | 'info' | 'neutral' | 'muted'> = {
  final: 'good', done: 'good', approved: 'good', delivered: 'good', active: 'good', reviewed: 'good', present: 'good', sent: 'good', settled: 'good', 'received in full': 'good',
  draft: 'muted', cancelled: 'muted', withdrawn: 'muted', exited: 'muted', disposed: 'muted', archived: 'muted',
  pending: 'warn', planned: 'info', on_the_way: 'info', submitted: 'info', 'partly received': 'info', ordered: 'neutral', changes: 'warn', declined: 'warn', failed: 'warn', absent: 'warn', half: 'info',
}
export function Status({ value }: { value: string | null | undefined }) {
  if (!value) return <>—</>
  const label = value.replace(/_/g, ' ')
  return <Pill tone={TONES[value.toLowerCase()] ?? 'neutral'}>{label[0].toUpperCase() + label.slice(1)}</Pill>
}

export function SearchBar({ value, onChange, placeholder, children }: { value: string; onChange: (v: string) => void; placeholder: string; children?: ReactNode }) {
  return (
    <div className="ws-bar" style={{ paddingTop: 16 }}>
      <input className="in" type="search" placeholder={placeholder} aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {children}
    </div>
  )
}

/** A server page shown as a table, with loading, error, empty and "more than shown" handled. */
export function ServerTable<R>({ query, columns, empty, exportName, searching }: {
  query: QueryLike<Page<R>>
  columns: Column<R>[]
  empty: ReactNode
  exportName: string
  searching?: boolean
}) {
  return (
    <QueryState query={query}>
      {(d) => (
        <>
          <DataTable columns={columns} rows={d.items} exportName={exportName} empty={searching ? 'Nothing matches the search.' : empty} />
          {d.total > d.items.length && <p className="ws-note">Showing the latest {d.items.length} of {d.total}. Search to narrow the list.</p>}
        </>
      )}
    </QueryState>
  )
}

/** A plain array from the server shown as a table. */
export function ArrayTable<R>({ query, columns, empty, exportName }: { query: QueryLike<R[]>; columns: Column<R>[]; empty: ReactNode; exportName: string }) {
  return <QueryState query={query}>{(rows) => <DataTable columns={columns} rows={rows} exportName={exportName} empty={empty} />}</QueryState>
}

export function Tabs<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: SegmentOption<V>[]; label: string }) {
  return <div className="ws-tabs"><Segmented options={options} value={value} onChange={onChange} label={label} /></div>
}

/** Figures in a row at the top of a screen; undefined values (hidden by role) are left out. */
export function Figures({ items }: { items: { label: string; value: ReactNode; tone?: 'warn' | 'good' }[] }) {
  const shown = items.filter((i) => i.value !== undefined && i.value !== '—')
  if (!shown.length) return null
  return (
    <div className="mini-stats ws-figures">
      {shown.map((i) => (
        <div key={i.label}>
          <span>{i.label}</span>
          <b className={i.tone ? `t-${i.tone}` : undefined}>{i.value}</b>
        </div>
      ))}
    </div>
  )
}
