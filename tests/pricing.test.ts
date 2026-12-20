import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sizes, type Order } from '../src/catalog.ts'
import { packaging } from '../src/store/packaging.ts'
import { priceOrder } from '../src/store/pricing.ts'

const order: Order = { size: 'Medium', color: 'Red', quantity: 101, country: 'India', shippingMode: 'Sea' }

test('every size and shipping mode selects the right container and fillers', () => {
  for (const size of sizes) {
    const box = { Small: 'Plastic', XSmall: 'Plastic', Medium: 'Cardboard', Large: 'Wood', XLarge: 'Wood' }[
      size
    ]
    assert.deepEqual(packaging(size, 'Sea'), {
      packageType: box,
      protectionTypes: ['Moisture-absorbing beads', 'Bubble-wrap bags'],
    })
    assert.deepEqual(packaging(size, 'Air'), {
      packageType: box,
      protectionTypes: [box === 'Plastic' ? 'Bubble-wrap bags' : 'Polystyrene balls'],
    })
    assert.deepEqual(packaging(size, 'Land'), { packageType: box, protectionTypes: ['Polystyrene balls'] })
  }
})

test('101 medium ducks to India by sea, itemized against the original subtotal', () => {
  const result = priceOrder(order, 1000)
  assert.deepEqual(result.breakdown, [
    { label: 'Merchandise', amount: 1010 },
    { label: 'Volume discount (-20%)', amount: -202 },
    { label: 'Cardboard (-1%)', amount: -10.1 },
    { label: 'Destination (19%)', amount: 191.9 },
    { label: 'Sea freight', amount: 400 },
  ])
  assert.equal(result.totalToPay, 1389.8)
})

test('volume discount begins at 101 and air discount begins at 1001, on freight alone', () => {
  // A $10 large duck, wood +5%, USA +18%. Air freight is $30 per unit.
  for (const [quantity, expected] of [
    [100, 4230],
    [101, 4070.3],
    [1000, 40300],
    [1001, 35835.8],
  ] as const) {
    const quote = priceOrder({ ...order, size: 'Large', country: 'USA', shippingMode: 'Air', quantity }, 1000)
    assert.equal(quote.totalToPay, expected)
    assert.equal(quote.breakdown.length, quantity === 100 ? 4 : quantity === 1001 ? 6 : 5)
    if (quantity === 1001) assert.equal(quote.breakdown.at(-1)?.amount, -4504.5)
  }
})

test('plastic and land charges, country aliases and fallback', () => {
  for (const [country, expected] of [
    ['Bolivia', 44.6],
    ['Japan', 45],
    ['u.s.a.', 45.6],
    ['IN', 45.8],
  ] as const) {
    assert.equal(
      priceOrder({ ...order, country, quantity: 2, size: 'XSmall', shippingMode: 'Land' }, 1000).totalToPay,
      expected,
    )
  }
})

test('half-cent discounts and charges round away from zero before summing', () => {
  const result = priceOrder({ ...order, quantity: 1 }, 50)
  assert.deepEqual(
    result.breakdown.map(line => line.amount),
    [0.5, -0.01, 0.1, 400],
  )
  assert.equal(result.totalToPay, 400.59)
})

test('the largest accepted plastic air order reconciles to the cent', () => {
  // 1,000,000 × $999,999.99, then −20%, +10%, +19% and $25.50 per unit for freight.
  const quote = priceOrder({ ...order, size: 'Small', shippingMode: 'Air', quantity: 1_000_000 }, 99_999_999)
  assert.equal(quote.totalToPay, 1_090_025_489_100)
  const receiptCents = quote.breakdown.reduce((sum, line) => sum + Math.round(line.amount * 100), 0)
  assert.equal(receiptCents, 109_002_548_910_000)
})
