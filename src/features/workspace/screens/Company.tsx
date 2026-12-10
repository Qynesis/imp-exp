import { useEffect, type FormEvent } from 'react'
import { QueryState } from '@/core/backend'
import { useGetCompanyQuery, useUpdateCompanyMutation } from '@/core/backend/endpoints/company.api'
import type { Company as CompanyT } from '@/core/backend/types'
import { Button, Card, Field, useForm } from '@/ui'
import { FormMsg, PageHead } from '../parts'
import { useAction } from '../helpers'

function CompanyForm({ co }: { co: CompanyT }) {
  const pick = () => ({ name: co.name, tagline: co.tagline, phone: co.phone, address: co.address, invoicePrefix: co.invoicePrefix, invoiceNote: co.invoiceNote })
  const [v, set, bind] = useForm(pick)
  const [update] = useUpdateCompanyMutation()
  const a = useAction()
  // someone else saved: show their version
  useEffect(() => {
    for (const [k, val] of Object.entries(pick())) set(k as keyof ReturnType<typeof pick>, val)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the server copy changes
  }, [co.updatedAt])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!v.name.trim()) return a.setError('The company needs a name.')
    await a.run(() => update(v).unwrap(), 'Saved.')
  }
  return (
    <form className="ws-form" style={{ paddingTop: 16 }} onSubmit={(e) => void submit(e)}>
      <div className="form-grid">
        <Field label="Company name"><input {...bind('name')} /></Field>
        <Field label="Tagline"><input {...bind('tagline')} /></Field>
        <Field label="Phone"><input {...bind('phone')} /></Field>
        <Field label="Invoice number prefix"><input {...bind('invoicePrefix')} /></Field>
        <Field label="Address" wide><input {...bind('address')} /></Field>
        <Field label="Note printed on invoices" wide><input {...bind('invoiceNote')} /></Field>
      </div>
      <FormMsg error={a.error} done={a.done} />
      <div className="actions"><Button type="submit" loading={a.busy} icon="check">Save</Button></div>
    </form>
  )
}

export default function Company() {
  const co = useGetCompanyQuery()
  return (
    <>
      <PageHead title="Company" sub="Name and details shown on invoices and documents." />
      <Card>
        <QueryState query={co}>{(d) => <CompanyForm co={d} />}</QueryState>
      </Card>
    </>
  )
}
