import { parentPort, workerData } from 'node:worker_threads'
import { listen } from './listen.ts'

const server = await listen(workerData)
parentPort!.postMessage(server.url)
parentPort!.once('message', () => server.close())
