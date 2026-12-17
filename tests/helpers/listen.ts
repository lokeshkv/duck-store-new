import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { createApp } from '../../src/app.ts'
import { inventory, openWarehouse } from '../../src/warehouse/inventory.ts'

export async function listen(path = ':memory:') {
  const db = openWarehouse(path)
  const server = createApp(inventory(db)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`,
    close() {
      server.close()
      db.close()
    },
  }
}
