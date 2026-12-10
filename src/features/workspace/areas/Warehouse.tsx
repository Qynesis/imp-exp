import { useState } from 'react'
import { useCan, useCanSee } from '@/core/backend'
import { useGetFactoryOrdersQuery } from '@/core/backend/endpoints/factory.api'
import { useGetSiteStockQuery, useGetToReceiveQuery, useGetWarehousesQuery } from '@/core/backend/endpoints/purchasing.api'
import type { FactoryOrder, Purchase, SiteStockRow, WarehouseSite } from '@/core/backend/business.types'
import { Button, Card, Pill, useSheets, type Column } from '@/ui'
import { PurchaseSheet, ReceiveFactorySheet, ReceivePurchaseSheet, WarehouseSheet } from '../forms/buying'
import { PageHead } from '../parts'
import { ArrayTable, SearchBar, ServerTable, Tabs } from '../kit'
import { LIST_SIZE, money, qty, useSearch } from '../format'
import { purchaseCols } from './columns'

type View = 'stock' | 'sites' | 'receive' | 'factory'

export default function Warehouse() {
  const [view, setView] = useState<View>('receive')
  const seeCost = useCanSee('cost')
  const canReceive = useCan('warehouse', 'edit')
  const sheets = useSheets()
  const factoryDue = useGetFactoryOrdersQuery({ open: true, size: LIST_SIZE }, { skip: view !== 'factory' })
  const s = useSearch()
  const stock = useGetSiteStockQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'stock' })
  const sites = useGetWarehousesQuery(undefined, { skip: view !== 'sites' })
  const receive = useGetToReceiveQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'receive' })

  const siteList = stock.data?.sites ?? []
  const stockCols: Column<SiteStockRow>[] = [
    { label: 'Code', render: (p) => p.code },
    { label: 'Product', render: (p) => p.name, primary: true },
    ...siteList.map((site) => ({ label: site.label, render: (p: SiteStockRow) => qty(p.bySite[site.id] ?? 0), align: 'right' as const })),
    { label: 'Total', render: (p) => (p.lowAt > 0 && p.stock <= p.lowAt ? <Pill tone="warn">{qty(p.stock, p.unit)}</Pill> : qty(p.stock, p.unit)), align: 'right', exportValue: (p) => p.stock },
    ...(seeCost ? [{ label: 'Value', render: (p: SiteStockRow) => money(p.value), align: 'right' as const }] : []),
  ]
  const siteCols: Column<WarehouseSite>[] = [
    { label: 'Warehouse', render: (w) => (w.main ? <>{w.label} <Pill tone="info">Main</Pill></> : w.label), primary: true, exportValue: (w) => w.label },
    { label: 'Products', render: (w) => w.items, align: 'right' },
    { label: 'Units', render: (w) => qty(w.units), align: 'right' },
    ...(seeCost ? [{ label: 'Value', render: (w: WarehouseSite) => money(w.value), align: 'right' as const }] : []),
  ]
  const receiveCols: Column<Purchase>[] = [
    ...purchaseCols,
    ...(canReceive ? [{ label: '', exportValue: () => '', render: (p: Purchase) => <Button size="sm" variant="secondary" onClick={() => sheets.open(ReceivePurchaseSheet, { purchase: p })}>Receive</Button> }] : []),
  ]
  const factoryCols: Column<FactoryOrder>[] = [
    { label: 'Order', render: (o) => <><b>{o.no} · {o.product.name}</b><small className="muted-line">{o.factory.name}</small></>, primary: true, exportValue: (o) => o.no },
    { label: 'Still due', render: (o) => qty(o.calc.pending, o.product.unit), align: 'right', exportValue: (o) => o.calc.pending },
    { label: 'Received', render: (o) => `${qty(o.calc.received)} of ${qty(o.qty)}` },
    { label: 'Expected', render: (o) => o.expected ?? '—' },
    ...(canReceive ? [{ label: '', exportValue: () => '', render: (o: FactoryOrder) => <Button size="sm" variant="secondary" onClick={() => sheets.open(ReceiveFactorySheet, { order: o })}>Receive</Button> }] : []),
  ]
  return (
    <>
      <PageHead title="Warehouse" sub="Goods coming in from suppliers, factories and imports, and where each is kept."
        action={canReceive && (
          <div className="ws-row-actions">
            <Button variant="secondary" icon="factory" onClick={() => setView('factory')}>Receive from factory</Button>
            <Button icon="cart" onClick={() => sheets.open(PurchaseSheet, {})}>Receive from supplier</Button>
          </div>
        )} />
      <Tabs label="View" value={view} onChange={setView} options={[
        { value: 'receive', label: 'Supplier goods to receive' }, { value: 'factory', label: 'Factory goods due' }, { value: 'stock', label: 'Stock by warehouse' }, { value: 'sites', label: 'Warehouses' },
      ]} />
      <Card>
        {(view === 'stock' || view === 'receive') && <SearchBar value={s.text} onChange={s.setText} placeholder="Search product, bill or supplier" />}
        {view === 'stock' && <ServerTable query={stock} columns={stockCols} exportName="stock-by-place" empty="No products yet." searching={!!s.q} />}
        {view === 'sites' && <>
          {canReceive && <div className="ws-bar" style={{ paddingTop: 16 }}><Button icon="plus" onClick={() => sheets.open(WarehouseSheet, {})}>Add warehouse</Button></div>}
          <ArrayTable query={sites} columns={siteCols} exportName="warehouses" empty="No warehouse added yet. Add your godown to see stock in each one." />
        </>}
        {view === 'receive' && <ServerTable query={receive} columns={receiveCols} exportName="to-receive" empty="Nothing waiting to arrive." searching={!!s.q} />}
        {view === 'factory' && <ServerTable query={factoryDue} columns={factoryCols} exportName="factory-goods-due" empty="No factory goods are due." />}
      </Card>
    </>
  )
}
