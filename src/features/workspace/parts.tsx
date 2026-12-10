/** Small pieces every workspace screen shares. */
import type { ReactNode } from 'react'

export function PageHead({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {action}
    </div>
  )
}

export function FormMsg({ error, done }: { error: string; done?: string }) {
  if (error) return <p className="ws-msg err" role="alert">{error}</p>
  if (done) return <p className="ws-msg ok" role="status">{done}</p>
  return null
}
