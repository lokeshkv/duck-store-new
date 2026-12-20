import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers/listen.ts'
import type { RowDataPacket } from 'mysql2/promise'
import { maxQuantity } from '../src/catalog.ts'

const item = { color: 'Red', size: 'Large', priceCents: 1250, quantity: 3 } as const

test('merge retains id, prevents stale writes, and never wraps stock', async t => {
  const { store, close } = await fixture()
  t.after(close)
  const first = await store.add(item)
  const second = await store.add({ ...item, quantity: 7 })
  assert.equal(second.id, first.id)
  assert.equal(second.quantity, 10)
  await assert.rejects(store.update(first.id, { quantity: 1 }, first.version), { status: 412 })
  await assert.rejects(store.remove(first.id, first.version), { status: 412 })
  await assert.rejects(store.add({ ...item, quantity: maxQuantity }), { code: 'stock_limit' })
  assert.deepEqual(await store.list(), [second])
})

test('select cheapest sufficient lot and keep deleted records out of both queries', async t => {
  const { store, pool, name, close } = await fixture()
  t.after(close)
  const cheap = await store.add(item)
  const premium = await store.add({ ...item, quantity: 9, priceCents: 1500 })
  assert.equal((await store.bestOffer(item)).id, cheap.id)
  assert.equal((await store.bestOffer({ ...item, quantity: 4 })).id, premium.id)
  await assert.rejects(store.bestOffer({ ...item, quantity: 10 }), { status: 409 })
  await assert.rejects(store.update(premium.id, { priceCents: 1250 }), { code: 'price_conflict' })
  assert.deepEqual(await store.list(), [premium, cheap])
  await store.remove(cheap.id)
  assert.deepEqual(await store.list(), [premium])
  assert.equal((await store.bestOffer(item)).id, premium.id)
  const restored = await store.add(item)
  assert.notEqual(restored.id, cheap.id)
  assert.equal(restored.quantity, item.quantity)
  await store.remove(restored.id)
  const [history] = await pool.execute<RowDataPacket[]>(
    `SELECT id FROM ${name} WHERE deleted = 1 ORDER BY id`,
  )
  assert.deepEqual(
    history.map(row => row.id),
    [cheap.id, restored.id],
  )
  assert.notEqual((await store.add(item)).id, restored.id)
})

test('sort by descending stock, breaking ties by stable ID even after edits', async t => {
  const { store, close } = await fixture()
  t.after(close)
  const a = await store.add(item)
  const b = await store.add({ ...item, color: 'Black' })
  const c = await store.add({ ...item, color: 'Yellow', quantity: 4 })
  assert.deepEqual(await store.list(), [c, a, b])
  const empty = await store.update(c.id, { quantity: 0 }, c.version)
  assert.deepEqual(await store.list(), [a, b, empty])
})
