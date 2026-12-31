import type { AskState, Fanout } from '../../fanout/index.ts'
import type { AnswerState, Game, GamePage, GamePageInput, Library, SourceAnswer } from '../generated/schema/types.generated.ts'
import type { GameRow, Source, SourceContext } from '../sources/types.ts'
import type { Store } from './store.ts'

import { createWakes, liveAnswers, openFanout } from '../../fanout/index.ts'
import { titleKey } from './same-name.ts'

/** How often a page is told of news while many answers arrive. */
const BATCH_MS = 60
/** How long a list waits for all of its stores before it shows those that answered, so that it is not shuffled in view. */
export const HOLD_MS = 700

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

export const createQuestions = ({ store, sources, contextOf }: {
  store: Store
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
    store.address(uri)
    const asked = new Map<string, Source>()
    return live<Game | null, GameRow>(signal, (key, row) => store.put(asked.get(key)!, [row]), fanout => {
      const ids = store.ids(uri)
      for (const source of sources()) {
        for (const id of source.game && source.asksFor?.(ids) || []) {
          const key = `${source.origin.id} ${id}`
          if (asked.has(key)) continue
          asked.set(key, source)
          fanout.ask(key, left => source.game!(id, contextOf(source, left)))
        }
      }
      const settled = fanout.settled()
      const found = store.game(uri)
      return found ? { ...found, settled } : settled ? null : undefined
    }).answers
  }

  const gamePage = ({ pages, origins, ...input }: GamePageInput, signal: AbortSignal) => {
    const asked = sources().filter(({ origin, gamePage }) => gamePage && (!origins || origins.includes(origin.id)))
    const numbers = Array.from({ length: pages ?? 1 }, (_, index) => index + 1)
    const found = new Map<string, { uris: string[], hasMore: boolean }>()
    const key = (source: Source, page: number) => `${source.origin.id} ${page}`
    let held = true

    const { wakes, fanout, answers } = live<GamePage, { uris: string[], hasMore: boolean }>(signal, (key, answer) => { found.set(key, answer) }, ({ settled, states }) => {
      if (held && !settled()) return undefined
      const uris = numbers.flatMap(page => {
        const games = interleave(asked.map(source => found.get(key(source, page))?.uris ?? [])).flatMap(uri => store.game(uri) ?? [])
        return input.search ? games.sort((one, other) => closeness(one.title, input.search!) - closeness(other.title, input.search!)) : games
      })
      const byKey = new Map(states())
      return {
        games: [...new Map(uris.map(game => [game._id, game])).values()].filter(({ isHidden }) => !isHidden),
        hasMore: asked.some(source => found.get(key(source, numbers.length))?.hasMore),
        sources: asked.map(({ origin }) => ({ origin: origin.id, state: answerState(numbers.flatMap(page => byKey.get(`${origin.id} ${page}`) ?? [])) })),
      }
    })
    const timer = setTimeout(() => { held = false; wakes.wake() }, HOLD_MS)
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true })

    for (const source of asked) {
      for (const page of numbers) {
        fanout.ask(key(source, page), async function* (left) {
          const answer = await source.gamePage!({ ...input, page }, contextOf(source, left))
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
    const { fanout, answers } = live<Library, GameRow[]>(signal, (key, rows) => store.put(byOrigin.get(key)!, rows), ({ states }) => ({
      games: store.games().filter(({ isOwned, isFollowed }) => isOwned || isFollowed),
      sources: states().map(([origin, state]): SourceAnswer => ({ origin, state: answerState([state]) })),
    }))
    for (const source of asked) fanout.ask(source.origin.id, left => source.library!(contextOf(source, left)))
    return answers
  }

  return { game, gamePage, library }
}
