import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import type { Duck, StockRow } from './catalog.ts'
import type { Inventory } from './warehouse/inventory.ts'
import { priceOrder } from './store/pricing.ts'
import { addInput, editInput, orderInput, positiveId, expectedVersion } from './validation.ts'
import { reviewerAccess } from './reviewer.ts'
import { Problem } from './problem.ts'

function asDuck({ priceCents, ...rest }: StockRow): Duck {
  return { ...rest, price: priceCents / 100 }
}

const errors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof ZodError) {
    const issues = error.issues.map(i => ({ field: i.path.join('.') || 'body', message: i.message }))
    res.status(400).json({ code: 'invalid_input', message: 'Check the request fields.', issues })
    return
  }
  if (error instanceof Problem) {
    res.status(error.status).json({ code: error.code, message: error.message })
    return
  }
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ code: 'invalid_json', message: 'Request body must be valid JSON.' })
    return
  }
  if (error.status === 413 || error.status === 415) {
    res.status(error.status).json({ code: 'invalid_body', message: 'Use a JSON body under 16 KB.' })
    return
  }
  if (
    [1205, 1213, 1040].includes(error.errno) ||
    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST'].includes(error.code)
  ) {
    res.status(503).json({
      code: 'database_busy',
      message: 'Database unavailable. Check current stock before retrying a change.',
    })
    return
  }
  console.error('Request failed', error.code ?? error.name)
  res.status(500).json({ code: 'internal_error', message: 'Could not complete the request.' })
}

export type Access = { host: string; password?: string; hosted?: boolean }

export function createApp(stock: Inventory, access: Access) {
  const app = express()
  app.disable('x-powered-by')
  // Railway checks this before routing traffic. Never expose database errors or inventory.
  app.get('/healthz', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.sendStatus((await stock.ready()) ? 200 : 503)
  })
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(access.host)
  if (!loopback || access.hosted || access.password) {
    app.use(reviewerAccess(access.password))
  }

  const api = express.Router()
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      throw new Problem(415, 'not_json', 'Use Content-Type application/json.')
    }
    next()
  })
  api.use(express.json({ limit: '16kb' }))

  api.get('/ducks', async (_req, res) => {
    res.json((await stock.list()).map(asDuck))
  })
  api.post('/ducks', async (req, res) => {
    const row = await stock.add(addInput.parse(req.body))
    res
      .status(row.version === 1 ? 201 : 200)
      .set('ETag', `"${row.version}"`)
      .json(asDuck(row))
  })
  api.patch('/ducks/:id', async (req, res) => {
    const row = await stock.update(
      positiveId(req.params.id),
      editInput.parse(req.body),
      expectedVersion(req.get('If-Match')),
    )
    res.set('ETag', `"${row.version}"`).json(asDuck(row))
  })
  api.delete('/ducks/:id', async (req, res) => {
    await stock.remove(positiveId(req.params.id), expectedVersion(req.get('If-Match')))
    res.sendStatus(204)
  })

  api.post('/quotes', async (req, res) => {
    const order = orderInput.parse(req.body)
    const offer = await stock.bestOffer(order)
    res.json(priceOrder(order, offer.priceCents))
  })

  api.use(() => {
    throw new Problem(404, 'not_found', 'Unknown API route.')
  })
  api.use(errors)
  app.use('/api', api)
  return app
}
