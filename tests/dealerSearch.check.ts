import assert from 'node:assert/strict'
import type { Dealer } from '../shared/domain/types'
import { indexDealer, searchDealers } from '../src/features/dealers/dealerSearch'

const dealers = [
  { name: 'Foysal Sahriar', area: 'Khulna', phone: '+880 1712-345678', owner: 'Salim Ahmed', address: 'Station Road' },
  { name: 'Faysal', area: 'Dhaka', phone: '01712345679' },
  { name: 'মিরাজ ট্রেডার্স', area: 'রাজবাড়ী', phone: '০১৮১২৩৪৫৬৭৮' },
  { name: 'Other' },
] as Dealer[]
const index = dealers.map(indexDealer)
const find = (q: string) => searchDealers(index, q)
assert.deepEqual(find('').map((r) => r.dealer), dealers)
for (const q of ['KHULNA', 'Salim', 'station road', '01712345678', '০১৭১২৩৪৫৬৭৮', 'Foysal khulna', '345678']) {
  assert.equal(find(q)[0].dealer.name, dealers[0].name)
  assert.equal(find(q)[0].approximate, false)
}
for (const q of ['Khulan', 'Foysl Sahriar', 'Khlna', '01712354678']) assert.equal(find(q)[0].approximate, true)
assert.equal(find('Faysal')[0].dealer.name, 'Faysal')
assert.equal(find('01712345679')[0].dealer.name, 'Faysal')
assert.equal(find('01712345679')[1].approximate, true)
assert.equal(find('+8801812345678')[0].dealer.name, dealers[2].name)
assert.equal(find('মিরাজ')[0].dealer.name, dealers[2].name)
assert.equal(find('99999999999').length, 0)
assert.equal(find('unrelated').length, 0)
assert.equal(find('Foys')[0].approximate, false)
assert.equal(find('Fyos')[0].approximate, true)
assert.equal(find('01712354')[0].approximate, true)
assert.equal(find('Khulna 01712-345678')[0].approximate, false)
assert.equal(find('Salim 01712-345679')[0].approximate, true)
assert.equal(find('0171234 Dhaka')[0].dealer.name, 'Faysal')
assert.equal(find('   ').length, dealers.length)
assert.equal(find('???').length, 0)
