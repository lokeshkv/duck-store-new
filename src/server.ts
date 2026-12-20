import express from 'express'
import { existsSync } from 'node:fs'
import { reviewerAccess } from './reviewer.ts'
import { createApp } from './app.ts'
import { connect, ensureSchema } from './warehouse/database.ts'
import { inventory } from './warehouse/inventory.ts'

const db = connect()
await ensureSchema(db)
const app = express()
app.disable('x-powered-by')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const dev = process.argv.includes('--dev')

app.get('/healthz', (_req, res) => res.sendStatus(200))
const local = ['127.0.0.1', 'localhost', '::1'].includes(host)
if (!local || process.env.RENDER || process.env.DEMO_PASSWORD) {
  app.use(reviewerAccess(process.env.DEMO_PASSWORD))
}
app.use(createApp(inventory(db)))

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
