import type { Color, Size } from './catalog.ts'
import type { RowDataPacket } from 'mysql2/promise'
import { connect, ensureSchema, transaction } from './warehouse/database.ts'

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

const pool = connect()
try {
  await ensureSchema(pool)
  const inserted = await transaction(pool, async conn => {
    const [rows] = await conn.query<RowDataPacket[]>('SELECT id FROM ducks LIMIT 1 FOR UPDATE')
    if (rows.length) return false
    await conn.query('INSERT INTO ducks (color, size, price_cents, quantity) VALUES ?', [sample])
    return true
  })
  console.log(inserted ? 'Added eight sample stock lines.' : 'Existing warehouse left unchanged.')
} finally {
  await pool.end()
}
