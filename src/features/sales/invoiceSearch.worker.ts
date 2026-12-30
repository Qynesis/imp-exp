import { matchPattern } from './invoiceSearch'

self.onmessage = ({ data }: MessageEvent<{ pattern: string; fields: string[][] }>) => {
  try {
    self.postMessage({ matches: matchPattern(data.pattern, data.fields) })
  } catch {
    self.postMessage({ error: 'Invalid regular expression. Check brackets and escapes.' })
  }
}
