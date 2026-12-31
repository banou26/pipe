import type { WorkerFunctions } from './worker/index.ts'
import type { PageFunctions } from './worker/server.ts'

import { expose } from 'osra'

import { keepChoices, readChoices, watchChoices } from './page/choices.ts'
import { ownFetch, relayFetch } from './page/fkn.ts'
import { createSessions } from './page/sessions.ts'

const worker = new Worker(new URL('./worker/index.ts', import.meta.url), { type: 'module' })

const functions: PageFunctions = {
  relayFetch,
  ownFetch,
  accountFetch: (...request) => accountFetch(...request),
  keepSession: origin => keepSession(origin),
  keepChoices,
}
const { handleRequest, learnChoices, places, isSignedIn } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })
const { accountFetch, keepSession, signIn, signOut } = createSessions(places, isSignedIn)

await learnChoices(readChoices())
watchChoices(text => { void learnChoices(text) })

export { handleRequest, signIn, signOut }
