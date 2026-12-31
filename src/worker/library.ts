import type { AnswerState, Library } from '../generated/schema/types.generated.ts'
import type { GameRow, Source, SourceContext } from '../sources/types.ts'
import type { Accounts } from './accounts.ts'
import type { Store } from './store.ts'

import { createBus, createWakes, liveAnswers } from '../../fanout/index.ts'
import { failureOf } from './accounts.ts'

/** How long news waits for more while a library is read. Each time costs the page the more, the more games there are. */
const batchMs = (games: number) => 200 + games / 3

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

  const linked = () => libraries.filter(({ origin }) => accounts.of(origin.id)?.isLinked)

  const asked = new Set<string>()
  /** What a followed game costs, and whether it is out, is not among the choices. Its store is asked once. */
  const askFollowed = async (source: Source, signal: AbortSignal) => {
    const uris = store.games().filter(({ isFollowed }) => isFollowed).flatMap(({ listings }) => listings)
      .filter(({ origin, uri }) => origin === source.origin.id && !asked.has(uri)).map(({ uri }) => uri)
    if (!uris.length || !source.cards) return
    for (const uri of uris) asked.add(uri)
    try {
      for await (const rows of source.cards(uris, contextOf(source, signal))) store.put(source, rows)
    } catch {
      for (const uri of uris) asked.delete(uri)
    }
  }

  return (signal: AbortSignal): AsyncGenerator<Library> => {
    for (const source of sources) void askFollowed(source, signal)
    // Whoever looks again gives a store that failed another try.
    for (const source of linked()) if (/FAILED|NEEDS_EXTENSION/.test(stateOf(source))) void accounts.check(source.origin.id)
    let count = 0
    const wakes = createWakes(wake => {
      const stops = [store.onChange(wake), accounts.onChange(wake), bus.listen('changed', wake)]
      return () => { for (const stop of stops) stop() }
    }, { signal, batchMs: () => batchMs(count) })
    return liveAnswers(wakes, () => {
      const games = store.games().filter(({ isOwned, isFollowed, isHidden }) => isOwned || isFollowed || isHidden)
      count = games.length
      return { games, sources: linked().map(source => ({ origin: source.origin.id, state: stateOf(source) })) }
    }, () => {})
  }
}
