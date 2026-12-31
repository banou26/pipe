import type { Account, GamePage } from '../../../src/generated/schema/types.generated.ts'
import type { GamePageQuestion, GameRow, Source } from '../../../src/sources/types.ts'
import type { Choices } from '../../../src/worker/store.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { refusal } from '../../../src/sources/types.ts'
import { createQuestions, HOLD_MS, PAGE_SIZE } from '../../../src/worker/questions.ts'
import { createStore } from '../../../src/worker/store.ts'

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })
const row = (uri: string, title: string, more: Partial<GameRow> = {}): GameRow => ({ uri, title, developers: ['Maker'], listing: { url: `https://store.test/${uri}`, price: { amount: 5, fullAmount: 5, currency: 'USD' } }, ...more })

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
  const signals: AbortSignal[] = []
  const accounts = new Map<string, Account>()
  const questions = createQuestions({
    store,
    accounts: { of: origin => accounts.get(origin) },
    sources: () => sources,
    contextOf: (_source, signal) => { signals.push(signal); return {} as never },
  })
  const account = (origin: string, state: Account['state']) => { accounts.set(origin, { origin, state }); store.changed() }
  return { store, choices, abort, questions, account, signals }
}

/** The titles of a list in their places, `_` for one still kept. */
const titles = ({ games }: GamePage) => games.map(game => game?.title ?? '_')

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
  const byName = vi.fn(async () => null)
  const itch = vi.fn(async function* (id: string) { await wait(300); yield row('itch:maker.celeste', 'Celeste', { ids: ['itch:maker.celeste', id], developers: ['Else'] }) })
  const { questions, abort } = setup([
    source('gog', { game: async function* (id) { await wait(10); yield row(id, 'Celeste'); await wait(500); yield row(id, 'Celeste', { summary: 'Climb.' }) } }),
    source('gamesdb', { asksFor: ids => ids.filter(id => id.startsWith('gog:')), game: async function* () { await wait(100); yield { uri: 'gamesdb:7', title: 'Celeste', ids: ['gog:1', 'itch-id:5'] } } }, false),
    source('itch', { asksFor: ids => ids.filter(id => id.startsWith('itch-id:')), game: itch, gamePage: byName }),
  ])
  const answers = await within(2_000, questions.game('gog:1', abort.signal))
  expect(answers[0]).toEqual({ game: undefined, sources: [{ origin: 'gog', state: 'PENDING' }, { origin: 'gamesdb', state: 'PENDING' }] })
  expect(answers[1]).toMatchObject({ game: { uri: 'gog:1' }, sources: [{ state: 'PENDING' }, { state: 'PENDING' }] })
  expect(itch.mock.calls.map(([id]) => id)).toEqual(['itch-id:5'])
  expect(byName).not.toHaveBeenCalled()
  expect(answers.at(-1)).toMatchObject({ game: { uri: 'gog:1', summary: 'Climb.' }, sources: [{ origin: 'gog', state: 'ANSWERED' }, { origin: 'gamesdb', state: 'ANSWERED' }, { origin: 'itch', state: 'ANSWERED' }] })
  expect(answers.at(-1)!.game!.listings.map(({ origin }) => origin)).toEqual(['gog', 'itch'])
})

test('a game nobody knows is said to be none only once everyone answered', async () => {
  const { questions, abort } = setup([source('gog', { game: none(200) })])
  const answers = questions.game('gog:404', abort.signal)
  const given = await within(150, answers)
  expect(given).toEqual([{ sources: [{ origin: 'gog', state: 'PENDING' }] }])
  await vi.advanceTimersByTimeAsync(200)
  expect(given.at(-1)).toEqual({ sources: [{ origin: 'gog', state: 'ANSWERED' }] })
})

test('a store no id leads to is asked for the title, once the others are through', async () => {
  const asked = vi.fn()
  const byName = (id: string, titles: string[], more: Partial<Source> = {}) => source(id, {
    gamePage: async question => { asked(id, question); await wait(100); return { games: titles.map(title => row(`${id}:${title}`, title)), hasMore: true } },
    ...more,
  })
  const page = vi.fn(async function* (id: string) { yield row(id, 'Moon', { summary: 'From its page.' }) })
  const { questions, abort } = setup([
    byName('gog', ['Moon'], { game: async function* (id) { await wait(300); yield row(id, 'Moon') } }),
    byName('itch', ['Moon Hunters', 'Moon'], { game: page }),
    byName('shut', [], { gamePage: async () => { throw refusal('NeedsExtension') } }),
    byName('gamesdb', ['Moon'], { origin: { id: 'gamesdb', name: '', url: '', isStore: false } }),
  ])
  const given = await within(400, questions.game('gog:1', abort.signal))
  expect(given.at(-1)).toMatchObject({ game: { listings: [{ origin: 'gog' }] }, sources: [{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'PENDING' }, { origin: 'shut' }] })
  expect(asked.mock.calls).toEqual([['itch', { search: 'Moon', page: 1 }]])
  await vi.advanceTimersByTimeAsync(500)
  expect(given.at(-1)).toMatchObject({ game: { summary: 'From its page.', listings: [{ origin: 'gog' }, { origin: 'itch', uri: 'itch:Moon' }] }, sources: [{ origin: 'gog' }, { origin: 'itch', state: 'ANSWERED' }, { origin: 'shut', state: 'NEEDS_EXTENSION' }] })
  expect(page.mock.calls.map(([id]) => id)).toEqual(['itch:Moon'])
  expect(asked).toHaveBeenCalledTimes(1)
})

test('a list takes one game of each store in turn, with a game in both once', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Shared', 'Three']]), shop('itch', [['Uno', 'Dos', 'Tres', 'Shared']], 50)])
  const answers = await within(400, questions.gamePage({}, abort.signal))
  expect(titles(answers.at(-1)!)).toEqual(['One', 'Uno', 'Shared', 'Dos', 'Three', 'Tres'])
  expect(answers.at(-1)!.games[2]!.listings.map(({ uri }) => uri)).toEqual(['gog:shared', 'itch:shared'])
  expect(answers.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'ANSWERED' }])
})

test('a shelf keeps the places of a store that is still out, so that nothing moves when it answers', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Two']]), shop('itch', [['Uno', 'Dos']], 5_000)])
  const given = await within(200, questions.gamePage({}, abort.signal))
  expect(titles(given[0]!)).toEqual(Array(2 * PAGE_SIZE).fill('_'))
  expect(titles(given.at(-1)!).slice(0, 5)).toEqual(['One', '_', 'Two', '_', '_'])
  expect(given.at(-1)!.games).toHaveLength(2 + PAGE_SIZE)
  expect(given.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'PENDING' }])
  await vi.advanceTimersByTimeAsync(5_000)
  expect(titles(given.at(-1)!)).toEqual(['One', 'Uno', 'Two', 'Dos'])
})

test('a search waits for its stores a moment, and what comes after that goes behind what was shown', async () => {
  const stores = (ms: number) => [shop('gog', [['Moonlight', 'Sun']]), shop('itch', [['Moon', 'Moonrise']], ms)]
  const inTime = setup(stores(HOLD_MS - 100))
  const given = await within(HOLD_MS - 200, inTime.questions.gamePage({ search: 'moon' }, inTime.abort.signal))
  expect(given).toEqual([])
  await vi.advanceTimersByTimeAsync(300)
  expect(given.map(titles)).toEqual([['Moon', 'Moonlight', 'Moonrise', 'Sun']])

  const late = setup(stores(5_000))
  const answers = await within(HOLD_MS + 100, late.questions.gamePage({ search: 'moon' }, late.abort.signal))
  expect(titles(answers.at(-1)!)).toEqual(['Moonlight', 'Sun'])
  await vi.advanceTimersByTimeAsync(5_000)
  expect(titles(answers.at(-1)!)).toEqual(['Moonlight', 'Sun', 'Moon', 'Moonrise'])
})

test('a further page is added at the end, and there is more while one store has more', async () => {
  const stores = [shop('gog', [['One'], ['Two'], ['Three']]), shop('itch', [['Uno', 'Dos']])]
  const { questions, abort } = setup(stores)
  const first = (await within(200, questions.gamePage({ pages: 1 }, abort.signal))).at(-1)!
  const second = (await within(200, questions.gamePage({ pages: 2 }, abort.signal))).at(-1)!
  const third = (await within(200, questions.gamePage({ pages: 3 }, abort.signal))).at(-1)!
  expect(titles(first)).toEqual(['One', 'Uno', 'Dos'])
  expect(titles(second)).toEqual(['One', 'Uno', 'Dos', 'Two'])
  expect([first.hasMore, second.hasMore, third.hasMore]).toEqual([true, true, false])
})

test('a store that fails, refuses or cannot take the question says which, and the others still show', async () => {
  const refuses = (id: string, error: Error) => source(id, { gamePage: async () => { throw error } })
  const { questions, abort } = setup([
    refuses('down', Error('down')), refuses('closed', refusal('NeedsExtension')), refuses('private', refusal('SignedOut')),
    source('narrow', { gamePage: async () => null }), shop('gog', [['One']]), source('silent', {}),
  ])
  const page = (await within(200, questions.gamePage({}, abort.signal))).at(-1)!
  expect(titles(page)).toEqual(['One'])
  expect(page.sources.map(({ origin, state }) => `${origin} ${state}`)).toEqual(['down FAILED', 'closed NEEDS_EXTENSION', 'private SIGNED_OUT', 'narrow ANSWERED', 'gog ANSWERED'])
})

test('a search shows the closest titles first, and asks only the stores it names', async () => {
  const asked = vi.fn()
  const { questions, abort } = setup([shop('gog', [['Moonlight', 'Under the Moon', 'Sun']]), shop('itch', [['MOON!', 'Moon Hunters']]), source('other', { gamePage: async () => { asked(); return null } })])
  const page = (await within(200, questions.gamePage({ search: 'moon', origins: ['gog', 'itch'] }, abort.signal))).at(-1)!
  expect(titles(page)).toEqual(['MOON!', 'Moonlight', 'Moon Hunters', 'Under the Moon', 'Sun'])
  expect(asked).not.toHaveBeenCalled()
})

test('a hidden game leaves the lists at once and keeps its page', async () => {
  const { questions, abort, choices, store } = setup([shop('gog', [['One', 'Two']])])
  const given = await within(200, questions.gamePage({}, abort.signal))
  choices.hides.add('gog:one')
  store.changed()
  await vi.advanceTimersByTimeAsync(200)
  expect(given.map(titles).slice(-2)).toEqual([['One', 'Two'], ['Two']])
  expect((await within(100, questions.game('gog:one', abort.signal))).at(-1)!.game).toMatchObject({ title: 'One', isHidden: true })
})

test('the library is what the person owns anywhere or follows, as it is read', async () => {
  const owned = (uri: string) => row(uri, uri, { listing: { url: `https://store.test/${uri}`, isOwned: true } })
  const { questions, abort, choices, store, account } = setup([
    source('gog', { library: async function* () { await wait(100); yield [owned('gog:1')]; await wait(100); yield [owned('gog:2')] } }),
    source('itch', { library: none(0, refusal('SignedOut')) }),
  ])
  account('gog', 'SIGNED_IN')
  account('itch', 'SIGNED_IN')
  store.put({ origin: { id: 'itch', name: '', url: '', isStore: true } }, [row('itch:followed', 'Followed'), row('itch:seen', 'Seen')])
  choices.follows.add('itch:followed')
  const answers = await within(1_000, questions.library(abort.signal))
  expect(answers.at(-1)!.games.map(({ uri }) => uri)).toEqual(['itch:followed', 'gog:1', 'gog:2'])
  expect(answers.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'SIGNED_OUT' }])
  expect(answers.map(({ games }) => games.length)).toEqual([1, 1, 2, 3])
})

test('a store is asked for the library of whoever is signed in, each time someone signs in', async () => {
  const library = vi.fn(async function* () { yield [] })
  const { questions, abort, account } = setup([source('gog', { library }), source('itch', { library })])
  const given = await within(200, questions.library(abort.signal))
  expect(library).not.toHaveBeenCalled()
  account('gog', 'CHECKING')
  account('itch', 'FAILED')
  await vi.advanceTimersByTimeAsync(200)
  expect(given.at(-1)!.sources.map(({ state }) => state)).toEqual(['PENDING', 'FAILED'])
  account('gog', 'SIGNED_IN')
  await vi.advanceTimersByTimeAsync(200)
  expect(given.at(-1)!.sources.map(({ state }) => state)).toEqual(['ANSWERED', 'FAILED'])
  expect(library).toHaveBeenCalledTimes(1)
  account('gog', 'SIGNED_IN')
  await vi.advanceTimersByTimeAsync(200)
  expect(library).toHaveBeenCalledTimes(2)
})

test('leaving a question ends its asks', async () => {
  const { questions, abort, signals } = setup([source('gog', { game: none(60_000) })])
  void within(0, questions.game('gog:1', abort.signal))
  await vi.advanceTimersByTimeAsync(100)
  expect(signals.map(({ aborted }) => aborted)).toEqual([false])
  abort.abort()
  await vi.advanceTimersByTimeAsync(100)
  expect(signals.map(({ aborted }) => aborted)).toEqual([true])
})
