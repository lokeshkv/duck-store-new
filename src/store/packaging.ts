import type { ShippingMode, Size } from '../catalog.ts'

const materials = {
  XLarge: 'Wood',
  Large: 'Wood',
  Medium: 'Cardboard',
  Small: 'Plastic',
  XSmall: 'Plastic',
} as const satisfies Record<Size, string>

export type PackageType = (typeof materials)[Size]

const protection: Record<ShippingMode, (box: PackageType) => string[]> = {
  Land: () => ['Polystyrene balls'],
  Air: box => (box === 'Plastic' ? ['Bubble-wrap bags'] : ['Polystyrene balls']),
  Sea: () => ['Moisture-absorbing beads', 'Bubble-wrap bags'],
}

export function packaging(size: Size, mode: ShippingMode) {
  const packageType = materials[size]
  return { packageType, protectionTypes: protection[mode](packageType) }
}
