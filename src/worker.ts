import type { Fetch } from '../fanout/index.ts'
import type { WorkerFunctions } from './worker/index.ts'
import type { PageFunctions } from './worker/server.ts'

import { expose } from 'osra'

import { keepChoices, readChoices, watchChoices } from './page/choices.ts'
import { ownFetch, relayFetch } from './page/fkn.ts'
import { createSessions } from './page/sessions.ts'

const worker = new Worker(new URL('./worker/index.ts', import.meta.url), { type: 'module' })

/** There before the worker asks for anything, and before the page knows of a store to sign in to. */
let sessions: ReturnType<typeof createSessions>

const functions: PageFunctions = {
  relayFetch,
  ownFetch,
  accountFetch: (...request) => sessions.accountFetch(...request),
  keepSession: origin => sessions.keepSession(origin),
  keepChoices,
}

const start = async () => {
  const { handleRequest, learnChoices, places } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })
  sessions = createSessions(places)
  watchChoices(text => { void learnChoices(text) })
  await learnChoices(readChoices())
  return handleRequest
}
const started = Promise.race([start(), new Promise<never>((_resolve, reject) => { worker.addEventListener('error', () => reject(Error('The worker did not start'))) })])

/** Every question waits here until the worker is there, and rejects when it cannot start. */
export const handleRequest: Fetch = async (...request) => (await started)(...request)

/** Nothing is awaited here: a browser opens a window for a press alone. */
export const signIn = (origin: string) => sessions.signIn(origin)
export const signInAt = (origin: string, address: string) => sessions.signInAt(origin, address)
export const signOut = (origin: string) => sessions.signOut(origin)
