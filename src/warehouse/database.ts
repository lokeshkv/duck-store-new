import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { createPool, type Pool, type PoolConnection } from 'mysql2/promise'
import { colors, sizes, maxPriceCents, maxQuantity } from '../catalog.ts'

if (existsSync('.env')) loadEnvFile()

export function connect() {
  const env = process.env
  // A thrown URL constructor error includes the complete input, including credentials.
  if (env.MYSQL_URL && !URL.canParse(env.MYSQL_URL)) throw new Error('Invalid MYSQL_URL.')
  const url = env.MYSQL_URL ? new URL(env.MYSQL_URL) : null
  if (url && url.protocol !== 'mysql:') throw new Error('MYSQL_URL must use mysql://')
  const host = url?.hostname || env.MYSQL_HOST || '127.0.0.1'
  const database = url ? decodeURIComponent(url.pathname.slice(1)) : env.MYSQL_DATABASE || 'duck_store'
  const password = url ? decodeURIComponent(url.password) : env.MYSQL_PASSWORD
  if (!password || !database) {
    throw new Error('Configure MYSQL_URL or run npm run db:up for the local database.')
  }
  // Railway private networking and the local Docker port do not cross the public internet.
  const local = ['127.0.0.1', 'localhost', '::1'].includes(host) || host.endsWith('.railway.internal')
  const ca = env.MYSQL_CA_CERT?.replaceAll('\\n', '\n')
  return createPool({
    host,
    database,
    password,
    port: Number(url ? url.port || 3306 : env.MYSQL_PORT || 3307),
    user: url ? decodeURIComponent(url.username) : env.MYSQL_USER || 'ducks',
    connectionLimit: 5,
    maxIdle: 2,
    idleTimeout: 30_000,
    queueLimit: 100,
    connectTimeout: 15_000,
    allowPublicKeyRetrieval: local && !ca,
    ssl: !local || ca ? { ca, rejectUnauthorized: true, verifyIdentity: true } : undefined,
  })
}

// Table names are internal. Each integration test gets its own random table.
export function tableName(name: string) {
  if (!/^ducks(_test_[a-f0-9]{16})?$/.test(name)) throw new Error('Invalid warehouse table')
  return name
}

export async function ensureSchema(pool: Pool, name = 'ducks') {
  // MySQL allows multiple NULLs in a unique index. Only live rows have active_key = 1.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${tableName(name)} (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      color ENUM('${colors.join("','")}') NOT NULL,
      size ENUM('${sizes.join("','")}') NOT NULL,
      price_cents INT UNSIGNED NOT NULL CHECK (price_cents BETWEEN 1 AND ${maxPriceCents}),
      quantity INT UNSIGNED NOT NULL CHECK (quantity BETWEEN 0 AND ${maxQuantity}),
      deleted BOOLEAN NOT NULL DEFAULT FALSE,
      version INT UNSIGNED NOT NULL DEFAULT 1,
      active_key TINYINT GENERATED ALWAYS AS (IF(deleted, NULL, 1)) STORED,
      UNIQUE KEY active_variant (color, size, price_cents, active_key)
    ) ENGINE=InnoDB
  `)
}

export function errorNumber(error: unknown) {
  return error instanceof Error && 'errno' in error ? error.errno : undefined
}

// Retry only a deadlock victim that InnoDB has definitively rolled back.
// A disconnect around commit has an unknown outcome and must not replay a delivery.
export async function transaction<T>(pool: Pool, work: (conn: PoolConnection) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const result = await work(conn)
      await conn.commit()
      return result
    } catch (error) {
      try {
        await conn.rollback()
      } catch {
        conn.destroy()
        throw error
      }
      if (errorNumber(error) !== 1213 || attempt >= 2) throw error
    } finally {
      conn.release()
    }
  }
}
