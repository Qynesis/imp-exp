import type { Dealer } from '@shared/domain'

const normalize = (text = '') => text.normalize('NFKC').toLowerCase()
  .replace(/[০-৯]/g, (n) => String(n.charCodeAt(0) - 0x09e6))
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

export function indexDealer(dealer: Dealer) {
  const fields = [dealer.name, dealer.owner, dealer.area, dealer.address].map(normalize).filter(Boolean)
  const digits = normalize(dealer.phone).replace(/\D/g, '')
  const local = digits.replace(/^880(?=1\d{9}$)/, '0')
  const phones = /^01\d{9}$/.test(local) ? [local, '88' + local] : local ? [local] : []
  return { dealer, fields, phones, words: fields.flatMap((field) => field.split(' ')) }
}

// Bounded edit distance with adjacent key swaps treated as one typo.
function near(a: string, word: string, limit: number) {
  if (a.length > word.length + limit || a.length > 64) return false
  // When still typing, compare with the start of a longer word or phone number.
  const b = word.slice(0, a.length + limit)
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], before[j - 2] + 1)
      best = Math.min(best, row[j])
    }
    if (best > limit) return false
    before = prev
    prev = row
  }
  return prev[b.length] <= limit || (a.length >= 4 && prev[a.length] <= limit)
}

export function searchDealers(index: ReturnType<typeof indexDealer>[], query: string) {
  const q = normalize(query)
  if (!q && query.trim()) return []
  if (!q) return index.map(({ dealer }) => ({ dealer, approximate: false }))
  const numeric = /^[\d ]+$/.test(q)
  const term = numeric ? q.replaceAll(' ', '') : q
  const parts = term.replace(/\d+(?: +\d+)+/g, (digits) => digits.replaceAll(' ', '')).split(' ')
  return index.flatMap(({ dealer, fields, phones, words }) => {
    const values = numeric ? phones : fields
    let rank = values.includes(term) ? 0 : values.some((v) => v.startsWith(term)) ? 1 : values.some((v) => v.includes(term)) ? 2 : 3
    if (rank === 3) {
      if (numeric) {
        if (term.length < 7 || !phones.some((phone) => near(term, phone, 1))) return []
        rank = 4
      } else {
        for (const part of parts) {
          if (words.some((word) => word.includes(part)) || (/^\d+$/.test(part) && phones.some((phone) => phone.includes(part)))) continue
          if (/^\d+$/.test(part)) {
            if (part.length < 7 || !phones.some((phone) => near(part, phone, 1))) return []
          } else if (part.length < 3 || !words.some((word) => near(part, word, part.length >= 7 ? 2 : 1))) return []
          rank = 4
        }
      }
    }
    return [{ dealer, rank, approximate: rank === 4 }]
  }).sort((a, b) => a.rank - b.rank)
}
