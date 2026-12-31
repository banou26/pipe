import type { WorkerFunctions } from './worker/index.ts'
import type { PageFunctions } from './worker/server.ts'

import { expose } from 'osra'

import { keepChoices, readChoices, watchChoices } from './page/choices.ts'
import { ownFetch, relayFetch } from './page/fkn.ts'
import { refusal } from './sources/types.ts'

const worker = new Worker(new URL('./worker/index.ts', import.meta.url), { type: 'module' })

const functions: PageFunctions = {
  relayFetch,
  ownFetch,
  accountFetch: async () => { throw refusal('SignedOut') },
  keepChoices,
}
const { handleRequest, learnChoices } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })

await learnChoices(readChoices())
watchChoices(text => { void learnChoices(text) })

export { handleRequest }
