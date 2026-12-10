/**
 * One screen, three menu entries: Shipments (LC) – imports; Import and export – both directions;
 * Customs clearance – where each shipment stands at customs, with demurrage.
 */
import { useState } from 'react'
import { useCan } from '@/core/backend'
import { CustomsStageSheet, ShipmentCostSheet, ShipmentSheet, StepDoneSheet } from '../forms/trade'
import { CUSTOMS_STAGES } from '../forms/stages'
import { useGetShipmentAlertsQuery, useGetShipmentsQuery } from '@/core/backend/endpoints/trade.api'
import type { Shipment } from '@/core/backend/business.types'
import { Button, Card, Pill, useSheets, type Column } from '@/ui'
import { PageHead } from '../parts'
import { ServerTable, Tabs } from '../kit'
import { LIST_SIZE, money, qty } from '../format'

const doneSteps = (s: Shipment) => s.steps.filter((x) => x.date).length

const baseTradeCols: Column<Shipment>[] = [
  { label: 'No', render: (s) => s.no, primary: true },
  { label: 'Direction', render: (s) => (s.direction === 'import' ? 'Import' : 'Export') },
  { label: 'Party', render: (s) => `${s.party}${s.country ? ` · ${s.country}` : ''}` },
  { label: 'Goods', render: (s) => `${s.productName} × ${qty(s.qty, s.unit)}` },
  { label: 'LC', render: (s) => s.lcNo || '—' },
  { label: 'Value (USD)', render: (s) => (s.usd === undefined ? '—' : `$${s.usd.toLocaleString('en-US')}`), align: 'right' },
  { label: 'Progress', render: (s) => `${doneSteps(s)} of ${s.steps.length} steps` },
  { label: 'Next', render: (s) => (s.next ? s.steps.find((x) => x.key === s.next)?.label ?? s.next : <Pill tone="good">Done</Pill>) },
]
const baseCustomsCols: Column<Shipment>[] = [
  { label: 'No', render: (s) => s.no, primary: true },
  { label: 'Direction', render: (s) => (s.direction === 'import' ? 'Import' : 'Export') },
  { label: 'Goods', render: (s) => s.productName },
  { label: 'Customs stage', render: (s) => (s.customs.released ? <Pill tone="good">Released</Pill> : s.customs.next ? `Next: ${s.customs.next.replace(/_/g, ' ')}` : '—') },
  { label: 'Days at port', render: (s) => s.customs.daysAtPort ?? '—', align: 'right' },
  { label: 'Demurrage', render: (s) => (s.customs.overDays ? <Pill tone="warn">{money(s.customs.demurrage)} · {s.customs.overDays} days</Pill> : '—'), align: 'right', exportValue: (s) => s.customs.demurrage },
]

type Dir = 'all' | 'import' | 'export'
type Open = 'open' | 'all'

export default function Shipments({ mode }: { mode: 'imports' | 'trade' | 'customs' }) {
  const [dir, setDir] = useState<Dir>(mode === 'imports' ? 'import' : 'all')
  const [open, setOpen] = useState<Open>('open')
  const canEdit = useCan(mode, 'edit')
  const sheets = useSheets()
  const tradeCols: Column<Shipment>[] = [
    ...baseTradeCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (s: Shipment) => {
      const next = s.steps.find((x) => x.key === s.next)
      return (
        <div className="ws-row-actions">
          {next && <Button size="sm" onClick={() => sheets.open(StepDoneSheet, { shipment: s, step: next })}>{next.label}…</Button>}
          <Button size="sm" variant="secondary" onClick={() => sheets.open(ShipmentCostSheet, { shipment: s })}>Add cost</Button>
        </div>
      )
    } }] : []),
  ]
  const customsCols: Column<Shipment>[] = [
    ...baseCustomsCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (s: Shipment) => {
      const stage = CUSTOMS_STAGES.find((x) => x.key === s.customs.next)
      return stage && !s.customs.released ? <Button size="sm" onClick={() => sheets.open(CustomsStageSheet, { shipment: s, stage })}>{stage.label}…</Button> : null
    } }] : []),
  ]
  const list = useGetShipmentsQuery({ size: LIST_SIZE, ...(dir !== 'all' ? { direction: dir } : {}), ...(open === 'open' ? { open: true } : {}) })
  const alerts = useGetShipmentAlertsQuery()
  const title = mode === 'imports' ? 'Shipments (LC)' : mode === 'trade' ? 'Import and export' : 'Customs clearance'
  const sub = mode === 'customs' ? 'Where each shipment stands at customs, and demurrage that is running.' : 'Every shipment and the step it has reached.'
  return (
    <>
      <PageHead title={title} sub={sub} action={canEdit && mode !== 'customs' && <Button icon="plus" onClick={() => sheets.open(ShipmentSheet, {})}>New shipment</Button>} />
      {!!alerts.data?.length && (
        <Card title="Needs attention" icon="alert">
          <ul className="ws-pad ws-alerts">
            {alerts.data.map((a) => <li key={a.shipmentId + a.text}><Pill tone={a.level === 'urgent' ? 'warn' : 'info'}>{a.no}</Pill> {a.text}</li>)}
          </ul>
        </Card>
      )}
      <div className="ws-tabs">
        {mode !== 'imports' && <Tabs label="Direction" value={dir} onChange={setDir} options={[{ value: 'all', label: 'Both' }, { value: 'import', label: 'Imports' }, { value: 'export', label: 'Exports' }]} />}
        <Tabs label="Which" value={open} onChange={setOpen} options={[{ value: 'open', label: 'In progress' }, { value: 'all', label: 'All' }]} />
      </div>
      <Card>
        <ServerTable query={list} columns={mode === 'customs' ? customsCols : tradeCols} exportName={mode} empty={open === 'open' ? 'No shipment in progress.' : 'No shipments yet.'} />
      </Card>
    </>
  )
}
export const Imports = () => <Shipments mode="imports" />
export const Trade = () => <Shipments mode="trade" />
export const Customs = () => <Shipments mode="customs" />
