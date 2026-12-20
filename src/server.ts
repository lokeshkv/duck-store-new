import express from 'express'
import { existsSync } from 'node:fs'
import { createApp } from './app.ts'
import { connect, ensureSchema } from './warehouse/database.ts'
import { inventory } from './warehouse/inventory.ts'

const db = connect()
await ensureSchema(db)
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const dev = process.argv.includes('--dev')

const app = createApp(inventory(db), {
  host,
  password: process.env.DEMO_PASSWORD,
  hosted: Boolean(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT_ID),
})

if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true } })
  app.use(vite.middlewares)
} else {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build before npm start.')
  app.use(express.static('dist'))
}

const server = app.listen(port, host, () => {
  console.log(`Duck Store is running at http://${host}:${port}`)
})
for (const event of ['SIGINT', 'SIGTERM']) {
  process.once(event, () =>
    server.close(async () => {
      await db.end()
      process.exit(0)
    }),
  )
}
