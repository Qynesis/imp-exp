/** Products, categories and stock: the sheets behind Products and stock / Raw materials. */
import { useNewBarcodeMutation } from '@/core/backend/endpoints/barcode.api'
import { useCategoriesUpdateMutation } from '@/core/backend/endpoints/more.api'
import {
  useAdjustStockMutation, useCreateCategoryMutation, useCreateProductMutation, useGetCategoriesQuery, useUpdateProductMutation,
} from '@/core/backend/endpoints/products.api'
import { useCanSee } from '@/core/backend'
import type { Category, Product, ProductKind, ProductSource } from '@/core/backend/types'
import { Field, FormSheet, useForm, useToast } from '@/ui'
import { num, opt, save, today } from './save'

const UNITS = ['pcs', 'cartons', 'boxes', 'jars', 'pouches', 'bottles', 'kg', 'g', 'litres', 'ml', 'metres', 'dozen', 'bags', 'rolls', 'sets']
const SOURCES: { id: ProductSource; label: string }[] = [
  { id: 'supplier', label: 'Local supplier' }, { id: 'import', label: 'Imported (LC)' }, { id: 'factory', label: 'Made at a factory' }, { id: 'workshop', label: 'Our own workshop' },
]

/** Categories as "Parent › Child" options, top levels first. */
export function CategoryOptions({ cats, exclude }: { cats: Category[]; exclude?: string }) {
  const tops = cats.filter((c) => !c.parentId && c.id !== exclude)
  return (
    <>
      {tops.flatMap((t) => [
        <option key={t.id} value={t.id}>{t.name}</option>,
        ...cats.filter((c) => c.parentId === t.id && c.id !== exclude).map((c) => <option key={c.id} value={c.id}>{t.name} › {c.name}</option>),
      ])}
    </>
  )
}

/** Add or edit a product or raw material. Opening stock is recorded as a stock adjustment. */
export function ProductSheet({ product, kind = 'finished' }: { product?: Product; kind?: ProductKind }) {
  const seeCost = useCanSee('cost')
  const toast = useToast()
  const cats = useGetCategoriesQuery()
  const [create] = useCreateProductMutation()
  const [update] = useUpdateProductMutation()
  const [adjust] = useAdjustStockMutation()
  const [newBarcode, nb] = useNewBarcodeMutation()
  const p = product
  const [v, set, bind, numBind] = useForm({
    name: p?.name ?? '', code: p?.code ?? '', barcode: p?.barcode ?? '', perCarton: p?.perCarton ? String(p.perCarton) : '',
    categoryId: p?.categoryId ?? '', kind: (p?.kind ?? kind) as ProductKind, unit: p?.unit ?? (kind === 'finished' ? 'cartons' : 'kg'),
    cost: p?.cost !== undefined ? String(p.cost) : '', price: p ? String(p.price) : '', opening: '', lowAt: p?.lowAt ? String(p.lowAt) : '',
    pack: p?.pack ?? '', sources: (p?.sources ?? []) as ProductSource[],
  })
  const toggle = (s: ProductSource) => set('sources', v.sources.includes(s) ? v.sources.filter((x) => x !== s) : [...v.sources, s])

  const submit = async () => {
    if (!v.name.trim()) return 'Enter the name.'
    if (!v.unit.trim()) return 'Choose the unit.'
    const body = {
      name: v.name.trim(), code: opt(v.code), barcode: v.barcode.trim() || null, perCarton: num(v.perCarton) ?? null,
      categoryId: v.categoryId || null, kind: v.kind, unit: v.unit.trim(), pack: v.pack.trim(),
      ...(seeCost && num(v.cost) !== undefined ? { cost: num(v.cost) } : {}),
      price: num(v.price) ?? 0, lowAt: num(v.lowAt) ?? 0, sources: v.sources,
    }
    if (p) return save(update({ id: p.id, body }), () => toast(`${body.name} saved`))
    return save(async () => {
      const made = await create(body).unwrap()
      const opening = num(v.opening)
      if (opening) await adjust({ productId: made.id, qty: opening, reason: 'Opening stock', date: today() }).unwrap()
      toast(`${made.name} added`)
    })
  }

  const what = v.kind === 'finished' ? 'product' : 'material'
  return (
    <FormSheet crumb={v.kind === 'finished' ? 'Products and stock' : 'Raw materials'} title={p ? `Edit ${p.name}` : `Add ${v.kind === 'finished' ? 'product' : 'raw material'}`}
      submit={`Save ${what}`} onSubmit={submit} wide>
      <div className="form-grid">
        <Field label="Name"><input {...bind('name')} placeholder="e.g. Mustard oil 1 L" required /></Field>
        <Field label="Code" hint="Leave empty to number it automatically"><input {...bind('code')} placeholder="e.g. MO-1L" /></Field>
        <Field label="Barcode" hint={<>Scanned at receiving, delivery and returns. Empty: the code is used. <button type="button" className="link" disabled={nb.isLoading}
          onClick={async () => { try { set('barcode', (await newBarcode().unwrap()).barcode) } catch { /* the field stays as it was */ } }}>Make a new barcode</button></>}>
          <input {...bind('barcode')} placeholder="Scan the pack's barcode, or make one" />
        </Field>
        <Field label={`${v.unit || 'Units'} per carton`} hint="For carton labels: one scan counts the whole carton"><input {...numBind('perCarton')} placeholder="e.g. 24" /></Field>
        <Field label="Category">
          <select {...bind('categoryId')}><option value="">None</option><CategoryOptions cats={cats.data ?? []} /></select>
        </Field>
        <Field label="Kind">
          <select {...bind('kind')}><option value="finished">Finished goods</option><option value="raw">Raw material</option><option value="packaging">Packaging</option></select>
        </Field>
        <Field label="Unit">
          <select {...bind('unit')}>{[...new Set([v.unit, ...UNITS])].filter(Boolean).map((u) => <option key={u}>{u}</option>)}</select>
        </Field>
        {seeCost && <Field label="Cost per unit (Tk)"><input {...numBind('cost')} placeholder="0" /></Field>}
        {v.kind === 'finished' && <Field label="Dealer price (Tk)"><input {...numBind('price')} placeholder="0" /></Field>}
        {!p && <Field label="Opening stock" hint="What you hold today; saved as a stock adjustment"><input {...numBind('opening')} placeholder="0" /></Field>}
        <Field label="Low stock alert at"><input {...numBind('lowAt')} placeholder="e.g. 10" /></Field>
        <Field label="Pack note" wide><input {...bind('pack')} placeholder="e.g. carton of 60 boxes" /></Field>
        <Field label="Comes from" wide hint="Pick every way you get it. Purchases, imports and factory orders also fill this in by themselves.">
          <div className="chips">{SOURCES.map((s) => (
            <button type="button" key={s.id} className={`chip${v.sources.includes(s.id) ? ' on' : ''}`} aria-pressed={v.sources.includes(s.id)} onClick={() => toggle(s.id)}>{s.label}</button>
          ))}</div>
        </Field>
      </div>
    </FormSheet>
  )
}

/** Add or rename a category; pick a parent to make it a sub category. */
export function CategorySheet({ category }: { category?: Category }) {
  const toast = useToast()
  const cats = useGetCategoriesQuery()
  const [create] = useCreateCategoryMutation()
  const [update] = useCategoriesUpdateMutation()
  const [v, , bind] = useForm({ name: category?.name ?? '', parentId: category?.parentId ?? '' })
  const submit = async () => {
    if (!v.name.trim()) return 'Enter the category name.'
    const body = { name: v.name.trim(), parentId: v.parentId || null }
    return category
      ? save(update({ id: category.id, body }), () => toast('Category saved'))
      : save(create(body), () => toast(`${body.name} added`))
  }
  const tops = (cats.data ?? []).filter((c) => !c.parentId && c.id !== category?.id)
  return (
    <FormSheet crumb="Products and stock" title={category ? `Edit ${category.name}` : 'Add category'} note="Pick a parent to make this a sub category." submit="Save category" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Category name"><input {...bind('name')} placeholder="e.g. Detergent" required /></Field>
        <Field label="Parent category">
          <select {...bind('parentId')}><option value="">None (top level)</option>{tops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Field>
      </div>
    </FormSheet>
  )
}

/** + or − stock with a reason (counted, damaged, found…). It may go below zero: the server warns. */
export function AdjustStockSheet({ product }: { product: Product }) {
  const toast = useToast()
  const [adjust] = useAdjustStockMutation()
  const [v, , bind, numBind] = useForm({ qty: '', reason: 'Counted', note: '', date: today() })
  const submit = async () => {
    const q = num(v.qty)
    if (!q) return 'Enter how much to add (or take away with a minus).'
    return save(async () => {
      const r = await adjust({ productId: product.id, qty: q, reason: v.reason, note: opt(v.note), date: v.date }).unwrap()
      toast(r.warning ? `Saved. ${r.warning}` : `${product.name}: stock now ${r.stock} ${product.unit}`)
    })
  }
  return (
    <FormSheet crumb={product.name} title="Adjust stock" note={`Now ${product.stock} ${product.unit}. Use a minus for less, e.g. -5.`} submit="Save" onSubmit={submit}>
      <div className="form-grid">
        <Field label={`Change (${product.unit})`}><input {...numBind('qty')} placeholder="e.g. 10 or -5" required /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Reason">
          <select {...bind('reason')}>{['Counted', 'Damaged', 'Expired', 'Found', 'Lost', 'Sample given', 'Opening stock', 'Other'].map((r) => <option key={r}>{r}</option>)}</select>
        </Field>
        <Field label="Note"><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}
