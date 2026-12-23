import type { Order, PriceLot, ShippingMode } from '../catalog.ts'
import { Problem } from '../problem.ts'
import { packaging, type PackageType } from './packaging.ts'

type Line = { label: string; cents: number }
const packageRates: Record<PackageType, number> = { Wood: 5, Cardboard: -1, Plastic: 10 }
const destinationRates = new Map([
  ['usa', 18],
  ['us', 18],
  ['united states', 18],
  ['united states of america', 18],
  ['bolivia', 13],
  ['bo', 13],
  ['bol', 13],
  ['india', 19],
  ['in', 19],
  ['ind', 19],
])

// Round a signed adjustment to the nearest cent, half away from zero.
// Catalog bounds keep every intermediate integer below Number.MAX_SAFE_INTEGER.
function percentage(label: string, base: number, rate: number): Line {
  const magnitude = Math.floor((base * Math.abs(rate) + 50) / 100)
  return { label: `${label} (${rate}%)`, cents: Math.sign(rate) * magnitude }
}

const freight: Record<ShippingMode, (units: number) => Line[]> = {
  Sea: () => [{ label: 'Sea freight', cents: 40_000 }],
  Land: units => [{ label: 'Land freight', cents: units * 1_000 }],
  Air: units => {
    const charge = units * 3_000
    const lines = [{ label: 'Air freight', cents: charge }]
    if (units > 1_000) lines.push(percentage('Air freight discount', charge, -15))
    return lines
  },
}

// Inventory supplies nonempty lots in ascending price order from one read.
function priceMerchandise(requested: number, lots: readonly PriceLot[]) {
  let remaining = requested
  let subtotal = 0
  const allocations = []
  for (const lot of lots) {
    const quantity = Math.min(remaining, lot.quantity)
    const cents = quantity * lot.priceCents
    subtotal += cents
    allocations.push({ quantity, unitPrice: lot.priceCents / 100, amount: cents / 100 })
    remaining -= quantity
    if (remaining === 0) break
  }
  if (remaining > 0)
    throw new Problem(409, 'stock_unavailable', 'Insufficient stock for this color and size.')
  return { subtotal, allocations }
}

export function priceOrder(order: Order, lots: readonly PriceLot[]) {
  const { size, country, shippingMode, quantity } = order
  const { subtotal, allocations } = priceMerchandise(quantity, lots)
  const pack = packaging(size, shippingMode)
  const key = country.trim().toLowerCase().replaceAll('.', '').replace(/\s+/g, ' ')
  const lines: Line[] = [{ label: 'Merchandise', cents: subtotal }]

  if (quantity > 100) lines.push(percentage('Volume discount', subtotal, -20))
  lines.push(
    percentage(pack.packageType, subtotal, packageRates[pack.packageType]),
    percentage('Destination', subtotal, destinationRates.get(key) ?? 15),
    ...freight[shippingMode](quantity),
  )

  return {
    ...pack,
    currency: 'USD',
    ...(allocations.length === 1
      ? { unitPrice: allocations[0]!.unitPrice }
      : { unitPrice: null, allocations }),
    quantity,
    breakdown: lines.map(({ label, cents }) => ({ label, amount: cents / 100 })),
    totalToPay: lines.reduce((total, line) => total + line.cents, 0) / 100,
  }
}
