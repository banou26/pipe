import type { Fetch } from '../fanout/index.ts'
import type { WorkerFunctions } from './worker/index.ts'
import type { PageFunctions } from './worker/server.ts'

import { expose } from 'osra'

import { holding } from './locks.ts'
import { choices } from './page/choices.ts'
import { createFknAccount } from './page/fkn-account.ts'
import { account, loadFiles, ownFetch, relayFetch } from './page/fkn.ts'
import { createSessions } from './page/sessions.ts'

const worker = new Worker(new URL('./worker/index.ts', import.meta.url), { type: 'module' })

/** There before the worker asks for anything, and before the page knows of a store to sign in to. */
let sessions: ReturnType<typeof createSessions>
let fkn: ReturnType<typeof createFknAccount>

const functions: PageFunctions = {
  relayFetch,
  ownFetch,
  accountFetch: async (origin, ...request) => {
    // Nobody is let in as whoever was here before. Looked at first, since a sign-in that asks here holds the lock that `leave` waits for.
    if (choices.isLeaving(origin)) await leave(origin)
    return sessions.accountFetch(origin, ...request)
  },
  // Not before it is clear whose FKN account would get it.
  keepSession: async origin => { if (await fkn.isKnown()) await sessions.keepSession(origin) },
  keepChoices: async (text, isNew) => {
    choices.keep(text, isNew)
    if (isNew) void fkn.sync()
  },
}

/** Nothing that this page knows may be kept again, and nothing that it asks may let somebody in, also not in the moment before it is gone. */
const startAnew = () => {
  worker.terminate()
  sessions.end()
  location.reload()
}

const start = async () => {
  const { handleRequest, learnChoices, adoptChoices, forgetLibraries, places } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })
  sessions = createSessions(places, isInUse)
  const stores = Object.keys(places)
  choices.watch(text => { void learnChoices(text) }, adoptChoices, startAnew)
  await forgetLibraries(stores.filter(choices.isLeaving))
  await learnChoices(choices.read())
  // Not before the worker knows what was chosen here, since FKN may name somebody at once, who then takes it over.
  fkn = createFknAccount({
    account, loadFiles, choices, learnChoices: text => learnChoices(text, false), adoptChoices, forgetLibraries, stores,
    leave, signOutUnlessBusy, reload: startAnew,
    lock: run => holding('pipe.account', { signal: AbortSignal.timeout(10_000) }, run),
  })
  void fkn.sync()
  fkn.watch(now => {
    // Without a word of their account nobody knows what they have connected on another device.
    if (now?.state !== 'SIGNED_IN' && now?.state !== 'SIGNED_OUT') return
    // Only a connected store has a Disconnect, so nothing stays of a sign-in whose page went in the middle of it.
    for (const store of stores) if (choices.hasBegun(store) && !choices.isConnected(store)) void signOutUnlessBusy(store).catch(() => {})
  })
  window.addEventListener('online', () => { void fkn.sync() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void fkn.sync() })
  return handleRequest
}
const started = Promise.race([start(), new Promise<never>((_resolve, reject) => { worker.addEventListener('error', () => reject(Error('The worker did not start'))) })])

/** Every question waits here until the worker is there, and rejects when it cannot start. */
export const handleRequest: Fetch = async (...request) => (await started)(...request)

/** Nothing is awaited here: a browser opens a window for a press alone. */
export const signIn = (origin: string) => sessions.signIn(origin)
/** All sign-ins of a store share its cookies, in every tab. */
const lockOf = (origin: string) => `pipe.sign-in ${origin}`
/** Whether the person who is here now is connected there, or just signing in, in any tab. Of the one before nothing may stay. */
const isInUse = async (origin: string) => !choices.isLeaving(origin)
  && (choices.isConnected(origin) || await holding(lockOf(origin), { ifAvailable: true }, async lock => lock === null))
export const signOut = async (origin: string) => {
  await sessions.signOut(origin)
  choices.left(origin)
}
export const whileSigningIn = <Value>(origin: string, entering: () => Promise<Value>) =>
  holding(lockOf(origin), { mode: 'shared', signal: AbortSignal.timeout(30_000) }, entering)
/** Signs out whoever was here before, once for all tabs, and nobody who has come in since. */
export const leave = (origin: string) => holding(lockOf(origin), { signal: AbortSignal.timeout(30_000) }, async () => {
  if (choices.isLeaving(origin)) await signOut(origin)
})
export const signOutUnlessBusy = (origin: string) => holding(lockOf(origin), { ifAvailable: true }, async lock => {
  // A page that slept while somebody else came knows nothing of what they have connected.
  if (lock === null || choices.isOutdated()) throw Error(`Somebody is signing in at ${origin}`)
  await signOut(origin)
})

/** The person's FKN account, as the page last heard of it, and another look at it. */
export const watchFkn: typeof fkn.watch = listener => fkn.watch(listener)
export const syncFkn = () => fkn.sync()
