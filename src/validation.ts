import { z } from 'zod'
import { colors, sizes, maxQuantity, maxPriceCents, shippingModes } from './catalog.ts'
import { Problem } from './problem.ts'

const variant = { color: z.enum(colors), size: z.enum(sizes) }
const units = z.number().int().min(0).max(maxQuantity)
const price = z
  .union([z.number(), z.string()])
  .transform(value => String(value).trim())
  .pipe(z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/, 'Use USD with at most two decimal places.'))
  .transform(value => {
    const [whole, cents = ''] = value.split('.')
    return Number(whole) * 100 + Number(cents.padEnd(2, '0'))
  })
  .pipe(z.number().int().positive().max(maxPriceCents))

export const addInput = z
  .strictObject({ ...variant, price, quantity: units.positive() })
  .transform(({ price, ...fields }) => ({ ...fields, priceCents: price }))

export const editInput = z
  .strictObject({ price: price.optional(), quantity: units.optional() })
  .refine(body => body.price !== undefined || body.quantity !== undefined, 'Provide price or quantity.')
  .transform(({ price, quantity }) => ({ priceCents: price, quantity }))

export const orderInput = z.strictObject({
  ...variant,
  quantity: units.positive(),
  shippingMode: z.enum(shippingModes),
  country: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[\p{L}][\p{L}\p{M} .,&’'()-]*$/u, 'Enter a country name or code.'),
})

export function positiveId(value: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Problem(400, 'invalid_id', 'Use a positive integer identifier.')
  }
  return Number(value)
}

export function expectedVersion(header?: string) {
  if (header === undefined) return null
  const value = /^"([1-9]\d*)"$/.exec(header)?.[1]
  if (!value || !Number.isSafeInteger(Number(value))) {
    throw new Problem(400, 'invalid_version', 'If-Match must contain a quoted positive version.')
  }
  return Number(value)
}
