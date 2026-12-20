import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import express from 'express'
import { createApp, type Access } from '../../src/app.ts'
import { inventory } from '../../src/warehouse/inventory.ts'
import { connect, ensureSchema } from '../../src/warehouse/database.ts'

// Only the fixture that generated the name may drop its own temporary test table.
export async function fixture(sharedTable?: string) {
  const name = sharedTable ?? 'ducks_test_' + randomBytes(8).toString('hex')
  const pool = connect()
  try {
    await ensureSchema(pool, name)
  } catch (error) {
    await pool.end()
    throw error
  }
  return {
    name,
    pool,
    store: inventory(pool, name),
    async close() {
      try {
        if (!sharedTable) await pool.query(`DROP TABLE IF EXISTS ${name}`)
      } finally {
        await pool.end()
      }
    },
  }
}

export async function listen(sharedTable?: string, access: Access = { host: '127.0.0.1' }) {
  const db = await fixture(sharedTable)
  const app = createApp(db.store, access)
  app.use(express.static('dist'))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    origin,
    url: origin + '/api',
    table: db.name,
    pool: db.pool,
    async close() {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await db.close()
    },
  }
}
