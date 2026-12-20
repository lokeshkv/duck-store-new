import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createApp } from '../src/app.ts'
import { ensureSchema } from '../src/warehouse/database.ts'
import { fixture, listen } from './helpers/listen.ts'

test('a hosted or network listener refuses to start without a reviewer password', async t => {
  const db = await fixture()
  t.after(db.close)
  for (const access of [
    { host: '::' },
    { host: '0.0.0.0', password: '  ' },
    { host: 'localhost', hosted: true },
  ]) {
    assert.throws(() => createApp(db.store, access), /DEMO_PASSWORD/)
  }
})

test('the reviewer login protects the site, assets and API before parsing a request', async t => {
  const password = randomBytes(20).toString('hex')
  const server = await listen(undefined, { host: '::', password })
  t.after(server.close)
  const auth = (user: string) => ({
    Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64'),
  })
  for (const path of ['/', '/Yellow.png', '/api/ducks']) {
    const denied = await fetch(server.origin + path)
    assert.equal(denied.status, 401)
    assert.match(denied.headers.get('www-authenticate') ?? '', /^Basic /)
    assert.equal(denied.headers.get('cache-control'), 'no-store')
  }
  const bad = await fetch(server.url + '/ducks', { method: 'POST', body: '{', headers: auth('intruder') })
  assert.equal(bad.status, 401)
  const ok = await fetch(server.url + '/ducks', { headers: auth('reviewer') })
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), [])
})

test('readiness checks the actual warehouse table and recovers without a restart', async t => {
  const server = await listen(undefined, { host: '::', password: randomBytes(20).toString('hex') })
  t.after(server.close)
  const probe = () => fetch(server.origin + '/healthz')
  assert.equal((await probe()).status, 200)
  // Drop only this test's isolated table to simulate a broken deployment.
  await server.pool.query(`DROP TABLE ${server.table}`)
  const failed = await probe()
  assert.equal(failed.status, 503)
  assert.equal(failed.headers.get('cache-control'), 'no-store')
  assert.equal(await failed.text(), 'Service Unavailable')
  await ensureSchema(server.pool, server.table)
  assert.equal((await probe()).status, 200)
})
