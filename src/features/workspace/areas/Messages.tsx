import { useGetMessagesQuery } from '@/core/backend/endpoints/logistics.api'
import type { MessageLog } from '@/core/backend/business.types'
import { Card, type Column } from '@/ui'
import { PageHead } from '../parts'
import { ServerTable, Status } from '../kit'
import { day, LIST_SIZE } from '../format'

const cols: Column<MessageLog>[] = [
  { label: 'Date', render: (m) => day(m.date), primary: true },
  { label: 'To', render: (m) => m.dealer?.name ?? m.name ?? m.to },
  { label: 'Number', render: (m) => m.to },
  { label: 'Kind', render: (m) => m.kind },
  { label: 'By', render: (m) => (m.channel === 'whatsapp' ? 'WhatsApp' : 'SMS') },
  { label: 'About', render: (m) => m.ref ?? '—' },
  { label: 'Message', render: (m) => (m.text.length > 90 ? m.text.slice(0, 90) + '…' : m.text), exportValue: (m) => m.text },
  { label: 'Status', render: (m) => <span title={m.error ?? undefined}><Status value={m.status} /></span> },
]

export default function Messages() {
  const list = useGetMessagesQuery({ size: LIST_SIZE })
  return (
    <>
      <PageHead title="Messages" sub="SMS and WhatsApp messages sent to dealers and others." />
      <Card><ServerTable query={list} columns={cols} exportName="messages" empty="No messages sent yet." /></Card>
    </>
  )
}
