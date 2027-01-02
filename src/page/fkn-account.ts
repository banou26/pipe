// Keeps the person's choices in their FKN account too, so that they are the same on each of their devices.
import type * as Account from '@fkn/lib/account'
import type * as Files from '@fkn/lib/cloud/fs'
import type { createChoices } from './choices.ts'

import { E2E_STALE_EPOCH_MESSAGE } from '@fkn/lib/messages'

import { createBus } from '../../fanout/index.ts'
import { mergeKept, parseKept, readKept, serializeKept } from '../worker/choices.ts'

const PATH = 'choices/v1.json'
const TRIES = 3
const ANSWER_MS = 10_000
/** A long list on a slow line takes its time. */
const FILE_MS = 30_000
/** After a failure, and twice as long after each further one. */
const RETRY_MS = 30_000
const LONGEST_RETRY_MS = 600_000

/** `LOCKED` where this browser has no key to what they keep there. Somebody signed in has a name. */
export type FknAccount = { state: 'SIGNED_IN' | 'SIGNED_OUT' | 'LOCKED' | 'FAILED', name?: string }

/** FKN itself waits for a minute, or for as long as its own frame is away. */
export const within = <Value>(answer: Promise<Value>, ms = ANSWER_MS) =>
  Promise.race([answer, new Promise<never>((_resolve, reject) => { setTimeout(() => reject(Error('FKN did not answer')), ms) })])

export const createFknAccount = ({
  account, loadFiles, choices, learnChoices, adoptChoices, forgetLibraries, stores, leave, signOutUnlessBusy, lock, reload,
}: {
  account: Pick<typeof Account, 'info' | 'onChange'>
  loadFiles: () => Promise<typeof Files>
  choices: ReturnType<typeof createChoices>
  /** Takes in those of another device, and answers with all there are. */
  learnChoices: (text: string) => Promise<string>
  /** Makes nobody's those of a person who chose `text` here, and answers with all there are. */
  adoptChoices: (text: string) => Promise<string>
  forgetLibraries: (stores: readonly string[]) => Promise<void>
  stores: readonly string[]
  /** Signs out whoever was here before. */
  leave: (store: string) => Promise<void>
  /** Rejects also while somebody is signing in there. */
  signOutUnlessBusy: (store: string) => Promise<void>
  /** Runs one at a time over all tabs. */
  lock: (run: () => Promise<void>) => Promise<void>
  reload: () => void
}) => {
  const bus = createBus<{ changed: undefined }>()
  let now: FknAccount | undefined
  /** How often somebody else may have come to FKN here. */
  let switches = 0
  let failures = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let waiting: Promise<void> | undefined
  let last = Promise.resolve()

  const tell = (next: FknAccount | undefined) => {
    now = next
    bus.emit('changed', undefined)
  }

  /**
   * Brings this device and the account to the same choices. `stay` throws once either may be another person's. FKN takes whoever is
   * there in the moment of a call, so nothing may be awaited between the two.
   */
  const exchange = async (files: typeof Files, stay: () => void) => {
    const { text, stamp } = await within(files.readFileSealed(PATH), FILE_MS).then(
      ({ data, updatedAt }) => ({ text: new TextDecoder().decode(data), stamp: updatedAt }),
      (error: unknown) => {
        if (files.isNotFound(error)) return { text: '', stamp: null }
        throw error
      },
    )
    const theirs = readKept(text)
    if (!theirs) throw Error('This Pipe cannot read the choices in the account')
    const here = parseKept(choices.read())
    const both = mergeKept(here, theirs)
    const gone = stores.map(store => [store, `link ${store}`] as const).filter(([, link]) => here[link]?.on && !both[link]!.on)
    // A sign-out spares another store that is connected, so what was connected on another device has to be known here before.
    if (gone.length) await learnChoices(serializeKept({ ...both, ...Object.fromEntries(gone.map(([, link]) => [link, here[link]!])) }))
    // A store that was disconnected on another device stays connected here for as long as its sign-in could not be taken away.
    await Promise.all(gone.map(([store, link]) => signOutUnlessBusy(store).catch((error: unknown) => {
      console.error(error)
      both[link] = here[link]!
    })))
    const all = await learnChoices(serializeKept(both))
    stay()
    const next = serializeKept(mergeKept(parseKept(all), theirs))
    if (next !== text) await within(files.promises.writeFile(PATH, next, { ifUpdatedAt: stamp }), FILE_MS)
  }

  const step = async (stay: () => void): Promise<FknAccount> => {
    const leaving = stores.filter(choices.isLeaving)
    // A tab of the one before may have put some down on its way out.
    await forgetLibraries(leaving)
    // What fails is tried again by the next step, and before the store is asked.
    await Promise.all(leaving.map(store => leave(store).catch(console.error)))
    const files = await within(loadFiles())
    const person = await within(account.info())
    if (!person) {
      if (await within(files.availability()) === 'disconnected') return { state: 'SIGNED_OUT' }
      throw Error('FKN could not read the account')
    }
    stay()
    const { id, name } = person
    if (!id) throw Error('FKN does not know now whose account it is')
    const owner = choices.readOwner()
    if (owner && owner !== id) {
      choices.makeRoom(id, stores)
      return { state: 'SIGNED_IN', name }
    }
    // Before their file can be read, or what they choose until then would be the next person's.
    if (!owner) choices.become(id, await adoptChoices(''))
    for (let tries = 1; ; tries++) {
      // Without the key, reading and writing raise FKN's card, which only a press may do.
      if (!(await within(files.encryption())).unlocked) return { state: 'LOCKED' }
      stay()
      try {
        await exchange(files, stay)
        return { state: 'SIGNED_IN', name }
      } catch (error) {
        if (tries === TRIES) throw error
        // They have reset the key it was sealed with, and nobody can open it any more.
        if ((error as Error).message.startsWith(E2E_STALE_EPOCH_MESSAGE)) {
          stay()
          await within(files.promises.unlink(PATH))
        } else if (!files.isConflict(error)) throw error
      }
    }
  }

  const run = async () => {
    waiting = undefined
    clearTimeout(retry)
    const before = switches
    const stay = () => { if (switches !== before || choices.isOutdated()) throw Error('Somebody else is signed in to FKN') }
    const next = await step(stay).catch((error: unknown): FknAccount => {
      console.error(error)
      return { state: 'FAILED' }
    })
    if (choices.isOutdated()) return reload()
    // Whoever is there now has a step of their own waiting.
    if (switches !== before) return
    failures = next.state === 'FAILED' ? failures + 1 : 0
    if (failures) retry = setTimeout(() => { void sync() }, Math.min(RETRY_MS * 2 ** (failures - 1), LONGEST_RETRY_MS))
    tell(next)
  }

  /** At most one step waits behind the one that runs. */
  const sync = () => {
    waiting ??= Promise.resolve().then(() => lock(run))
    return last = waiting
  }

  void account.onChange(({ switched }) => {
    if (switched) {
      switches++
      tell(undefined)
    }
    void sync()
  })

  return {
    sync,
    /** Whether FKN has said who is there, if anybody, once it was asked. */
    isKnown: () => last.then(() => now !== undefined && now.state !== 'FAILED'),
    /** Tells who is signed in to FKN, now and whenever that changes, undefined while nobody knows. Gives back what ends it. */
    watch: (listener: (now: FknAccount | undefined) => void) => {
      listener(now)
      return bus.listen('changed', () => listener(now))
    },
  }
}
