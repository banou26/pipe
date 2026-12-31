import type { GamePageQuestion, GameRow, Source } from '../../../src/sources/types.ts'
import type { Choices } from '../../../src/worker/store.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { refusal } from '../../../src/sources/types.ts'
import { createQuestions, HOLD_MS } from '../../../src/worker/questions.ts'
import { createStore } from '../../../src/worker/store.ts'

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })
const row = (uri: string, title: string, more: Partial<GameRow> = {}): GameRow => ({ uri, title, developers: ['Maker'], listing: { url: `https://${uri}` }, ...more })

const source = (id: string, more: Partial<Source>, isStore = true): Source => ({
  origin: { id, name: id, url: `https://${id}.test`, isStore },
  asksFor: ids => ids.filter(known => known.startsWith(`${id}:`)),
  ...more,
})

/** What gives nothing: it ends after `ms`, or fails then. */
// oxlint-disable-next-line require-yield
const none = (ms: number, error?: Error) => async function* (): AsyncGenerator<never> {
  await wait(ms)
  if (error) throw error
}

/** A store whose pages are given as lists of titles, and which answers after `ms`. */
const shop = (id: string, pages: string[][], ms = 10) => source(id, {
  gamePage: async ({ page }: GamePageQuestion) => {
    await wait(ms)
    return { games: (pages[page - 1] ?? []).map(title => row(`${id}:${title.toLowerCase().replaceAll(' ', '-')}`, title, { developers: [title === 'Shared' ? 'Maker' : id] })), hasMore: page < pages.length }
  },
})

const setup = (sources: Source[]) => {
  const choices = { joined: [] as string[][], apart: [] as [string, string][], follows: new Set<string>(), hides: new Set<string>() } satisfies Choices
  const store = createStore(sources, () => choices)
  const abort = new AbortController()
  const questions = createQuestions({ store, sources: () => sources, contextOf: (_source, signal) => ({ fetch: async () => { signal.throwIfAborted(); return new Response() } }) as never })
  return { store, choices, abort, questions }
}

/** Every answer given within `ms`. */
const within = async <Answer>(ms: number, answers: AsyncIterable<Answer>) => {
  const given: Answer[] = []
  void (async () => { for await (const answer of answers) given.push(answer) })()
  await vi.advanceTimersByTimeAsync(ms)
  return given
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('a game fills in as sources answer, and an id one of them knows is asked of the next', async () => {
  const itch = vi.fn(async function* (id: string) { await wait(300); yield row('itch:maker.celeste', 'Celeste', { ids: ['itch:maker.celeste', id], developers: ['Else'] }) })
  const { questions, abort } = setup([
    source('gog', { game: async function* (id) { await wait(10); yield row(id, 'Celeste'); await wait(500); yield row(id, 'Celeste', { summary: 'Climb.' }) } }),
    source('gamesdb', { asksFor: ids => ids.filter(id => id.startsWith('gog:')), game: async function* () { await wait(100); yield { uri: 'gamesdb:7', title: 'Celeste', ids: ['gog:1', 'itch-id:5'] } } }, false),
    source('itch', { asksFor: ids => ids.filter(id => id.startsWith('itch-id:')), game: itch }),
  ])
  const answers = await within(2_000, questions.game('gog:1', abort.signal))
  expect(answers[0]).toMatchObject({ uri: 'gog:1', settled: false })
  expect(itch.mock.calls.map(([id]) => id)).toEqual(['itch-id:5'])
  expect(answers.at(-1)).toMatchObject({ _id: 'gog:1', uri: 'ag:(gamesdb:7,gog:1,itch:maker.celeste)', summary: 'Climb.', settled: true })
  expect(answers.at(-1)!.listings.map(({ origin }) => origin)).toEqual(['gog', 'itch'])
})

test('a game nobody knows is said to be none only once everyone answered', async () => {
  const { questions, abort } = setup([source('gog', { game: none(200) })])
  const answers = questions.game('gog:404', abort.signal)
  const given = await within(150, answers)
  expect(given).toEqual([])
  await vi.advanceTimersByTimeAsync(200)
  expect(given).toEqual([null])
})

test('entries named together in an address are one game', async () => {
  const known = (id: string) => source(id, { game: async function* (uri) { yield row(uri, id) } })
  const { questions, abort, store } = setup([known('gog'), known('itch')])
  const answers = await within(200, questions.game('ag:(gog:1,itch:a.b)', abort.signal))
  expect(answers.at(-1)).toMatchObject({ uri: 'ag:(gog:1,itch:a.b)', settled: true })
  expect(store.games()).toHaveLength(1)
})

test('a list takes one game of each store in turn, with a game in both once', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Shared', 'Three']]), shop('itch', [['Uno', 'Dos', 'Tres', 'Shared']], 50)])
  const answers = await within(400, questions.gamePage({}, abort.signal))
  expect(answers).toHaveLength(1)
  expect(answers[0]!.games.map(({ title }) => title)).toEqual(['One', 'Uno', 'Shared', 'Dos', 'Three', 'Tres'])
  expect(answers[0]!.games[2]!.uri).toBe('ag:(gog:shared,itch:shared)')
  expect(answers[0]!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'ANSWERED' }])
})

test('a slow store holds a list back for a moment only, and says it is still out', async () => {
  const { questions, abort } = setup([shop('gog', [['One']]), shop('itch', [['Uno']], 5_000)])
  const given = await within(HOLD_MS - 100, questions.gamePage({}, abort.signal))
  expect(given).toEqual([])
  await vi.advanceTimersByTimeAsync(300)
  expect(given.at(-1)).toMatchObject({ games: [{ title: 'One' }], sources: [{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'PENDING' }] })
  await vi.advanceTimersByTimeAsync(5_000)
  expect(given.at(-1)!.games.map(({ title }) => title)).toEqual(['One', 'Uno'])
})

test('a further page is added at the end, and there is more while one store has more', async () => {
  const stores = [shop('gog', [['One'], ['Two'], ['Three']]), shop('itch', [['Uno', 'Dos']])]
  const { questions, abort } = setup(stores)
  const first = (await within(200, questions.gamePage({ pages: 1 }, abort.signal))).at(-1)!
  const second = (await within(200, questions.gamePage({ pages: 2 }, abort.signal))).at(-1)!
  const third = (await within(200, questions.gamePage({ pages: 3 }, abort.signal))).at(-1)!
  expect(first.games.map(({ title }) => title)).toEqual(['One', 'Uno', 'Dos'])
  expect(second.games.map(({ title }) => title)).toEqual(['One', 'Uno', 'Dos', 'Two'])
  expect([first.hasMore, second.hasMore, third.hasMore]).toEqual([true, true, false])
})

test('a store that fails, refuses or cannot take the question says which, and the others still show', async () => {
  const refuses = (id: string, error: Error) => source(id, { gamePage: async () => { throw error } })
  const { questions, abort } = setup([
    refuses('down', Error('down')), refuses('closed', refusal('NeedsExtension')), refuses('private', refusal('SignedOut')),
    source('narrow', { gamePage: async () => null }), shop('gog', [['One']]), source('silent', {}),
  ])
  const page = (await within(200, questions.gamePage({}, abort.signal))).at(-1)!
  expect(page.games.map(({ title }) => title)).toEqual(['One'])
  expect(page.sources.map(({ origin, state }) => `${origin} ${state}`)).toEqual(['down FAILED', 'closed NEEDS_EXTENSION', 'private SIGNED_OUT', 'narrow ANSWERED', 'gog ANSWERED'])
})

test('a search shows the closest titles first, and asks only the stores it names', async () => {
  const asked = vi.fn()
  const { questions, abort } = setup([shop('gog', [['Moonlight', 'Under the Moon', 'Sun']]), shop('itch', [['MOON!', 'Moon Hunters']]), source('other', { gamePage: async () => { asked(); return null } })])
  const page = (await within(200, questions.gamePage({ search: 'moon', origins: ['gog', 'itch'] }, abort.signal))).at(-1)!
  expect(page.games.map(({ title }) => title)).toEqual(['MOON!', 'Moonlight', 'Moon Hunters', 'Under the Moon', 'Sun'])
  expect(asked).not.toHaveBeenCalled()
})

test('a hidden game leaves the lists at once and keeps its page', async () => {
  const { questions, abort, choices, store } = setup([shop('gog', [['One', 'Two']])])
  const given = await within(200, questions.gamePage({}, abort.signal))
  choices.hides.add('gog:one')
  store.changed()
  await vi.advanceTimersByTimeAsync(200)
  expect(given.map(({ games }) => games.length)).toEqual([2, 1])
  expect((await within(100, questions.game('gog:one', abort.signal))).at(-1)).toMatchObject({ title: 'One', isHidden: true })
})

test('the library is what the person owns anywhere or follows, as it is read', async () => {
  const owned = (uri: string) => row(uri, uri, { listing: { url: uri, isOwned: true } })
  const { questions, abort, choices, store } = setup([
    source('gog', { library: async function* () { await wait(100); yield [owned('gog:1')]; await wait(100); yield [owned('gog:2')] } }),
    source('itch', { library: none(0, refusal('SignedOut')) }),
  ])
  store.put({ origin: { id: 'itch', name: '', url: '', isStore: true } }, [row('itch:followed', 'Followed'), row('itch:seen', 'Seen')])
  choices.follows.add('itch:followed')
  const answers = await within(1_000, questions.library(abort.signal))
  expect(answers.at(-1)!.games.map(({ uri }) => uri)).toEqual(['itch:followed', 'gog:1', 'gog:2'])
  expect(answers.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'SIGNED_OUT' }])
  expect(answers.map(({ games }) => games.length)).toEqual([1, 1, 2, 3])
})

test('leaving a question ends its asks', async () => {
  let left: AbortSignal | undefined
  const { questions, abort } = setup([source('gog', { game: async function* (id) { yield row(id, 'One'); await wait(60_000) } })])
  const contexts = vi.fn((_source: Source, signal: AbortSignal) => { left = signal; return {} as never })
  const watched = createQuestions({ store: setup([]).store, sources: () => [source('gog', { game: none(60_000) })], contextOf: contexts })
  void within(0, watched.game('gog:1', abort.signal))
  void within(0, questions.game('gog:1', abort.signal))
  await vi.advanceTimersByTimeAsync(100)
  expect(left?.aborted).toBe(false)
  abort.abort()
  await vi.advanceTimersByTimeAsync(100)
  expect(left?.aborted).toBe(true)
})
