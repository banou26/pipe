import type { Fanout } from '../../fanout/index.ts'
import type { GameAnswer, GamePage, GamePageInput, SourceAnswer } from '../generated/schema/types.generated.ts'
import type { Source, SourceContext } from '../sources/types.ts'
import type { Store } from './store.ts'

import { liveAnswers, openFanout } from '../../fanout/index.ts'
import { failureOf } from './accounts.ts'
import { titleKey } from './identity.ts'
import { unique } from './merge.ts'

/** How often a page is told of news while many answers arrive. */
const BATCH_MS = 60
/** How long a search waits for all of its stores before it shows what it has, the closest title first. */
export const HOLD_MS = 1_500
/** For how long whoever comes back to a search finds its games where they stood. */
const PLACES_MS = 10 * 60_000
/** The most games a store gives for one page. */
export const PAGE_SIZE = 36

/** How each source takes a question, by the asks put to it under `<its id> <what>`. */
const sourcesOf = ({ states }: Fanout) => [...Map.groupBy(states, ([key]) => key.split(' ')[0]!)].map(([origin, asks]): SourceAnswer => {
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
  /** The answers of a question put to several sources. What `start` gives back reads them, again whenever the store or an ask changes. */
  const live = <Answer>(signal: AbortSignal, start: (fanout: Fanout, wake: () => void) => () => Answer | undefined) => liveAnswers<Answer>(wake => {
    const fanout = openFanout(wake)
    const stop = store.onChange(wake)
    return { read: start(fanout, wake), close: () => { stop(); fanout.close() } }
  }, { signal, batchMs: () => BATCH_MS })

  const game = (uri: string, signal: AbortSignal) => live<GameAnswer>(signal, fanout => () => {
    const found = store.game(uri)
    for (const source of sources) {
      for (const id of source.game && source.asksFor?.([...new Set([uri, ...found?.ids ?? []])]) || []) {
        void fanout.ask(`${source.origin.id} ${id}`, async left => {
          for await (const row of source.game!(id, contextOf(source, left))) store.put(source, [row])
        })
      }
    }
    // A store that no id leads to can still have the game, under its name.
    for (const source of found && fanout.settled() ? sources : []) {
      if (!source.gamePage || !source.origin.isStore || found!.ids.some(id => id.startsWith(`${source.origin.id}:`))) continue
      void fanout.ask(`${source.origin.id} "${found!.title}"`, async left => {
        store.put(source, (await source.gamePage!({ search: found!.title, page: 1 }, contextOf(source, left)))?.games ?? [])
      })
    }
    return { game: found, sources: sourcesOf(fanout) }
  })

  /** What each search has shown last, in that order. */
  const searches = new Map<string, { at: number, uris: (string | undefined)[] }>()

  const gamePage = ({ pages, origins, ...question }: GamePageInput, signal: AbortSignal) => live<GamePage>(signal, (fanout, wake) => {
    const { search } = question
    const asked = sources.filter(({ origin, gamePage }) => gamePage && (!origins || origins.includes(origin.id)))
    const numbers = Array.from({ length: pages ?? 1 }, (_, index) => index + 1)
    const found = new Map<string, { uris: string[], hasMore: boolean }>()
    const key = (source: Source, page: number) => `${source.origin.id} ${page}`
    const searchKey = JSON.stringify([search, origins])
    const before = searches.get(searchKey)
    if (before && before.at < Date.now() - PLACES_MS) searches.delete(searchKey)
    // One page more is a question of its own. What the pages before it said is at hand, but not yet at its first answer.
    let held = Boolean(search) || numbers.length > 1
    setTimeout(() => { held = false; wake() }, HOLD_MS)

    for (const source of asked) {
      for (const page of numbers) {
        void fanout.ask(key(source, page), async left => {
          const answer = await source.gamePage!({ ...question, page }, contextOf(source, left))
          if (!answer) return
          store.put(source, answer.games)
          found.set(key(source, page), { uris: answer.games.map(({ uri }) => uri), hasMore: answer.hasMore })
        })
      }
    }

    return () => {
      if (held && !fanout.settled()) return undefined
      const distance = (uri: string | undefined) => closeness(store.game(uri ?? '')?.title ?? '', search ?? '')
      const places = numbers.flatMap(page => {
        // A shelf keeps the places of a store that is still out. Nobody knows how many games a search will find.
        const isOut = (source: Source) => !search && fanout.states.get(key(source, page))?.state === 'pending'
        const uris = interleave(asked.map(source => found.get(key(source, page))?.uris ?? Array<undefined>(isOut(source) ? PAGE_SIZE : 0).fill(undefined)))
        return search ? uris.sort((one, other) => distance(one) - distance(other)) : uris
      })
      // What a search has shown keeps its place, and what comes late goes behind it.
      const shown = search ? [...new Set([...searches.get(searchKey)?.uris ?? [], ...places])] : places
      if (search) searches.set(searchKey, { at: Date.now(), uris: shown })
      const games = shown.flatMap(uri => uri ? store.game(uri) ?? [] : [null])
      return {
        games: unique(games, game => game?.uri ?? Symbol()).filter(game => !game?.isHidden),
        hasMore: asked.some(source => found.get(key(source, numbers.length))?.hasMore),
        sources: sourcesOf(fanout),
      }
    }
  })

  return { game, gamePage }
}
