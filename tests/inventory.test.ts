import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWarehouse, inventory } from '../src/warehouse/inventory.ts'
import { maxQuantity } from '../src/catalog.ts'

const item = { color: 'Red', size: 'Large', priceCents: 1250, quantity: 3 } as const

test('merge retains id, prevents stale writes, and never wraps stock', t => {
  const db = openWarehouse(':memory:')
  t.after(() => db.close())
  const store = inventory(db)
  const first = store.add(item)
  const second = store.add({ ...item, quantity: 7 })
  assert.equal(second.id, first.id)
  assert.equal(second.quantity, 10)
  assert.throws(() => store.update(first.id, { quantity: 1 }, first.version), { status: 412 })
  assert.throws(() => store.remove(first.id, first.version), { status: 412 })
  assert.throws(() => store.add({ ...item, quantity: maxQuantity }), { code: 'stock_limit' })
  assert.deepEqual(store.list(), [second])
})

test('select cheapest sufficient lot and keep deleted records out of both queries', t => {
  const db = openWarehouse(':memory:')
  t.after(() => db.close())
  const store = inventory(db)
  const cheap = store.add(item)
  const premium = store.add({ ...item, quantity: 9, priceCents: 1500 })
  assert.equal(store.bestOffer(item).id, cheap.id)
  assert.equal(store.bestOffer({ ...item, quantity: 4 }).id, premium.id)
  assert.throws(() => store.bestOffer({ ...item, quantity: 10 }), { status: 409 })
  assert.throws(() => store.update(premium.id, { priceCents: 1250 }), { code: 'price_conflict' })
  assert.deepEqual(store.list(), [premium, cheap])
  store.remove(cheap.id)
  assert.deepEqual(store.list(), [premium])
  assert.equal(store.bestOffer(item).id, premium.id)
  const restored = store.add(item)
  assert.notEqual(restored.id, cheap.id)
  assert.equal(restored.quantity, item.quantity)
  assert.equal(db.prepare('SELECT deleted FROM ducks WHERE id=?').get(cheap.id)?.deleted, 1)
})
