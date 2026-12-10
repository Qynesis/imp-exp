/**
 * Every delete in the app asks first ("Delete …?" with Delete and Cancel) before anything is sent.
 * Finds each call of an action that sends DELETE (src/core/books/commands.ts) and each call('DELETE', …),
 * and fails when no confirm(…) comes shortly before it in the same file.
 *   npm run test:deletes
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const commands = readFileSync(path.join(ROOT, 'src/core/books/commands.ts'), 'utf8')

// actions whose request is a DELETE (any branch); saveCompany only deletes the logo when it is emptied
const deleting: string[] = []
for (const m of commands.matchAll(/^ {2}(\w+): /gm)) {
  const rest = commands.slice(m.index! + m[0].length)
  const end = /^ {2}\w+: |^}/m.exec(rest)
  if (/method: 'DELETE'/.test(rest.slice(0, end ? end.index : 3000))) deleting.push(m[1])
}
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? (f === 'workspace' ? [] : files(p)) : /\.tsx$/.test(f) ? [p] : [] })

/** A call that deletes, and how to see it is one (the logo: only `logo: ''`). */
const isDelete = (line: string) =>
  /\bcall(?:<[^>]*>)?\(\s*'DELETE'/.test(line) ||
  deleting.some((n) => n !== 'saveCompany' && new RegExp(`\\bact\\(\\s*'${n}'`).test(line)) ||
  /act\(\s*'saveCompany',\s*\{\s*logo:\s*''/.test(line)

let ok = 0
const missing: string[] = []
for (const file of files(path.join(ROOT, 'src'))) {
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (!isDelete(line)) return
    const before = lines.slice(Math.max(0, i - 25), i + 1).join('\n')
    if (/\bconfirm\(/.test(before)) ok++
    else missing.push(`${path.relative(ROOT, file)}:${i + 1}  ${line.trim().slice(0, 120)}`)
  })
}
for (const m of missing) console.log('NO "Delete?" QUESTION  ' + m)
console.log(`${ok} deletes ask first, ${missing.length} do not`)
if (missing.length) process.exit(1)
