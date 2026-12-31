import type { AnswerState, Library } from '../generated/schema/types.generated.ts'
import type { GameRow, Source, SourceContext } from '../sources/types.ts'
import type { Accounts } from './accounts.ts'
import type { Store } from './store.ts'

import { createBus, createWakes, liveAnswers } from '../../fanout/index.ts'
import { failureOf } from './accounts.ts'

/** How often a page is told of news while a library is read. */
const BATCH_MS = 200

/** The last library of each store on this device. */
export type LibraryCopies = {
  read: (origin: string) => Promise<GameRow[]>
  write: (origin: string, rows: readonly GameRow[]) => Promise<void>
}

const addressOf = (origin: string) => `/library/${origin}.json`
/** Where a browser keeps nothing for a page, the library is only not there before its store has answered. */
export const deviceCopies: LibraryCopies = {
  read: async origin => {
    try {
      const copy = await (await caches.open('pipe')).match(addressOf(origin))
      return copy ? await copy.json() as GameRow[] : []
    } catch { return [] }
  },
  write: async (origin, rows) => {
    try { await (await caches.open('pipe')).put(addressOf(origin), Response.json(rows)) } catch {}
  },
}

/**
 * What the person owns at the stores they linked, follows or has hidden. A store is read once for each sign-in, however many
 * pages look, and until it answers its last library stands in, also when its session has ended.
 */
export const createLibrary = ({ sources, accounts, store, contextOf, copies }: {
  sources: readonly Source[]
  accounts: Accounts
  store: Store
  contextOf: (source: Source, signal: AbortSignal) => SourceContext
  copies: LibraryCopies
}) => {
  const bus = createBus<{ changed: undefined }>()
  const readings = new Map<Source, { abort: AbortController, state: AnswerState }>()
  const libraries = sources.filter(source => source.library)

  const read = async (source: Source) => {
    const reading = { abort: new AbortController(), state: 'PENDING' as AnswerState }
    readings.set(source, reading)
    const { signal } = reading.abort
    const owned: GameRow[] = []
    try {
      for await (const rows of source.library!(contextOf(source, signal))) {
        if (signal.aborted) return
        store.put(source, rows)
        owned.push(...rows)
      }
      if (signal.aborted) return
      store.disown(source.origin.id, new Set(owned.map(({ uri }) => uri)))
      reading.state = 'ANSWERED'
      void copies.write(source.origin.id, owned)
    } catch (error) {
      reading.state = failureOf(error)
    }
    bus.emit('changed', undefined)
  }

  for (const source of libraries) {
    let before = accounts.of(source.origin.id)
    accounts.onChange(account => {
      if (account.origin !== source.origin.id) return
      const [was, reading] = [before, readings.get(source)]
      before = account
      if (account.isLinked && !was?.isLinked) {
        void copies.read(source.origin.id).then(rows => { if (accounts.of(source.origin.id)!.isLinked) store.recall(source, rows) })
      }
      if (account.state === 'SIGNED_IN') {
        if (was?.state !== 'SIGNED_IN') void read(source)
        return
      }
      reading?.abort.abort()
      if (was?.isLinked && !account.isLinked) {
        store.disown(source.origin.id)
        void copies.write(source.origin.id, [])
      }
    })
  }

  const stateOf = (source: Source): AnswerState => {
    const { state } = accounts.of(source.origin.id) ?? { state: 'SIGNED_OUT' }
    return state === 'SIGNED_IN' ? readings.get(source)!.state : state === 'CHECKING' ? 'PENDING' : state
  }

  return (signal: AbortSignal): AsyncGenerator<Library> => {
    const wakes = createWakes(wake => {
      const stops = [store.onChange(wake), accounts.onChange(wake), bus.listen('changed', wake)]
      return () => { for (const stop of stops) stop() }
    }, { signal, batchMs: BATCH_MS })
    return liveAnswers(wakes, () => ({
      games: store.games().filter(({ isOwned, isFollowed, isHidden }) => isOwned || isFollowed || isHidden),
      sources: libraries.filter(({ origin }) => accounts.of(origin.id)?.isLinked).map(source => ({ origin: source.origin.id, state: stateOf(source) })),
    }), () => {})
  }
}
