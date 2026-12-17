import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { colors, sizes, maxPriceCents, maxQuantity } from '../catalog.ts'
import type { Stock, StockRow, Variant } from '../catalog.ts'
import { Problem } from '../problem.ts'

export const defaultPath = process.env.DUCK_DB || 'data/warehouse.sqlite'

export function openWarehouse(path = defaultPath) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS ducks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      color TEXT NOT NULL CHECK (color IN ('${colors.join("','")}')),
      size TEXT NOT NULL CHECK (size IN ('${sizes.join("','")}')),
      price_cents INTEGER NOT NULL CHECK (price_cents BETWEEN 1 AND ${maxPriceCents}),
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 0 AND ${maxQuantity}),
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS active_variant
      ON ducks (color, size, price_cents) WHERE deleted = 0;
  `)
  return db
}

const columns = 'id, color, size, price_cents AS priceCents, quantity, version'

export function inventory(db: DatabaseSync) {
  const rows = db.prepare(`SELECT ${columns} FROM ducks WHERE deleted = 0 ORDER BY quantity DESC, id`)

  // One statement across connections. A read followed by an insert would race.
  const upsert = db.prepare(`
    INSERT INTO ducks (color, size, price_cents, quantity) VALUES (?, ?, ?, ?)
    ON CONFLICT (color, size, price_cents) WHERE deleted = 0 DO UPDATE SET
      quantity = ducks.quantity + excluded.quantity, version = ducks.version + 1
      WHERE ducks.quantity + excluded.quantity <= ${maxQuantity}
    RETURNING ${columns}
  `)
  const edit = db.prepare(`
    UPDATE ducks SET price_cents = COALESCE(?, price_cents),
      quantity = COALESCE(?, quantity), version = version + 1
    WHERE id = ? AND deleted = 0 AND (? IS NULL OR version = ?)
    RETURNING ${columns}
  `)
  const remove = db.prepare(`
    UPDATE ducks SET deleted = 1, version = version + 1
    WHERE id = ? AND deleted = 0 AND (? IS NULL OR version = ?)
  `)
  const current = db.prepare('SELECT id FROM ducks WHERE id = ? AND deleted = 0')
  const offer = db.prepare(`
    SELECT ${columns} FROM ducks
    WHERE deleted = 0 AND color = ? AND size = ? AND quantity >= ?
    ORDER BY price_cents LIMIT 1
  `)

  function missedWrite(id: number): never {
    if (!current.get(id)) throw new Problem(404, 'not_found', 'This stock line no longer exists.')
    throw new Problem(412, 'stale_stock', 'Stock changed since you opened this record. Refresh and try again.')
  }

  return {
    list(): StockRow[] {
      return rows.all() as StockRow[]
    },
    add(stock: Stock): StockRow {
      const row = upsert.get(stock.color, stock.size, stock.priceCents, stock.quantity)
      if (!row) throw new Problem(409, 'stock_limit', 'Combined quantity exceeds the stock limit.')
      return row as StockRow
    },
    update(id: number, changes: Partial<Pick<Stock, 'priceCents' | 'quantity'>>, version: number | null = null): StockRow {
      try {
        const row = edit.get(changes.priceCents ?? null, changes.quantity ?? null, id, version, version)
        if (!row) missedWrite(id)
        return row as StockRow
      } catch (error) {
        // SQLITE_CONSTRAINT_UNIQUE. An edit sets absolute stock, so a merge could lose units.
        if (error instanceof Error && 'errcode' in error && error.errcode === 2067) {
          throw new Problem(409, 'price_conflict', 'This color and size already have a stock line at that price.')
        }
        throw error
      }
    },
    remove(id: number, version: number | null = null) {
      if (!remove.run(id, version, version).changes) missedWrite(id)
    },
    bestOffer(order: Variant & { quantity: number }): StockRow {
      const row = offer.get(order.color, order.size, order.quantity)
      if (!row) throw new Problem(409, 'stock_unavailable', 'No single price has enough available stock.')
      return row as StockRow
    },
  }
}

export type Inventory = ReturnType<typeof inventory>
