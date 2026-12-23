// Shared vocabulary for the API, database constraints and warehouse form.
export const colors = ['Red', 'Green', 'Yellow', 'Black'] as const
export const sizes = ['XLarge', 'Large', 'Medium', 'Small', 'XSmall'] as const
export const shippingModes = ['Land', 'Air', 'Sea'] as const
export const maxQuantity = 1_000_000
export const maxPriceCents = 99_999_999

export type Color = (typeof colors)[number]
export type Size = (typeof sizes)[number]
export type ShippingMode = (typeof shippingModes)[number]
export type Variant = { color: Color; size: Size }
export type PriceLot = { quantity: number; priceCents: number }
export type Stock = Variant & PriceLot
export type StockRow = Stock & { id: number; version: number }
export type Duck = Omit<StockRow, 'priceCents'> & { price: number }
export type Order = Variant & { quantity: number; country: string; shippingMode: ShippingMode }
