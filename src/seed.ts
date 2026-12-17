import type { Color, Size } from './catalog.ts'
import { inventory, openWarehouse } from './warehouse/inventory.ts'

const sample: [Color, Size, number, number][] = [
  ['Yellow', 'Medium', 1000, 1250],
  ['Green', 'Small', 850, 840],
  ['Red', 'Large', 1500, 620],
  ['Black', 'XLarge', 2199, 450],
  ['Yellow', 'XSmall', 475, 315],
  ['Red', 'Medium', 1000, 180],
  ['Green', 'Large', 1650, 95],
  ['Black', 'Small', 925, 25],
]

const db = openWarehouse()
const stock = inventory(db)
try {
  db.exec('BEGIN IMMEDIATE')
  if (db.prepare('SELECT 1 FROM ducks LIMIT 1').get()) {
    console.log('Existing warehouse left unchanged.')
  } else {
    for (const [color, size, priceCents, quantity] of sample) {
      stock.add({ color, size, priceCents, quantity })
    }
    console.log('Added eight sample stock lines.')
  }
  db.exec('COMMIT')
} finally {
  db.close()
}
