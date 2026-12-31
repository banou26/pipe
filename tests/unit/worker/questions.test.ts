import type { Shelf } from '../../../src/generated/schema/types.generated.ts'
import type { GamePageQuestion, GameRow, Source } from '../../../src/sources/types.ts'
import type { Choices } from '../../../src/worker/store.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { refusal } from '../../../src/sources/types.ts'
import { createQuestions, HOLD_MS, PAGE_SIZE, SHELF_SIZE } from '../../../src/worker/questions.ts'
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

/** A store with a list of what is popular and one of what is on sale, each answering after its own time or failing then. */
const market = (id: string, popular: [titles: string[] | Error, ms: number], onSale: [titles: string[] | Error, ms: number]) => source(id, {
  gamePage: async ({ price }: GamePageQuestion) => {
    const [titles, ms] = price ? onSale : popular
    await wait(ms)
    if (titles instanceof Error) throw titles
    return { games: titles.map(title => row(`${id}:${title.toLowerCase()}`, title)), hasMore: true }
  },
})
const SHELVES = [{ sort: 'POPULAR' }, { price: 'ON_SALE' }] as const

const setup = (sources: Source[]) => {
  const choices = { joined: [] as string[][], apart: [] as [string, string][], follows: new Set<string>(), hides: new Set<string>() } satisfies Choices
  const store = createStore(sources, () => choices)
  const abort = new AbortController()
  const signals: AbortSignal[] = []
  const questions = createQuestions({
    store,
    sources,
    contextOf: (_source, signal) => { signals.push(signal); return {} as never },
  })
  return { store, choices, abort, questions, signals }
}

/** The titles of a list in their places, `_` for one still kept. */
const titles = ({ games }: Pick<Shelf, 'games'>) => games.map(game => game?.title ?? '_')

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

test('a store that only the title leads to is not kept waiting by a slow place', async () => {
  const itch = vi.fn(async () => ({ games: [row('itch:a.moon', 'Moon')], hasMore: false }))
  const { questions, abort } = setup([
    source('gog', { game: async function* (id) { yield row(id, 'Moon') } }),
    source('gamesdb', { asksFor: ids => ids.filter(id => id.startsWith('gog:')), game: none(20_000) }, false),
    source('itch', { gamePage: itch }),
  ])
  const given = await within(HOLD_MS - 100, questions.game('gog:1', abort.signal))
  expect(itch).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(400)
  expect(given.at(-1)).toMatchObject({ game: { listings: [{ origin: 'gog' }, { origin: 'itch' }] }, sources: [{ state: 'ANSWERED' }, { origin: 'gamesdb', state: 'PENDING' }, { state: 'ANSWERED' }] })
})

test('a list takes one game of each store in turn, with a game in both once', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Shared', 'Three']]), shop('itch', [['Uno', 'Dos', 'Tres', 'Shared']], 50)])
  const answers = await within(400, questions.gamePage({}, abort.signal))
  expect(titles(answers.at(-1)!)).toEqual(['One', 'Uno', 'Shared', 'Dos', 'Three', 'Tres'])
  expect(answers.at(-1)!.games[2]!.listings.map(({ uri }) => uri)).toEqual(['gog:shared', 'itch:shared'])
  expect(answers.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'ANSWERED' }])
})

test('a game that a second store brings too stays where it stands, and stands there again for whoever comes back', async () => {
  const { questions, abort } = setup([shop('gog', [['Shared', 'One', 'Two']], 300), shop('itch', [['Shared', 'Uno']], 100), shop('steam', [['Eins', 'Shared']], 200)])
  const given = (await within(1_000, questions.gamePage({}, abort.signal))).map(titles)
  const places = given.map(titles => titles.indexOf('Shared')).filter(place => place >= 0)
  expect(new Set(places)).toEqual(new Set([1]))
  expect(given.at(-1)).toEqual(['One', 'Shared', 'Eins', 'Two', 'Uno'])
  for (const again of await within(1_000, questions.gamePage({}, abort.signal))) expect(titles(again)).toEqual(given.at(-1))
  // The list of one store alone never lacks what another one has too.
  const alone = (await within(1_000, questions.gamePage({ origins: ['gog'] }, abort.signal))).map(titles)
  expect(alone.at(-1)).toEqual(['Shared', 'One', 'Two'])
  for (const titles of alone) expect(['_', 'Shared']).toContain(titles[0])
})

test('a game that one store drops stays in the list, where another one still has it', async () => {
  const [gog, steam] = [shop('gog', [['Shared', 'One']]), shop('steam', [['Uno', 'Shared']], 50)]
  const { questions, abort } = setup([gog, steam])
  const visit = async () => (await within(400, questions.gamePage({}, abort.signal))).map(titles)
  expect((await visit()).at(-1)).toEqual(['Shared', 'Uno', 'One'])
  gog.gamePage = shop('gog', [['One']], 100).gamePage!
  const again = await visit()
  for (const titles of again) expect(titles).toContain('Shared')
  expect(again.at(-1)).toEqual(['One', 'Uno', 'Shared'])
})

test('a game that goes from the second page of a store to the first one stays in the list', async () => {
  const gog = shop('gog', [['One', 'Two'], ['Three', 'Four']])
  const { questions, abort } = setup([gog])
  const visit = async () => titles((await within(400, questions.gamePage({ pages: 2 }, abort.signal))).at(-1)!)
  expect(await visit()).toEqual(['One', 'Two', 'Three', 'Four'])
  gog.gamePage = shop('gog', [['Three', 'One'], ['Two', 'Four']]).gamePage!
  expect(await visit()).toEqual(['Three', 'One', 'Two', 'Four'])
})

test('a list keeps the places of a store that is still out, so that nothing moves when it answers', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Two']]), shop('itch', [['Uno', 'Dos']], 5_000)])
  const given = await within(200, questions.gamePage({}, abort.signal))
  expect(titles(given[0]!)).toEqual(Array(2 * PAGE_SIZE).fill('_'))
  expect(titles(given.at(-1)!).slice(0, 5)).toEqual(['One', '_', 'Two', '_', '_'])
  expect(given.at(-1)!.games).toHaveLength(2 + PAGE_SIZE)
  expect(given.at(-1)!.sources).toEqual([{ origin: 'gog', state: 'ANSWERED' }, { origin: 'itch', state: 'PENDING' }])
  await vi.advanceTimersByTimeAsync(5_000)
  expect(titles(given.at(-1)!)).toEqual(['One', 'Uno', 'Two', 'Dos'])
})

test('a store has a game on the first shelf it has it for, also when the list of the second one comes first', async () => {
  const { questions, abort } = setup([market('gog', [['One', 'Two'], 300], [['One', 'Three'], 10])])
  const given = (await within(1_000, questions.shelves(SHELVES, abort.signal))).map(shelves => shelves.map(titles))
  expect(given.at(-1)).toEqual([['One', 'Two'], ['Three']])
  for (const [, onSale] of given) expect(onSale).not.toContain('One')
})

test('a game that stands on a shelf stays there when a slower store has it for another one, also for whoever comes back', async () => {
  const { questions, abort } = setup([market('gog', [['Shared', 'One'], 300], [['Two'], 300]), market('steam', [['Eins'], 100], [['Shared', 'Zwei'], 100])])
  const given = (await within(1_000, questions.shelves(SHELVES, abort.signal))).map(shelves => shelves.map(titles))
  expect(given.at(-1)).toEqual([['One', 'Eins'], ['Two', 'Shared', 'Zwei']])
  const places = given.flatMap(shelves => shelves.map(titles => titles.indexOf('Shared')))
  expect(new Set(places)).toEqual(new Set([-1, 1]))
  for (const again of await within(1_000, questions.shelves(SHELVES, abort.signal))) expect(again.map(titles)).toEqual(given.at(-1))
})

test('each store has its places on a shelf, and no shelf waits for a slow one', async () => {
  const many = (name: string) => Array.from({ length: PAGE_SIZE }, (_, index) => `${name} ${index}`)
  const { questions, abort } = setup([market('gog', [many('One'), 5_000], [many('Two'), 5_000]), market('steam', [many('Eins'), 100], [['Zwei'], 100])])
  const given = await within(300, questions.shelves(SHELVES, abort.signal))
  expect(given[0]!.map(titles)).toEqual(SHELVES.map(() => Array(2 * SHELF_SIZE).fill('_')))
  const [popular, onSale] = given.at(-1)!.map(titles)
  expect([popular!.length, popular!.slice(0, 4)]).toEqual([2 * SHELF_SIZE, ['_', 'Eins 0', '_', 'Eins 1']])
  expect([onSale!.length, onSale!.slice(0, 3)]).toEqual([SHELF_SIZE + 1, ['_', 'Zwei', '_']])
  await vi.advanceTimersByTimeAsync(5_000)
  expect(titles(given.at(-1)![0]!).slice(0, 4)).toEqual(['One 0', 'Eins 0', 'One 1', 'Eins 1'])
})

test('a store that fails for one shelf still fills the next', async () => {
  const { questions, abort } = setup([market('gog', [Error('down'), 100], [['One'], 10])])
  const given = await within(1_000, questions.shelves(SHELVES, abort.signal))
  expect(given.at(-1)!.map(titles)).toEqual([[], ['One']])
  expect(given.at(-1)!.map(({ sources }) => sources)).toEqual([[{ origin: 'gog', state: 'FAILED' }], [{ origin: 'gog', state: 'ANSWERED' }]])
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

test('the time for the slower stores begins with the first answer, so that a slow start leaves none of them out', async () => {
  const { questions, abort } = setup([shop('gog', [['Moon']], 3_000), shop('itch', [['Moonrise']], 3_000 + HOLD_MS - 100), shop('steam', [['Moonlight']], 3_000 + HOLD_MS + 500)])
  const given = await within(3_000 + HOLD_MS - 50, questions.gamePage({ search: 'moon' }, abort.signal))
  expect(given).toEqual([])
  await vi.advanceTimersByTimeAsync(200)
  expect(given.map(titles)).toEqual([['Moon', 'Moonrise']])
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

test('a store that has no game for a page is at its end, whatever it says', async () => {
  const { questions, abort } = setup([shop('gog', [['One'], [], ['Three']])])
  const more = async (pages: number) => (await within(200, questions.gamePage({ pages }, abort.signal))).at(-1)!.hasMore
  expect([await more(1), await more(2)]).toEqual([true, false])
})

test('a further page takes nothing away that is shown, and keeps places for the stores that have one', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Two'], ['Five']], 300), shop('itch', [['Uno', 'Dos'], ['Cinco']], 400), shop('steam', [['Eins']])])
  const shown = ['One', 'Uno', 'Eins', 'Two', 'Dos']
  expect(titles((await within(1_000, questions.gamePage({ pages: 1 }, abort.signal))).at(-1)!)).toEqual(shown)
  const further = (await within(1_000, questions.gamePage({ pages: 2 }, abort.signal))).map(titles)
  expect(further[0]).toEqual([...shown, ...Array(2 * PAGE_SIZE).fill('_')])
  expect(further.map(titles => titles.slice(0, 5))).toEqual(further.map(() => shown))
  expect(further.at(-1)).toEqual([...shown, 'Five', 'Cinco'])
})

test('whoever comes back to a list finds all of it at once, while its stores are asked anew', async () => {
  const { questions, abort } = setup([shop('gog', [['One', 'Two']], 300), shop('itch', [['Uno']], 5_000), source('narrow', { gamePage: async () => { await wait(300); return null } })])
  await within(6_000, questions.gamePage({ sort: 'NEW' }, abort.signal))
  const [back] = await within(100, questions.gamePage({ sort: 'NEW' }, abort.signal))
  expect(titles(back!)).toEqual(['One', 'Uno', 'Two'])
  expect(back!.sources.map(({ state }) => state)).toEqual(['PENDING', 'PENDING', 'PENDING'])
  // Another list is another question.
  const [other] = await within(100, questions.gamePage({ sort: 'POPULAR' }, abort.signal))
  expect(titles(other!)).toEqual(Array(3 * PAGE_SIZE).fill('_'))
})

test('what a search has shown keeps its place on a further page', async () => {
  const { questions, abort } = setup([shop('gog', [['Moonlight', 'Under the Moon'], ['Moon Hunters']]), shop('itch', [['Moon', 'Moonrise']], HOLD_MS + 500)])
  const ask = async (pages: number) => titles((await within(5_000, questions.gamePage({ search: 'moon', pages }, abort.signal))).at(-1)!)
  expect(await ask(1)).toEqual(['Moonlight', 'Under the Moon', 'Moon', 'Moonrise'])
  expect(await ask(2)).toEqual(['Moonlight', 'Under the Moon', 'Moon', 'Moonrise', 'Moon Hunters'])
})

test('a search keeps its places for whoever comes back soon, and later the closest title is first again', async () => {
  let ms = HOLD_MS + 500
  const { questions, abort } = setup([shop('gog', [['Moonlight', 'Sun']]), source('itch', { gamePage: question => shop('itch', [['Moon']], ms).gamePage!(question, {} as never) })])
  const ask = async (question = {}) => titles((await within(5_000, questions.gamePage({ search: 'moon', ...question }, abort.signal))).at(-1)!)
  expect(await ask()).toEqual(['Moonlight', 'Sun', 'Moon'])
  ms = 10
  expect(await ask()).toEqual(['Moonlight', 'Sun', 'Moon'])
  // Each question has places of its own.
  expect(await ask({ search: 'sun' })).toEqual(['Sun', 'Moonlight', 'Moon'])
  expect(await ask({ origins: ['itch'] })).toEqual(['Moon'])
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(await ask()).toEqual(['Moon', 'Moonlight', 'Sun'])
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

test('leaving a question ends its asks', async () => {
  const { questions, abort, signals } = setup([source('gog', { game: none(60_000) })])
  void within(0, questions.game('gog:1', abort.signal))
  await vi.advanceTimersByTimeAsync(100)
  expect(signals.map(({ aborted }) => aborted)).toEqual([false])
  abort.abort()
  await vi.advanceTimersByTimeAsync(100)
  expect(signals.map(({ aborted }) => aborted)).toEqual([true])
})
