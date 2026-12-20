// Generate a different password for each local installation. Keep it with its Docker volume.
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { loadEnvFile } from 'node:process'

if (!existsSync('.env')) {
  const password = randomBytes(24).toString('hex')
  writeFileSync('.env', `MYSQL_PASSWORD=${password}\nMYSQL_PORT=3307\n`, { flag: 'wx', mode: 0o600 })
}
loadEnvFile()
if (process.env.MYSQL_URL || !process.env.MYSQL_PASSWORD) {
  throw new Error(
    'For an existing database, skip db:up and use npm run demo. Local Compose needs MYSQL_PASSWORD in .env.',
  )
}
