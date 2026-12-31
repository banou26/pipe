import type { AskState, Fanout } from '../../fanout/index.ts'
import type { Account, AnswerState, GameAnswer, GamePage, GamePageInput, Library, SourceAnswer } from '../generated/schema/types.generated.ts'
import type { GameRow, Source, SourceContext } from '../sources/types.ts'
import type { Accounts } from './accounts.ts'
import type { Store } from './store.ts'

import { createWakes, liveAnswers, openFanout } from '../../fanout/index.ts'
import { titleKey } from './identity.ts'
import { unique } from './merge.ts'

/** How often a page is told of news while many answers arrive. */
const BATCH_MS = 60
/** How long a search waits for all of its stores before it shows what it has, the closest title first. */
export const HOLD_MS = 1_500
/** The most games a store gives for one page. */
export const PAGE_SIZE = 36

const STATES: Record<string, AnswerState> = { NeedsExtension: 'NEEDS_EXTENSION', SignedOut: 'SIGNED_OUT' }

const answerState = (states: readonly AskState[]): AnswerState => {
  const failed = states.find(state => state.state === 'failed')
  if (failed?.state === 'failed') return STATES[(failed.error as Error | undefined)?.name ?? ''] ?? 'FAILED'
  return states.some(({ state }) => state === 'pending') ? 'PENDING' : 'ANSWERED'
}

/** One item of each list in turn. */
const interleave = <Item>(lists: readonly (readonly Item[])[]) =>
  Array.from({ length: Math.max(0, ...lists.map(({ length }) => length)) }, (_, rank) => lists.flatMap(list => rank < list.length ? [list[rank]!] : [])).flat()

const closeness = (title: string, search: string) => {
  const [found, asked] = [titleKey(title), titleKey(search)]
  return found === asked ? 0 : found.startsWith(asked) ? 1 : found.includes(asked) ? 2 : 3
}

export const createQuestions = ({ store, accounts, sources, contextOf }: {
  store: Store
  accounts: Pick<Accounts, 'of'>
  /** Those turned on now. */
  sources: () => readonly Source[]
  contextOf: (source: Source, signal: AbortSignal) => SourceContext
}) => {
  /** The answers of a question put to several sources, read again whenever the store or an ask changes. */
  const live = <Answer, Given>(signal: AbortSignal, onAnswer: (key: string, given: Given) => void, read: (fanout: Fanout<Given>) => Answer | undefined) => {
    const wakes = createWakes(store.onChange, { signal, batchMs: BATCH_MS })
    const fanout = openFanout<Given>({ onAnswer, onState: wakes.wake })
    return { wakes, fanout, answers: liveAnswers(wakes, () => read(fanout), fanout.close) }
  }

  const game = (uri: string, signal: AbortSignal) => {
    const asked = new Map<string, Source>()
    return live<GameAnswer, GameRow | GameRow[]>(signal, (key, given) => store.put(asked.get(key)!, [given].flat()), fanout => {
      const ask = (source: Source, what: string, answers: (context: SourceContext) => AsyncIterable<GameRow | GameRow[]>) => {
        const key = `${source.origin.id} ${what}`
        if (asked.has(key)) return
        asked.set(key, source)
        fanout.ask(key, left => answers(contextOf(source, left)))
      }
      const found = store.game(uri)
      for (const source of sources()) {
        for (const id of source.game && source.asksFor?.([...new Set([uri, ...found?.ids ?? []])]) || []) {
          ask(source, id, context => source.game!(id, context))
        }
      }
      // A store that no id leads to can still have the game, under its name.
      for (const source of found && fanout.settled() ? sources() : []) {
        if (!source.gamePage || !source.origin.isStore || found!.ids.some(id => id.startsWith(`${source.origin.id}:`))) continue
        ask(source, `"${found!.title}"`, async function* (context) {
          yield (await source.gamePage!({ search: found!.title, page: 1 }, context))?.games ?? []
        })
      }
      const states = Map.groupBy(fanout.states(), ([key]) => asked.get(key)!.origin.id)
      return { game: found, sources: [...states].map(([origin, asks]): SourceAnswer => ({ origin, state: answerState(asks.map(([, state]) => state)) })) }
    }).answers
  }

  const gamePage = ({ pages, origins, ...question }: GamePageInput, signal: AbortSignal) => {
    const { search } = question
    const asked = sources().filter(({ origin, gamePage }) => gamePage && (!origins || origins.includes(origin.id)))
    const numbers = Array.from({ length: pages ?? 1 }, (_, index) => index + 1)
    const found = new Map<string, { uris: string[], hasMore: boolean }>()
    const key = (source: Source, page: number) => `${source.origin.id} ${page}`
    let held = Boolean(search)
    let shown: (string | undefined)[] = []

    const { wakes, fanout, answers } = live<GamePage, { uris: string[], hasMore: boolean }>(signal, (key, answer) => { found.set(key, answer) }, ({ settled, states }) => {
      if (held && !settled()) return undefined
      const byKey = new Map(states())
      const distance = (uri: string | undefined) => closeness(store.game(uri ?? '')?.title ?? '', search ?? '')
      const places = numbers.flatMap(page => {
        // A shelf keeps the places of a store that is still out. Nobody knows how many games a search will find.
        const isOut = (source: Source) => !search && byKey.get(key(source, page))?.state === 'pending'
        const uris = interleave(asked.map(source => found.get(key(source, page))?.uris ?? Array<undefined>(isOut(source) ? PAGE_SIZE : 0).fill(undefined)))
        return search ? uris.sort((one, other) => distance(one) - distance(other)) : uris
      })
      // What a search has shown keeps its place, and what comes late goes behind it.
      shown = search ? [...new Set([...shown, ...places])] : places
      const games = shown.flatMap(uri => uri ? store.game(uri) ?? [] : [null])
      return {
        games: unique(games, game => game?.uri ?? Symbol()).filter(game => !game?.isHidden),
        hasMore: asked.some(source => found.get(key(source, numbers.length))?.hasMore),
        sources: asked.map(({ origin }) => ({ origin: origin.id, state: answerState(numbers.flatMap(page => byKey.get(`${origin.id} ${page}`) ?? [])) })),
      }
    })
    setTimeout(() => { held = false; wakes.wake() }, HOLD_MS)

    for (const source of asked) {
      for (const page of numbers) {
        fanout.ask(key(source, page), async function* (left) {
          const answer = await source.gamePage!({ ...question, page }, contextOf(source, left))
          if (!answer) return
          store.put(source, answer.games)
          yield { uris: answer.games.map(({ uri }) => uri), hasMore: answer.hasMore }
        })
      }
    }
    return answers
  }

  const library = (signal: AbortSignal) => {
    const asked = sources().filter(source => source.library)
    const byOrigin = new Map(asked.map(source => [source.origin.id, source]))
    const askedFor = new Map<string, Account>()
    return live<Library, GameRow[]>(signal, (key, rows) => store.put(byOrigin.get(key)!, rows), fanout => {
      for (const source of asked) {
        const account = accounts.of(source.origin.id)
        // Whoever signs in while the library is open is asked for theirs.
        if (account?.state !== 'SIGNED_IN' || askedFor.get(source.origin.id) === account) continue
        askedFor.set(source.origin.id, account)
        fanout.ask(source.origin.id, left => source.library!(contextOf(source, left)))
      }
      const byKey = new Map(fanout.states())
      return {
        games: store.games().filter(({ isOwned, isFollowed }) => isOwned || isFollowed),
        sources: asked.map(({ origin }) => {
          const state = accounts.of(origin.id)?.state ?? 'SIGNED_OUT'
          return { origin: origin.id, state: state === 'SIGNED_IN' ? answerState([byKey.get(origin.id)!]) : state === 'CHECKING' ? 'PENDING' : state }
        }),
      }
    }).answers
  }

  return { game, gamePage, library }
}
