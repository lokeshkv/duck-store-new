import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listen } from './helpers/listen.ts'

const item = { color: 'Yellow', size: 'Medium', price: '10.00', quantity: 101 }
const order = { color: 'Yellow', size: 'Medium', country: 'India', shippingMode: 'Sea', quantity: 101 }

function send(url: string, body: unknown, method = 'POST', tag?: string) {
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tag ? { 'If-Match': tag } : {}) },
    body: JSON.stringify(body),
  })
}

test('create, merge, quote, update and delete via HTTP', async t => {
  const server = await listen()
  t.after(server.close)
  const url = server.url + '/ducks'
  const added = await send(url, item)
  assert.equal(added.status, 201)
  const row = await added.json()
  const path = url + '/' + row.id
  const merged = await send(url, { ...item, quantity: 2, price: 10 })
  assert.equal(merged.status, 200)
  assert.equal((await merged.json()).quantity, 103)
  assert.equal((await send(path, { quantity: 5 }, 'PATCH', added.headers.get('etag')!)).status, 412)
  const quote = await send(server.url + '/quotes', order)
  assert.equal(quote.status, 200)
  assert.equal((await quote.json()).totalToPay, 1389.8)
  assert.equal((await (await fetch(url)).json())[0].quantity, 103)
  const edit = await send(path, { quantity: 0, price: 4.09 }, 'PATCH', merged.headers.get('etag')!)
  assert.deepEqual(await edit.json(), { ...row, quantity: 0, price: 4.09, version: 3 })
  assert.equal((await send(server.url + '/quotes', order)).status, 409)
  assert.equal((await fetch(path, { method: 'DELETE' })).status, 204)
  assert.equal((await send(path, { quantity: 1 }, 'PATCH')).status, 404)
  assert.deepEqual(await (await fetch(url)).json(), [])
})

test('reject invalid quantities, prices, identity edits, unknown fields and client-supplied quote prices', async t => {
  const { url, close } = await listen()
  t.after(close)
  for (const bad of [
    { quantity: '1' },
    { quantity: 0 },
    { quantity: 0.5 },
    { quantity: 1000001 },
    { price: 1.234 },
    { price: '1e4' },
    { price: 0 },
    { price: -5 },
    { size: 'XL' },
    { color: 'Blue' },
    { deleted: true },
  ]) {
    assert.equal((await send(url + '/ducks', { ...item, ...bad })).status, 400)
  }
  for (const bad of [{ price: 0.01 }, { country: '   ' }, { quantity: -8 }, { shippingMode: 'Train' }]) {
    assert.equal((await send(url + '/quotes', { ...order, ...bad })).status, 400)
  }
  for (const bad of [{ color: 'Red' }, { size: 'Large' }, {}, { quantity: -1 }]) {
    assert.equal((await send(url + '/ducks/1', bad, 'PATCH')).status, 400)
  }
  assert.equal((await send(url + '/ducks/0', { quantity: 1 }, 'PATCH')).status, 400)
  const malformed = await fetch(url + '/ducks', {
    method: 'POST',
    body: '{',
    headers: { 'Content-Type': 'application/json' },
  })
  assert.equal((await malformed.json()).code, 'invalid_json')
  assert.equal((await fetch(url + '/ducks', { method: 'POST', body: '{}' })).status, 415)
  assert.deepEqual(await (await fetch(url + '/ducks')).json(), [])
})

test(
  'two HTTP servers race 40 adds through separate MySQL pools without losing units',
  { timeout: 30000 },
  async t => {
    const first = await listen()
    const second = await listen(first.table).catch(async error => {
      await first.close()
      throw error
    })
    t.after(async () => {
      await second.close()
      await first.close()
    })
    const replies = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        send((i % 2 ? second : first).url + '/ducks', { ...item, quantity: i % 2 ? 3 : 7 }),
      ),
    )
    assert.equal(replies.filter(r => r.status === 201).length, 1)
    assert.equal(replies.filter(r => r.status === 200).length, 39)
    const writes = await Promise.all(replies.map(r => r.json()))
    assert.equal(new Set(writes.map(r => r.id)).size, 1)
    assert.deepEqual(
      writes.map(r => r.version).sort((a, b) => a - b),
      Array.from({ length: 40 }, (_, i) => i + 1),
    )
    const rows = await (await fetch(first.url + '/ducks')).json()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].quantity, 200)
    assert.equal(rows[0].version, 40)
  },
)

test('a quote combines matching stock cheapest first and never reserves units', async t => {
  const { url, close } = await listen()
  t.after(close)
  const ducks = url + '/ducks'
  const other = await (await send(ducks, { ...item, quantity: 10, price: 9 })).json()
  const cheap = await (await send(ducks, { ...item, quantity: 6, price: 8 })).json()
  const quote = (quantity: number) => send(url + '/quotes', { ...order, quantity })

  const exact = await quote(6)
  assert.equal(exact.status, 200)
  assert.equal((await exact.json()).unitPrice, 8)
  const split = await quote(11)
  assert.equal(split.status, 200)
  const result = await split.json()
  assert.equal(result.unitPrice, null)
  assert.deepEqual(result.allocations, [
    { quantity: 6, unitPrice: 8, amount: 48 },
    { quantity: 5, unitPrice: 9, amount: 45 },
  ])
  assert.deepEqual(result.breakdown, [
    { label: 'Merchandise', amount: 93 },
    { label: 'Cardboard (-1%)', amount: -0.93 },
    { label: 'Destination (19%)', amount: 17.67 },
    { label: 'Sea freight', amount: 400 },
  ])
  assert.equal(result.totalToPay, 509.74)
  // Use the cheaper stock even when a more expensive line could fill the order alone.
  assert.equal((await (await quote(7)).json()).totalToPay, 467.26)
  assert.equal((await (await quote(16)).json()).totalToPay, 562.84)
  const shortage = await quote(17)
  assert.equal(shortage.status, 409)
  assert.equal((await shortage.json()).code, 'stock_unavailable')
  assert.deepEqual(await (await fetch(ducks)).json(), [other, cheap])

  assert.equal((await fetch(ducks + '/' + cheap.id, { method: 'DELETE' })).status, 204)
  assert.equal((await (await quote(6)).json()).unitPrice, 9)
  assert.equal((await quote(11)).status, 409)
})

test('two editors share one version and exactly one replacement wins', async t => {
  const server = await listen()
  t.after(server.close)
  const url = server.url + '/ducks'
  const added = await send(url, item)
  const { id } = await added.json()
  const tag = added.headers.get('etag')!
  const edits = await Promise.all([5, 8].map(quantity => send(url + '/' + id, { quantity }, 'PATCH', tag)))
  assert.deepEqual(edits.map(r => r.status).sort(), [200, 412])
  const winner = await edits.find(r => r.ok)!.json()
  assert.equal(winner.version, 2)
  assert.equal(winner.quantity, edits[0]!.ok ? 5 : 8)
  assert.deepEqual(await (await fetch(url)).json(), [winner])
})

for (const method of ['PATCH', 'DELETE']) {
  test(`a concurrent ${method} with If-Match cannot erase a delivery`, async t => {
    const server = await listen()
    t.after(server.close)
    const url = server.url + '/ducks'
    const added = await send(url, item)
    const original = await added.json()
    const path = url + '/' + original.id
    const tag = added.headers.get('etag')!
    const [change, delivery] = await Promise.all([
      method === 'DELETE'
        ? fetch(path, { method, headers: { 'If-Match': tag } })
        : send(path, { quantity: 5 }, method, tag),
      send(url, { ...item, quantity: 2 }),
    ])

    // Either operation can take the row lock first. Only these final states are valid.
    const saved = await delivery.json()
    assert.deepEqual(await (await fetch(url)).json(), [saved])
    if (change.status === 412) {
      assert.equal(delivery.status, 200)
      assert.deepEqual(saved, { ...original, quantity: 103, version: 2 })
    } else if (method === 'DELETE') {
      assert.equal(change.status, 204)
      assert.equal(delivery.status, 201)
      assert.notEqual(saved.id, original.id)
      assert.deepEqual(saved, { ...original, id: saved.id, quantity: 2, version: 1 })
    } else {
      assert.equal(change.status, 200)
      assert.equal(delivery.status, 200)
      assert.deepEqual(saved, { ...original, quantity: 7, version: 3 })
    }
  })
}

test('oversized bodies and malformed versions leave stock untouched', async t => {
  const server = await listen()
  t.after(server.close)
  const url = server.url + '/ducks'
  const row = await (await send(url, item)).json()
  assert.equal((await send(url, { ...item, price: '0'.repeat(17_000) })).status, 413)
  for (const tag of ['1', '"0"', '"1.5"', '*']) {
    const response = await send(url + '/' + row.id, { quantity: 0 }, 'PATCH', tag)
    assert.equal(response.status, 400)
    assert.equal((await response.json()).code, 'invalid_version')
  }
  assert.deepEqual(await (await fetch(url)).json(), [row])
})
