/**
 * Receipt files in the browser.
 *
 *   const body = await prepareUpload(file)            // checks type & size, shrinks photos
 *   const stored = await uploadFile(body).unwrap()      // → { id, name, type, size }
 *   addExpense({ ..., attachments: [stored.id] })
 *
 *   await downloadFile(id, token)                       // open/save with the session token
 */
import { newRequestId } from '../baseQuery'
import { API_CONFIG_PROBLEM, API_URL, DOWNLOAD_TIMEOUT_MS, MAX_PHOTO_SIDE, MAX_UPLOAD_BYTES } from '../config'
import { apiBreaker, parseRetryAfter } from '../resilience/circuitBreaker'
import { sessionExpired } from '../session/authSlice'
import { store } from '../store'
import type { UploadBody, UploadType } from '../types'

const TYPES: readonly UploadType[] = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']

export class UploadRejected extends Error {}

/** Photos bigger than 1600 px are redrawn as JPEG (a phone photo of 5 MB becomes ~300 KB). */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size <= MAX_UPLOAD_BYTES / 3) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    return blob && blob.size < file.size ? blob : file
  } finally {
    bitmap.close()
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(blob)
  })
}

/** Ready-to-send body for POST /api/files. Throws UploadRejected with a message for people. */
export async function prepareUpload(file: File): Promise<UploadBody> {
  if (!TYPES.includes(file.type as UploadType)) {
    throw new UploadRejected('Only photos (JPEG, PNG, WebP, GIF) and PDF files can be attached.')
  }
  const blob = await shrinkPhoto(file)
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new UploadRejected(`The file is too big. The limit is ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`)
  }
  const type = (blob.type || file.type) as UploadType
  const name = type === 'image/jpeg' && file.type !== 'image/jpeg' ? file.name.replace(/\.\w+$/, '') + '.jpg' : file.name
  return { name, type, data: await toBase64(blob) }
}

/** Why a download failed, written for people; `requestId` finds it in the server logs. */
export class DownloadFailed extends Error {
  constructor(message: string, readonly status = 0, readonly requestId?: string) {
    super(message)
  }
}

/**
 * Downloads a stored file with the session token (the API needs it, so <a href> alone can't) and
 * hands it to the browser to open or save. Same safety rules as every other request: refused when
 * the server address is unsafe, offline or the server is resting; cancelled after 60 s.
 */
export async function downloadFile(id: string, token: string, filename?: string): Promise<void> {
  if (API_CONFIG_PROBLEM) throw new DownloadFailed(API_CONFIG_PROBLEM)
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new DownloadFailed('You are offline. Check your internet connection.')
  if (!apiBreaker.allowRequest()) throw new DownloadFailed('The server is busy or unreachable. Please try again in a moment.')

  const requestId = newRequestId()
  let res: Response
  try {
    res = await fetch(`${API_URL}/files/${encodeURIComponent(id)}/download`, {
      headers: { Authorization: `Bearer ${token}`, 'X-Request-Id': requestId },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      credentials: 'omit',
    })
  } catch (e) {
    apiBreaker.recordFailure()
    const timedOut = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new DownloadFailed(timedOut ? 'The download took too long. Please try again.' : 'Cannot reach the server. Check your internet connection.', 0, requestId)
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) apiBreaker.recordFailure()
  else apiBreaker.recordSuccess()
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; requestId?: string } | null
    const message = typeof body?.error === 'string' && body.error ? body.error : 'The file could not be downloaded.'
    // only end the session this download was made with – not one signed in since
    if (res.status === 401 && store.getState().auth.token === token) store.dispatch(sessionExpired(message))
    if (res.status === 429 || res.status === 503) {
      const wait = parseRetryAfter(res.headers.get('retry-after'))
      if (wait) apiBreaker.pauseFor(wait)
    }
    throw new DownloadFailed(message, res.status, body?.requestId ?? requestId)
  }
  let blob: Blob
  try {
    blob = await res.blob()
  } catch {
    throw new DownloadFailed('The download was interrupted. Please try again.', 0, requestId)
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  a.download = safeName(filename ?? decodeName(res.headers.get('Content-Disposition')))
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function decodeName(disposition: string | null): string {
  const raw = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1]
  if (!raw) return 'file'
  try {
    return decodeURIComponent(raw)
  } catch {
    return 'file'
  }
}

/** No folders, control characters or reserved names in a file name chosen by the server. */
function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 180)
  return clean || 'file'
}
