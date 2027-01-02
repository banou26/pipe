import type { Fetch } from '../fanout/index.ts'
import type { WorkerFunctions } from './worker/index.ts'
import type { PageFunctions } from './worker/server.ts'

import { expose } from 'osra'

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

/**
 * Runs `work` once it has the lock. A browser that keeps nothing for a site has no locks for it either, and a tab that a phone has put
 * to sleep keeps its own for ever. So then, or where the time is over, it runs without one.
 */
const holding = async <Value>(name: string, options: LockOptions, work: (lock?: Lock | null) => Promise<Value>) => {
  let working: Promise<Value> | undefined
  const start = (lock?: Lock | null) => working ??= work(lock)
  try { return await navigator.locks.request(name, options, start) } catch { return start() }
}
/** Nothing that this page knows may be kept again, also not in the moment before it is gone. */
const startAnew = () => {
  worker.terminate()
  location.reload()
}

const start = async () => {
  const { handleRequest, learnChoices, adoptChoices, forgetLibraries, places } = await expose<WorkerFunctions>(functions, { transport: worker, key: 'pipe' })
  sessions = createSessions(places)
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
  window.addEventListener('online', () => { void fkn.sync() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void fkn.sync() })
  return handleRequest
}
const started = Promise.race([start(), new Promise<never>((_resolve, reject) => { worker.addEventListener('error', () => reject(Error('The worker did not start'))) })])

/** Every question waits here until the worker is there, and rejects when it cannot start. */
export const handleRequest: Fetch = async (...request) => (await started)(...request)

/** Nothing is awaited here: a browser opens a window for a press alone. */
export const signIn = (origin: string) => sessions.signIn(origin)
export const signInAt = (origin: string, address: string) => sessions.signInAt(origin, address)
export const signOut = async (origin: string) => {
  await sessions.signOut(origin)
  choices.left(origin)
}
/** All sign-ins of a store share its cookies, in every tab. */
const lockOf = (origin: string) => `pipe.sign-in ${origin}`
export const whileSigningIn = <Value>(origin: string, entering: () => Promise<Value>) =>
  holding(lockOf(origin), { mode: 'shared', signal: AbortSignal.timeout(30_000) }, entering)
/** Signs out whoever was here before, once for all tabs, and nobody who has come in since. */
export const leave = (origin: string) => holding(lockOf(origin), { signal: AbortSignal.timeout(30_000) }, async () => {
  if (choices.isLeaving(origin)) await signOut(origin)
})
export const signOutUnlessBusy = (origin: string) => holding(lockOf(origin), { ifAvailable: true }, async lock => {
  if (lock === null) throw Error(`Somebody is signing in at ${origin}`)
  await signOut(origin)
})

/** The person's FKN account, as the page last heard of it, and another look at it. */
export const watchFkn: typeof fkn.watch = listener => fkn.watch(listener)
export const syncFkn = () => fkn.sync()
