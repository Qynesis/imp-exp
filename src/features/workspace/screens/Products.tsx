import { useState } from 'react'
import { QueryState, useCan, useCanSee } from '@/core/backend'
import { useCategoriesRemoveMutation, useProductsRemoveMutation } from '@/core/backend/endpoints/more.api'
import {
  useArchiveProductMutation, useGetCategoriesQuery, useGetProductsQuery, useRestoreProductMutation,
} from '@/core/backend/endpoints/products.api'
import type { Category, Product, ProductKind } from '@/core/backend/types'
import { Button, Card, DataTable, Pill, useSheets, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Tabs } from '../kit'
import { LIST_SIZE, money, qty, useSearch } from '../format'
import { useAct } from '../forms/act'
import { AdjustStockSheet, CategorySheet, ProductSheet } from '../forms/stock'

type View = 'active' | 'low' | 'archived' | 'categories'

/** Products and stock (finished goods), or Raw materials (`kind="raw"`: raw materials and packaging). */
export function ProductList({ kind }: { kind: 'finished' | 'raw' }) {
  const page = kind === 'finished' ? 'products' : 'raw-materials'
  const canEdit = useCan(page, 'edit')
  const seeCost = useCanSee('cost')
  const sheets = useSheets()
  const act = useAct()
  const [view, setView] = useState<View>('active')
  const s = useSearch()
  const [archive] = useArchiveProductMutation()
  const [restore] = useRestoreProductMutation()
  const [remove] = useProductsRemoveMutation()
  const [removeCat] = useCategoriesRemoveMutation()
  const cats = useGetCategoriesQuery()
  const kinds: ProductKind[] = kind === 'finished' ? ['finished'] : ['raw', 'packaging']
  const list = useGetProductsQuery(
    { q: s.q, size: LIST_SIZE, archived: view === 'archived', lowStock: view === 'low' || undefined, ...(kind === 'finished' ? { kind: 'finished' } : {}) },
    { skip: view === 'categories' },
  )
  const rows = (list.data?.items ?? []).filter((p) => kinds.includes(p.kind))
  const catName = (id: string | null) => {
    const c = cats.data?.find((x) => x.id === id)
    if (!c) return '—'
    const parent = c.parentId ? cats.data?.find((x) => x.id === c.parentId) : undefined
    return parent ? `${parent.name} › ${c.name}` : c.name
  }

  const columns: Column<Product>[] = [
    { label: kind === 'finished' ? 'Product' : 'Material', render: (p) => <><b>{p.name}</b><small className="muted-line">{p.code}{p.pack ? ` · ${p.pack}` : ''}</small></>, primary: true, exportValue: (p) => p.name },
    { label: 'Category', render: (p) => catName(p.categoryId), exportValue: (p) => catName(p.categoryId) },
    ...(kind === 'raw' ? [{ label: 'Kind', render: (p: Product) => (p.kind === 'raw' ? 'Raw material' : 'Packaging') }] : []),
    { label: 'In warehouse', render: (p) => (p.lowAt > 0 && p.stock <= p.lowAt ? <Pill tone="warn">{qty(p.stock, p.unit)}</Pill> : qty(p.stock, p.unit)), align: 'right', exportValue: (p) => p.stock },
    ...(seeCost ? [{ label: 'Cost', render: (p: Product) => money(p.cost), align: 'right' as const, exportValue: (p: Product) => p.cost ?? '' }] : []),
    ...(kind === 'finished' ? [{ label: 'Dealer price', render: (p: Product) => money(p.price), align: 'right' as const, exportValue: (p: Product) => p.price }] : []),
    { label: 'Barcode', render: (p) => p.barcode || '—' },
    ...(canEdit ? [{
      label: '', exportValue: () => '',
      render: (p: Product) => (
        <div className="ws-row-actions">
          {!p.archived && <Button size="sm" variant="secondary" onClick={() => sheets.open(ProductSheet, { product: p })}>Edit</Button>}
          {!p.archived && <Button size="sm" variant="secondary" onClick={() => sheets.open(AdjustStockSheet, { product: p })}>Adjust</Button>}
          {p.archived
            ? <Button size="sm" variant="secondary" onClick={() => act(() => restore(p.id), `${p.name} restored`)}>Restore</Button>
            : <Button size="sm" variant="ghost" onClick={() => act(() => archive(p.id), `${p.name} archived`, { title: `Archive ${p.name}?`, message: 'It stays in old records but is no longer offered.', confirmLabel: 'Archive' })}>Archive</Button>}
          <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${p.name}`}
            onClick={() => act(() => remove({ id: p.id }), `${p.name} deleted`, { title: `Delete ${p.name}?`, message: 'Only a product never used in any record can be deleted. Otherwise archive it.', confirmLabel: 'Delete', destructive: true })} />
        </div>
      ),
    }] : []),
  ]
  const catColumns: Column<Category>[] = [
    { label: 'Category', render: (c) => catName(c.id), primary: true },
    ...(canEdit ? [{
      label: '', exportValue: () => '',
      render: (c: Category) => (
        <div className="ws-row-actions">
          <Button size="sm" variant="secondary" onClick={() => sheets.open(CategorySheet, { category: c })}>Edit</Button>
          <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${c.name}`}
            onClick={() => act(() => removeCat({ id: c.id }), `${c.name} deleted`, { title: `Delete ${c.name}?`, message: 'Only an empty category can be deleted.', confirmLabel: 'Delete', destructive: true })} />
        </div>
      ),
    }] : []),
  ]

  return (
    <>
      <PageHead
        title={kind === 'finished' ? 'Products and stock' : 'Raw materials'}
        sub={kind === 'finished' ? 'Finished goods we sell: stock, cost and dealer price.' : 'Materials and packaging that reach us by import, from local suppliers or from factories.'}
        action={canEdit && (
          <div className="ws-row-actions">
            <Button variant="secondary" icon="plus" onClick={() => sheets.open(CategorySheet, {})}>Add category</Button>
            <Button icon="plus" onClick={() => sheets.open(ProductSheet, { kind: kind === 'finished' ? 'finished' : 'raw' })}>{kind === 'finished' ? 'Add product' : 'Add raw material'}</Button>
          </div>
        )}
      />
      <Tabs label="View" value={view} onChange={setView} options={[
        { value: 'active', label: 'All' }, { value: 'low', label: 'Low stock' }, { value: 'archived', label: 'Archived' }, { value: 'categories', label: 'Categories' },
      ]} />
      <Card>
        {view === 'categories' ? (
          <QueryState query={cats}>{(c) => <DataTable columns={catColumns} rows={c} exportName="categories" empty="No categories yet." />}</QueryState>
        ) : (
          <>
            <div className="ws-bar" style={{ paddingTop: 16 }}>
              <input className="in" type="search" placeholder="Search name, code or barcode" aria-label="Search" value={s.text} onChange={(e) => s.setText(e.target.value)} />
            </div>
            <QueryState query={list}>
              {() => <DataTable columns={columns} rows={rows} exportName={page} empty={s.q ? 'Nothing matches the search.' : view === 'low' ? 'Nothing is low on stock.' : 'Nothing here yet.'} />}
            </QueryState>
          </>
        )}
      </Card>
    </>
  )
}

export default function Products() {
  return <ProductList kind="finished" />
}
