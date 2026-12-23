import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { PriceLot, Stock, StockRow, Variant } from '../catalog.ts'
import { Problem } from '../problem.ts'
import { errorNumber, tableName, transaction } from './database.ts'

const columns = 'id, color, size, price_cents AS priceCents, quantity, version'
type Row = RowDataPacket & StockRow

export function inventory(pool: Pool, name = 'ducks') {
  const table = tableName(name)

  async function read(conn: PoolConnection, id: number) {
    const [rows] = await conn.execute<Row[]>(`SELECT ${columns} FROM ${table} WHERE id = ? AND deleted = 0`, [
      id,
    ])
    if (!rows[0]) throw new Problem(404, 'not_found', 'This stock line no longer exists.')
    return rows[0]
  }

  async function missedWrite(conn: PoolConnection, id: number): Promise<never> {
    await read(conn, id)
    throw new Problem(
      412,
      'stale_stock',
      'Stock changed since you opened this record. Refresh and try again.',
    )
  }

  // Share a pending probe so a slow database cannot fill the pool with health checks.
  let probe: Promise<boolean> | undefined
  return {
    async ready(): Promise<boolean> {
      probe ??= pool
        .query({ sql: `SELECT ${columns} FROM ${table} LIMIT 1`, timeout: 2000 })
        .then(
          () => true,
          () => false,
        )
        .finally(() => {
          probe = undefined
        })
      // Pool acquisition can take longer than the query timeout.
      let timer: NodeJS.Timeout | undefined
      const deadline = new Promise<boolean>(resolve => {
        timer = setTimeout(() => resolve(false), 2500)
      })
      return Promise.race([probe, deadline]).finally(() => clearTimeout(timer))
    },

    async list(): Promise<StockRow[]> {
      const [rows] = await pool.query<Row[]>(
        `SELECT ${columns} FROM ${table} WHERE deleted = 0 ORDER BY quantity DESC, id`,
      )
      return rows
    },

    async add(stock: Stock): Promise<StockRow> {
      try {
        return await transaction(pool, async conn => {
          // LAST_INSERT_ID returns the existing id on merge. Keep the lock through
          // the read so each request gets the exact quantity and version it wrote.
          const [result] = await conn.execute<ResultSetHeader>(
            `
            INSERT INTO ${table} (color, size, price_cents, quantity) VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), quantity = quantity + ?, version = version + 1
          `,
            [stock.color, stock.size, stock.priceCents, stock.quantity, stock.quantity],
          )
          return read(conn, result.insertId)
        })
      } catch (error) {
        // After input validation, only a combined quantity can breach a CHECK.
        if (errorNumber(error) === 3819) {
          throw new Problem(409, 'stock_limit', 'Combined quantity exceeds the stock limit.')
        }
        throw error
      }
    },

    async update(
      id: number,
      changes: Partial<Pick<Stock, 'priceCents' | 'quantity'>>,
      version: number | null = null,
    ): Promise<StockRow> {
      try {
        return await transaction(pool, async conn => {
          const [result] = await conn.execute<ResultSetHeader>(
            `
            UPDATE ${table} SET price_cents = COALESCE(?, price_cents),
              quantity = COALESCE(?, quantity), version = version + 1
            WHERE id = ? AND deleted = 0 AND (? IS NULL OR version = ?)
          `,
            [changes.priceCents ?? null, changes.quantity ?? null, id, version, version],
          )
          if (!result.affectedRows) return missedWrite(conn, id)
          return read(conn, id)
        })
      } catch (error) {
        if (errorNumber(error) === 1062) {
          throw new Problem(
            409,
            'price_conflict',
            'This color and size already have a stock line at that price.',
          )
        }
        throw error
      }
    },

    async remove(id: number, version: number | null = null) {
      await transaction(pool, async conn => {
        const [result] = await conn.execute<ResultSetHeader>(
          `
          UPDATE ${table} SET deleted = 1, version = version + 1
          WHERE id = ? AND deleted = 0 AND (? IS NULL OR version = ?)
        `,
          [id, version, version],
        )
        if (!result.affectedRows) return missedWrite(conn, id)
      })
    },

    async availableLots(order: Variant & { quantity: number }): Promise<PriceLot[]> {
      // Each nonempty lot supplies at least one unit, so this limit cannot hide needed stock.
      const [rows] = await pool.query<(RowDataPacket & PriceLot)[]>(
        `
        SELECT quantity, price_cents AS priceCents FROM ${table}
        WHERE deleted = 0 AND color = ? AND size = ? AND quantity > 0
        ORDER BY price_cents ASC LIMIT ?
      `,
        [order.color, order.size, order.quantity],
      )
      return rows
    },
  }
}

export type Inventory = ReturnType<typeof inventory>
