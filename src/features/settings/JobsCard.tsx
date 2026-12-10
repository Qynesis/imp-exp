/**
 * Company → Background work (admins): what the server does by itself – ask couriers for parcel
 * updates, check stock against its history, clear old sign-ins, send due reminders – with when each
 * last ran and runs next, and "Run now" (GET /jobs, POST /jobs/:name/run). Jobs are switched on in
 * the server's settings (JOBS_ENABLED; reminders also JOB_REMINDERS); off, "Run now" still works.
 */
import { useState } from 'react'
import { errorMessage, useSession } from '@/core/backend'
import { useJobsListQuery, useJobsRunMutation } from '@/core/backend/endpoints/more.api'
import { Button, Card, DataTable, Pill, useToast } from '@/ui'
import { when } from './accounts'

interface Job {
  name: string
  what: string
  schedule: string
  enabled: boolean
  running: boolean
  lastRun: { startedAt: string; ms: number; ok: boolean; result?: unknown; error?: string } | null
  next: string | null
}

/** A job's result in a few words, e.g. "checked 12, 3 changed". */
const outcome = (r: unknown): string =>
  r && typeof r === 'object' ? Object.entries(r).filter(([, v]) => typeof v !== 'object').map(([k, v]) => `${k} ${v}`).join(' · ') : ''

export function JobsCard() {
  const { isAdmin } = useSession()
  const toast = useToast()
  const list = useJobsListQuery(undefined, { skip: !isAdmin, pollingInterval: 60_000 })
  const [run] = useJobsRunMutation()
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  if (!isAdmin) return null
  // older servers have no jobs: say nothing rather than show an error
  if (list.error && (list.error as { status?: number }).status === 404) return null
  const jobs = ((list.data as { items?: Job[] } | undefined)?.items ?? [])
  const runNow = async (j: Job) => {
    setErr('')
    setBusy(j.name)
    try {
      const r = (await run({ name: j.name }).unwrap()) as Job
      toast(r.lastRun?.ok === false ? `${j.what}: ${r.lastRun.error ?? 'failed'}` : `${j.what}: done${outcome(r.lastRun?.result) ? ` (${outcome(r.lastRun?.result)})` : ''}`)
      void list.refetch()
    } catch (e) {
      setErr(errorMessage(e, 'That job could not run.'))
    } finally {
      setBusy('')
    }
  }
  return (
    <Card title="Background work" sub="What the server does by itself, and when. Run any of it now if you need it sooner.">
      <div className="card-body pt0">
        {err && <div className="err" role="alert">{err}</div>}
        {list.error ? <div className="err" role="alert">{errorMessage(list.error, 'The background work could not be loaded.')}</div> : (
          <DataTable rows={jobs} rowKey={(j) => j.name} empty={list.isLoading ? 'Loading…' : 'Nothing runs by itself on this server.'} columns={[
            { label: 'Job', primary: true, render: (j) => <span className="two-line"><b>{j.what}</b><small>{j.schedule}</small></span> },
            { label: 'Status', render: (j) => (j.running ? <Pill tone="info">Running</Pill> : j.enabled ? <Pill tone="good">On</Pill> : <Pill tone="neutral">Off</Pill>) },
            { label: 'Last run', render: (j) => (j.lastRun ? <span className="two-line"><span>{when(j.lastRun.startedAt)}</span><small className={j.lastRun.ok ? 't-muted' : 't-warn'}>{j.lastRun.ok ? outcome(j.lastRun.result) || 'done' : j.lastRun.error}</small></span> : <span className="t-muted">Not yet</span>) },
            { label: 'Next', render: (j) => (j.next ? when(j.next) : '—') },
            { label: '', align: 'right', render: (j) => <Button size="sm" variant="secondary" icon="restore" loading={busy === j.name} disabled={!!busy || j.running} onClick={() => void runNow(j)}>Run now</Button> },
          ]} />
        )}
      </div>
    </Card>
  )
}
