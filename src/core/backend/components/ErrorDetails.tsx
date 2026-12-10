/**
 * An API error for people: the message, field problems, and – for support – the request id with a
 * copy button. Support pastes the id into the server logs and finds the exact request.
 *
 *   {error && <ErrorDetails error={error} />}
 */
import { useState } from 'react'
import { errorMessage, isApiError } from '../errors'
import './backend.css'

export function ErrorDetails({ error, title }: { error: unknown; title?: string }) {
  const [copied, setCopied] = useState(false)
  if (!error) return null
  const api = isApiError(error) ? error : null
  const id = api?.requestId
  const copy = async () => {
    if (!id) return
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the id is still visible to select */
    }
  }
  return (
    <div className="api-error" role="alert">
      {title && <b>{title}</b>}
      <p>{errorMessage(error)}</p>
      {!!api?.issues?.length && (
        <ul>
          {api.issues.map((i) => (
            <li key={i.path + i.message}>{i.path ? `${i.path}: ` : ''}{i.message}</li>
          ))}
        </ul>
      )}
      {id && (
        <p className="api-error-id">
          Reference <code>{id}</code>
          <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </p>
      )}
    </div>
  )
}
