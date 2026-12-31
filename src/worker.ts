import type { WorkerFunctions } from './worker/index.ts'

import { cloud } from '@fkn/lib'
import { expose } from 'osra'

const worker = new Worker(new URL('./worker/index.ts', import.meta.url), { type: 'module' })

const functions = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => cloud.fetch(input, init),
}

export type PageFunctions = typeof functions

export const { handleRequest } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })
