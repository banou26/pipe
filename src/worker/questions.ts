import type { Fanout } from '../../fanout/index.ts'
import type { AskState } from '../../fanout/ask.ts'
import type { GameAnswer, GamePage, GamePageInput, Shelf, SourceAnswer } from '../generated/schema/types.generated.ts'
import type { GamePageQuestion, Source, SourceContext } from '../sources/types.ts'
import type { Store } from './store.ts'

import { liveAnswers, openFanout } from '../../fanout/index.ts'
import { failureOf } from './accounts.ts'
import { titleKey } from './identity.ts'
import { unique } from './merge.ts'

/** How often a page is told of news while many answers arrive. */
const BATCH_MS = 60
/** How long the slower sources of a question have, once the first is through, before it goes on without them. */
export const HOLD_MS = 1_500
/** For how long whoever comes back to a search finds its games where they stood. */
const PLACES_MS = 10 * 60_000
/** The most games a store gives for one page. */
export const PAGE_SIZE = 36
/** And the most it has on a shelf. */
export const SHELF_SIZE = 12

/** How each source takes a question, by the asks put to it under `<its id> <what>`. */
const sourcesOf = (states: Iterable<readonly [string, AskState]>) => [...Map.groupBy(states, ([key]) => key.split(' ')[0]!)].map(([origin, asks]): SourceAnswer => {
  const failed = asks.map(([, ask]) => ask).find(ask => ask.state === 'failed')
  return { origin, state: failed ? failureOf(failed.error) : asks.some(([, { state }]) => state === 'pending') ? 'PENDING' : 'ANSWERED' }
})

/** One item of each list in turn. */
const interleave = <Item>(lists: readonly (readonly Item[])[]) =>
  Array.from({ length: Math.max(0, ...lists.map(({ length }) => length)) }, (_, rank) => lists.flatMap(list => rank < list.length ? [list[rank]!] : [])).flat()

const closeness = (title: string, search: string) => {
  const [found, asked] = [titleKey(title), titleKey(search)]
  return found === asked ? 0 : found.startsWith(asked) ? 1 : found.includes(asked) ? 2 : 3
}

export const createQuestions = ({ store, sources, contextOf }: {
  store: Store
  sources: readonly Source[]
  contextOf: (source: Source, signal: AbortSignal) => SourceContext
}) => {
  /**
   * The answers of a question put to several sources. What `start` gives back reads them, again whenever the store or an ask
   * changes. `isReady` says whether every source has answered or had the time for it.
   */
  const live = <Answer>(signal: AbortSignal, start: (fanout: Fanout, isReady: () => boolean) => () => Answer | undefined) => liveAnswers<Answer>(wake => {
    let isLate = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const fanout: Fanout = openFanout(() => {
      if ([...fanout.states.values()].some(({ state }) => state !== 'pending')) timer ??= setTimeout(() => { isLate = true; wake() }, HOLD_MS)
      wake()
    })
    const stop = store.onChange(wake)
    return { read: start(fanout, () => isLate || fanout.settled()), close: () => { clearTimeout(timer); stop(); fanout.close() } }
  }, { signal, batchMs: () => BATCH_MS })

  const game = (uri: string, signal: AbortSignal) => live<GameAnswer>(signal, (fanout, isReady) => () => {
    const found = store.game(uri)
    for (const source of sources) {
      for (const id of source.game && source.asksFor?.([...new Set([uri, ...found?.ids ?? []])]) || []) {
        void fanout.ask(`${source.origin.id} ${id}`, async left => {
          for await (const row of source.game!(id, contextOf(source, left))) store.put(source, [row])
        })
      }
    }
    // A store that no id leads to can still have the game, under its name.
    for (const source of found && isReady() ? sources : []) {
      if (!source.gamePage || !source.origin.isStore || found!.ids.some(id => id.startsWith(`${source.origin.id}:`))) continue
      void fanout.ask(`${source.origin.id} "${found!.title}"`, async left => {
        store.put(source, (await source.gamePage!({ search: found!.title, page: 1 }, contextOf(source, left)))?.games ?? [])
      })
    }
    return { game: found, sources: sourcesOf(fanout.states) }
  })

  /** What each store has last in each list. Whoever comes back to it, or goes a page on, finds that at once. */
  const given = new Map<string, { uris: string[], hasMore: boolean }>()

  /**
   * Has stores fill lists that stand together: the pages of one, or the shelves of a page. A game stands in one place alone. That
   * is where it came first, so that nothing moves for a slow store, and of the lists of one store the first that has it.
   */
  const fill = (fanout: Fanout, stores: readonly Source[], lists: readonly GamePageQuestion[], { name, size }: { name: string, size: number }) => {
    const key = (source: Source, list: GamePageQuestion) => `${source.origin.id} ${name} ${JSON.stringify(list)}`
    const keys = stores.flatMap(source => lists.map(list => key(source, list)))
    const place = async (source: Source, list: GamePageQuestion, above: Promise<unknown>, left: AbortSignal) => {
      const { games, hasMore } = await source.gamePage!(list, contextOf(source, left)) ?? { games: [], hasMore: false }
      await above.catch(() => {})
      store.put(source, games)
      given.delete(key(source, list))
      const there = new Set(keys.flatMap(key => given.get(key)?.uris ?? []).map(uri => store.game(uri)?.uri))
      given.set(key(source, list), { uris: games.map(({ uri }) => uri).filter(uri => !there.has(store.game(uri)?.uri)).slice(0, size), hasMore })
    }
    for (const source of stores) {
      let above: Promise<unknown> = Promise.resolve()
      for (const list of lists) void fanout.ask(key(source, list), left => (above = place(source, list, above, left)))
    }
    return {
      stateOf: (source: Source, list: GamePageQuestion) => fanout.states.get(key(source, list))!,
      hasMore: (source: Source, list: GamePageQuestion | undefined) => list && given.get(key(source, list))?.hasMore,
      /** What stands in a list, undefined at the places of a store that `isAwaited`. */
      places: (list: GamePageQuestion, isAwaited: (source: Source) => boolean) =>
        interleave(stores.map(source => given.get(key(source, list))?.uris ?? Array<undefined>(isAwaited(source) ? size : 0).fill(undefined))),
    }
  }

  /** One that two entries turned out to be stands once. */
  const gamesAt = (places: readonly (string | undefined)[]) =>
    unique(places.flatMap(uri => uri ? store.game(uri) ?? [] : [null]), game => game?.uri ?? Symbol()).filter(game => !game?.isHidden)

  const shelves = (inputs: readonly GamePageInput[], signal: AbortSignal) => live<Shelf[]>(signal, fanout => {
    const stores = sources.filter(({ gamePage }) => gamePage)
    const lists = inputs.map(input => ({ ...input, page: 1 }))
    const { stateOf, places } = fill(fanout, stores, lists, { name: 'shelf', size: SHELF_SIZE })
    return () => lists.map(list => ({
      games: gamesAt(places(list, source => stateOf(source, list).state === 'pending')),
      sources: sourcesOf(stores.map(source => [source.origin.id, stateOf(source, list)] as const)),
    }))
  })

  /** What each search has shown last, in that order. */
  const searches = new Map<string, { at: number, uris: (string | undefined)[] }>()

  const gamePage = ({ pages, origins, ...question }: GamePageInput, signal: AbortSignal) => live<GamePage>(signal, (fanout, isReady) => {
    const { search } = question
    const stores = sources.filter(({ origin, gamePage }) => gamePage && (!origins || origins.includes(origin.id)))
    const lists = Array.from({ length: pages ?? 1 }, (_, index) => ({ ...question, page: index + 1 }))
    const searchKey = JSON.stringify([search, origins])
    const before = searches.get(searchKey)
    if (before && before.at < Date.now() - PLACES_MS) searches.delete(searchKey)
    const { stateOf, hasMore, places } = fill(fanout, stores, lists, { name: `page ${JSON.stringify(origins)}`, size: PAGE_SIZE })

    return () => {
      // The closest title comes first, so a search shows nothing before that is known.
      if (search && !isReady()) return undefined
      const distance = (uri: string | undefined) => closeness(store.game(uri ?? '')?.title ?? '', search ?? '')
      const found = lists.flatMap((list, index) => {
        // Nobody knows how many games a search will find.
        const uris = places(list, source => !search && stateOf(source, list).state === 'pending' && hasMore(source, lists[index - 1]) !== false)
        return search ? uris.sort((one, other) => distance(one) - distance(other)) : uris
      })
      // What a search has shown keeps its place, and what comes late goes behind it.
      const shown = search ? [...new Set([...searches.get(searchKey)?.uris ?? [], ...found])] : found
      if (search) searches.set(searchKey, { at: Date.now(), uris: shown })
      return { games: gamesAt(shown), hasMore: stores.some(source => hasMore(source, lists.at(-1))), sources: sourcesOf(fanout.states) }
    }
  })

  return { game, gamePage, shelves }
}
