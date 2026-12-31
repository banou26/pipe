import type { Library } from '../../../src/generated/schema/types.generated.ts'
import type { GameRow, Source } from '../../../src/sources/types.ts'
import type { LibraryCopies } from '../../../src/worker/library.ts'
import type { Choices } from '../../../src/worker/store.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { refusal } from '../../../src/sources/types.ts'
import { createAccounts } from '../../../src/worker/accounts.ts'
import { createLibrary } from '../../../src/worker/library.ts'
import { createStore } from '../../../src/worker/store.ts'

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })
const owned = (uri: string, title = uri): GameRow => ({ uri, title, listing: { url: `https://store.test/${uri}`, isOwned: true } })

const setup = (libraries: Record<string, NonNullable<Source['library']>>, kept: Record<string, GameRow[]> = {}, cards?: Source['cards']) => {
  let isSignedIn = true
  let refused: Error | undefined
  const sources = Object.entries(libraries).map(([id, library]): Source => ({
    origin: { id, name: id, url: `https://${id}.test`, isStore: true },
    account: { signInUrl: '', sessionUrl: '', domains: [], check: async () => { await wait(10); if (refused) throw refused; return isSignedIn ? {} : null } },
    library,
    ...cards && { cards },
  }))
  const signals: AbortSignal[] = []
  const contextOf = (_source: Source, signal: AbortSignal) => { signals.push(signal); return {} as never }
  const choices = { joined: [], apart: [], follows: new Set<string>(), hides: new Set<string>() } satisfies Choices
  const store = createStore(sources, () => choices)
  const accounts = createAccounts(sources, contextOf)
  const copies = {
    read: vi.fn<LibraryCopies['read']>(async origin => kept[origin] ?? []),
    write: vi.fn<LibraryCopies['write']>(async (origin, rows) => { kept[origin] = [...rows] }),
  }
  const library = createLibrary({ sources, accounts, store, contextOf, copies })
  const abort = new AbortController()
  /** Every answer from now on. */
  const watch = () => {
    const given: Library[] = []
    void (async () => { for await (const answer of library(abort.signal)) given.push(answer) })()
    return given
  }
  return { sources, store, choices, accounts, copies, kept, abort, watch, signals, signOut: () => { isSignedIn = false }, refuse: (error?: Error) => { refused = error } }
}
const uris = (library: Library | undefined) => library?.games.map(({ uri }) => uri)
const states = (library: Library | undefined) => library?.sources.map(({ origin, state }) => `${origin} ${state}`)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('the library is what the person owns anywhere or follows, as it is read', async () => {
  const { accounts, store, sources, choices, watch } = setup({
    gog: async function* () { await wait(1_000); yield [owned('gog:1')]; await wait(1_000); yield [owned('gog:2')] },
    // oxlint-disable-next-line require-yield
    itch: async function* () { await wait(2_700); throw refusal('SignedOut') },
  })
  store.put(sources[1]!, [{ uri: 'itch:followed', title: 'Followed' }, { uri: 'itch:seen', title: 'Seen' }])
  choices.follows.add('itch:followed')
  const given = watch()
  await vi.advanceTimersByTimeAsync(0)
  expect(uris(given.at(-1))).toEqual(['itch:followed'])
  expect(states(given.at(-1))).toEqual([])
  accounts.link('gog', true)
  accounts.link('itch', true)
  const late = watch()
  await vi.advanceTimersByTimeAsync(0)
  expect(states(late.at(-1))).toEqual(['gog PENDING', 'itch PENDING'])
  await vi.advanceTimersByTimeAsync(1_300)
  expect(uris(given.at(-1))).toEqual(['itch:followed', 'gog:1'])
  expect(states(given.at(-1))).toEqual(['gog PENDING', 'itch PENDING'])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(uris(given.at(-1))).toEqual(['itch:followed', 'gog:1', 'gog:2'])
  expect(states(given.at(-1))).toEqual(['gog ANSWERED', 'itch PENDING'])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(states(given.at(-1))).toEqual(['gog ANSWERED', 'itch SIGNED_OUT'])
})

test('a store is read once for a sign-in, however many look, and again after the next', async () => {
  const read = vi.fn(async function* () { yield [owned('gog:1')] })
  const { accounts, watch } = setup({ gog: read })
  watch()
  void accounts.check('gog')
  await vi.advanceTimersByTimeAsync(500)
  accounts.link('gog', true)
  const late = watch()
  await vi.advanceTimersByTimeAsync(500)
  expect(uris(late.at(-1))).toEqual(['gog:1'])
  expect(read).toHaveBeenCalledTimes(1)
  void accounts.check('gog')
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenCalledTimes(2)
})

test('the last library stands in until the store has answered, and says nothing the store has said since', async () => {
  const kept = { gog: [owned('gog:1', 'Old name'), owned('gog:gone')] }
  const { accounts, store, sources, copies, watch } = setup({ gog: async function* () { await wait(1_000); yield [owned('gog:1', 'New name'), owned('gog:2')] } }, kept)
  store.put(sources[0]!, [{ uri: 'gog:1', title: 'New name', listing: { url: 'https://store.test/1' } }])
  const given = watch()
  accounts.link('gog', true)
  await vi.advanceTimersByTimeAsync(500)
  expect(given.at(-1)!.games.map(({ title }) => title)).toEqual(['New name', 'gog:gone'])
  expect(states(given.at(-1))).toEqual(['gog PENDING'])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(uris(given.at(-1))).toEqual(['gog:1', 'gog:2'])
  expect(copies.write.mock.calls.map(([origin, rows]) => [origin, rows.map(({ uri }) => uri)])).toEqual([['gog', ['gog:1', 'gog:2']]])
})

test('a library that broke off keeps every game, and leaves the last whole one on the device', async () => {
  const { accounts, copies, watch } = setup({ gog: async function* () { yield [owned('gog:1')]; throw Error('down') } }, { gog: [owned('gog:2')] })
  const given = watch()
  accounts.link('gog', true)
  await vi.advanceTimersByTimeAsync(500)
  expect(uris(given.at(-1))!.sort()).toEqual(['gog:1', 'gog:2'])
  expect(states(given.at(-1))).toEqual(['gog FAILED'])
  expect(copies.write).not.toHaveBeenCalled()
})

test('whoever looks again gives a store another try that broke off or needed something of the person, and not one that nobody is signed in to', async () => {
  let isDown = true
  const { accounts, watch, refuse, signOut, signals } = setup({ gog: async function* () { yield [owned('gog:1')]; if (isDown) throw Error('down'); yield [owned('gog:2')] } })
  const look = async () => {
    const given = watch()
    await vi.advanceTimersByTimeAsync(1_000)
    return [uris(given.at(-1)), states(given.at(-1))]
  }
  accounts.link('gog', true)
  expect(await look()).toEqual([['gog:1'], ['gog FAILED']])
  isDown = false
  expect(await look()).toEqual([['gog:1', 'gog:2'], ['gog ANSWERED']])
  for (const [name, state] of [['NeedsExtension', 'NEEDS_EXTENSION'], ['NeedsVisit', 'NEEDS_VISIT']] as const) {
    refuse(refusal(name))
    void accounts.check('gog')
    expect(await look()).toEqual([['gog:1', 'gog:2'], [`gog ${state}`]])
    refuse()
    expect(await look()).toEqual([['gog:1', 'gog:2'], ['gog ANSWERED']])
  }
  signOut()
  void accounts.check('gog')
  expect(await look()).toEqual([['gog:1', 'gog:2'], ['gog SIGNED_OUT']])
  const asked = signals.length
  await look()
  expect(signals).toHaveLength(asked)
})

test('the stores of followed games are asked once what they say now, and again where they did not answer', async () => {
  let isDown = true
  const cards = vi.fn(async function* (asked: readonly string[]): AsyncGenerator<GameRow[]> {
    if (isDown) throw Error('down')
    yield asked.map(uri => ({ uri, title: 'Now', listing: { url: 'https://store.test', price: { amount: 5, fullAmount: 5, currency: 'USD' } } }))
  })
  const { store, sources, choices, watch } = setup({ gog: async function* () {}, itch: async function* () {} }, {}, cards)
  const kept = (uri: string, title: string) => ({ uri, title, listing: { url: 'https://store.test' } })
  store.put(sources[0]!, [kept('gog:1', 'Then'), kept('gog:2', 'Seen'), kept('gog:3', 'Hidden')])
  store.put(sources[1]!, [kept('itch:a.b', 'Then too')])
  choices.follows.add('gog:1').add('itch:a.b')
  choices.hides.add('gog:3')
  watch()
  await vi.advanceTimersByTimeAsync(500)
  isDown = false
  const given = watch()
  watch()
  await vi.advanceTimersByTimeAsync(500)
  const now = { title: 'Now', listings: [{ price: { amount: 5 } }] }
  expect(given.at(-1)!.games).toMatchObject([now, { title: 'Hidden', isHidden: true }, now])
  expect(cards.mock.calls.map(([asked]) => asked)).toEqual([['gog:1'], ['itch:a.b'], ['gog:1'], ['itch:a.b']])
})

test('the more games there are, the longer news waits for more', async () => {
  const { accounts, watch } = setup({ gog: async function* () {
    for (let page = 0; page < 30; page++) { await wait(200); yield Array.from({ length: 100 }, (_, index) => owned(`gog:${page * 100 + index}`)) }
  } })
  accounts.link('gog', true)
  const given = watch()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(given.at(-1)!.games).toHaveLength(3_000)
  expect(given.length).toBeLessThan(15)
})

test('a session that has ended keeps the library as it was, and an account taken out leaves nothing', async () => {
  const { accounts, kept, watch, signOut } = setup({ gog: async function* () { yield [owned('gog:1')] } })
  const given = watch()
  accounts.link('gog', true)
  await vi.advanceTimersByTimeAsync(500)
  signOut()
  void accounts.check('gog')
  await vi.advanceTimersByTimeAsync(500)
  expect([uris(given.at(-1)), states(given.at(-1))]).toEqual([['gog:1'], ['gog SIGNED_OUT']])
  accounts.link('gog', false)
  await vi.advanceTimersByTimeAsync(500)
  expect(uris(given.at(-1))).toEqual([])
  expect(kept).toEqual({ gog: [] })
})

test('an account taken out while its library is read ends the reading, and nothing comes after', async () => {
  const { accounts, copies, watch, signals } = setup({ gog: async function* () { await wait(100); yield [owned('gog:1')]; await wait(100); yield [owned('gog:2')] } }, { gog: [owned('gog:3')] })
  const given = watch()
  accounts.link('gog', true)
  await vi.advanceTimersByTimeAsync(150)
  accounts.link('gog', false)
  expect(signals.at(-1)!.aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(uris(given.at(-1))).toEqual([])
  expect(copies.write.mock.calls).toEqual([['gog', []]])
})

test('an account taken out right away, or as its reading ends, leaves nothing either', async () => {
  const { accounts, kept, watch } = setup({ gog: async function* () { yield [owned('gog:1')]; await wait(100) } }, { gog: [owned('gog:3')] })
  const given = watch()
  accounts.link('gog', true)
  accounts.link('gog', false)
  await vi.advanceTimersByTimeAsync(500)
  expect(uris(given.at(-1))).toEqual([])
  accounts.link('gog', true)
  await vi.advanceTimersByTimeAsync(50)
  accounts.link('gog', false)
  await vi.advanceTimersByTimeAsync(500)
  expect(uris(given.at(-1))).toEqual([])
  expect(kept).toEqual({ gog: [] })
})
