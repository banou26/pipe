import type { Account, Download, GameAnswer, GamePage, Library, SignInProcess } from '../../../src/generated/schema/types.generated.ts'
import type { GameRow, Source, SourceContext } from '../../../src/sources/types.ts'

import { expect, test, vi } from 'vite-plus/test'

import { createLiveClient } from '../../../fanout/page.ts'
import { createServer } from '../../../src/worker/server.ts'

type Answers = { game: GameAnswer, gamePage: GamePage, library: Library, accounts: Account[], signIn: SignInProcess, download: Download | null, connect: Account | null }

const GAME = 'uri title isFollowed isHidden isOwned listings { uri }'
const ANSWER = `{ game { ${GAME} } sources { origin state } }`
const isSettled = (answer: Partial<Answers> | undefined) => Boolean(answer?.game?.sources.length && answer.game.sources.every(({ state }) => state !== 'PENDING'))
const row = (uri: string, more: Partial<GameRow> = {}): GameRow => ({ uri, title: uri, listing: { url: 'https://store.test', price: { amount: 5, fullAmount: 5, currency: 'USD' } }, ...more })
const shop = (id: string, more: Partial<Source> = {}): Source => ({
  origin: { id, name: id.toUpperCase(), url: `https://${id}.test`, isStore: true },
  asksFor: ids => ids.filter(known => known.startsWith(`${id}:`)),
  game: async function* (known) { yield row(known) },
  ...more,
})

const setup = (...sources: Source[]) => {
  const page = {
    relayFetch: vi.fn(async () => new Response('relay')),
    ownFetch: vi.fn(async () => new Response('own')),
    accountFetch: vi.fn(async (origin: string) => new Response(`account of ${origin}`)),
    keepSession: vi.fn(async (_origin: string) => {}),
    keepChoices: vi.fn(async (_text: string, _isNew?: boolean) => {}),
  }
  const browserFetch = vi.fn(async () => new Response('browser'))
  const server = createServer({ sources, page, browserFetch, copies: { read: async () => [], write: async () => {} } })
  const client = createLiveClient(server.handleRequest)
  /** Every answer so far, and what leaves the question. */
  const watch = (query: string, variables = {}) => {
    const answers: Partial<Answers>[] = []
    const subscription = client.subscription<Partial<Answers>>(query, variables).subscribe(({ data, error }) => {
      if (error) throw error
      if (data) answers.push(data)
    })
    return { answers, leave: () => subscription.unsubscribe() }
  }
  const change = async (fields: string) => (await client.mutation<Partial<Answers>>(`mutation { ${fields} }`, {}).toPromise())
  return { page, browserFetch, server, client, watch, change }
}
const once = (check: () => void) => vi.waitFor(check, { timeout: 2_000, interval: 10 })

test('the page learns the places and genres it can ask for', async () => {
  const { client } = setup(shop('gog'), shop('itch'))
  const { data } = await client.query<{ origins: unknown[], genres: { id: string }[] }>('{ origins { id name url isStore } genres { id name } }', {}).toPromise()
  expect(data!.origins).toEqual([{ id: 'gog', name: 'GOG', url: 'https://gog.test', isStore: true }, { id: 'itch', name: 'ITCH', url: 'https://itch.test', isStore: true }])
  expect(data!.genres.map(({ id }) => id)).toContain('rpg')
})

test('a store that says "not now" is asked again, and what it answered then holds for everybody', async () => {
  const asks = shop('gog', { isBusy: ({ headers }) => headers.has('busy'), game: async function* (id, { fetch }) { yield row(id, { title: await (await fetch('https://gog.test/title')).text() }) } })
  const { page, watch } = setup(asks)
  const soon = { headers: { 'retry-after': '0.01' } }
  page.relayFetch.mockResolvedValueOnce(new Response('', { status: 429, ...soon })).mockResolvedValueOnce(new Response('', { headers: { busy: 'yes' } })).mockResolvedValue(new Response('Moon'))
  const titleOf = async (uri: string) => {
    const { answers } = watch(`subscription { game(uri: "${uri}") ${ANSWER} }`)
    await vi.waitFor(() => expect(isSettled(answers.at(-1))).toBe(true), { timeout: 4_000, interval: 10 })
    return answers.at(-1)!.game!.game!.title
  }
  expect([await titleOf('gog:1'), await titleOf('gog:2')]).toEqual(['Moon', 'Moon'])
  expect(page.relayFetch).toHaveBeenCalledTimes(3)
})

test('a game of two stores that somebody follows or hides is one at the next start, before a store has told its price', async () => {
  const moon = (id: string) => shop(id, { game: async function* (uri) { yield row(uri, { title: 'Moon', developers: ['Maker'] }) }, gamePage: async () => ({ games: [row(`${id}:1`, { title: 'Moon', developers: ['Maker'] })], hasMore: false }) })
  for (const what of ['follow', 'hide']) {
    const before = setup(moon('gog'), moon('itch'))
    const { answers } = before.watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
    await once(() => expect(answers.at(-1)?.game?.game?.listings).toHaveLength(2))
    await before.change(`${what}(uri: "gog:1", on: true)`)

    const after = setup(shop('gog'), shop('itch'))
    await after.server.learnChoices(before.page.keepChoices.mock.calls.at(-1)![0])
    const library = after.watch('subscription { library { games { listings { uri price { amount } } } } }').answers
    await once(() => expect(library.length).toBeGreaterThan(0))
    expect(library.at(-1)!.library!.games).toEqual([{ listings: [{ uri: 'gog:1', price: null }, { uri: 'itch:1', price: null }] }])
  }
})

test('a live answer reaches the page, and a page that leaves ends the work', async () => {
  const ended = vi.fn()
  const { watch, page } = setup(shop('gog', {
    game: async function* (id, { ownFetch }) {
      yield row(id, { title: 'One' })
      try { await ownFetch('https://gog.test/slow') } finally { ended() }
    },
  }))
  page.ownFetch.mockImplementation(() => new Promise<never>(() => {}))
  const { answers, leave } = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  await once(() => expect(answers.at(-1)?.game).toMatchObject({ game: { title: 'One', listings: [{ uri: 'gog:1' }] }, sources: [{ origin: 'gog', state: 'PENDING' }] }))
  expect(ended).not.toHaveBeenCalled()
  leave()
  await once(() => expect(ended).toHaveBeenCalledTimes(1))
})

test('each request goes the way its source asked for, and what the browser may ask itself does not cross the relay', async () => {
  let context: SourceContext | undefined
  const { watch, page, browserFetch } = setup(shop('gog', {
    isDirect: url => url.hostname === 'open.test',
    game: async function* (id, given) { context = given; yield row(id) },
  }))
  const { answers } = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  await once(() => expect(isSettled(answers.at(-1))).toBe(true))
  const text = async (response: Promise<Response>) => (await response).text()
  expect(await text(context!.fetch('https://open.test/'))).toBe('browser')
  expect(await text(context!.fetch('https://closed.test/'))).toBe('relay')
  expect(await text(context!.ownFetch('https://closed.test/'))).toBe('own')
  expect(await text(context!.accountFetch('https://closed.test/'))).toBe('account of gog')
  expect([browserFetch, page.relayFetch, page.ownFetch, page.accountFetch].map(({ mock }) => mock.calls.length)).toEqual([1, 1, 1, 1])
  expect(context!.country).toMatch(/^[A-Z]{2}$/)
})

test('a followed game stands in the library at once, on this device and wherever its choices arrive', async () => {
  const here = setup(shop('gog'))
  const seen = here.watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  await once(() => expect(isSettled(seen.answers.at(-1))).toBe(true))
  await here.change('follow(uri: "gog:1", on: true)')
  await once(() => expect(seen.answers.at(-1)?.game?.game?.isFollowed).toBe(true))

  const text = here.page.keepChoices.mock.calls.at(-1)![0]
  const there = setup(shop('gog'))
  await there.server.learnChoices(text)
  expect(there.page.keepChoices).not.toHaveBeenCalled()
  const library = there.watch(`subscription { library { games { ${GAME} } sources { origin state } } }`)
  await once(() => expect(library.answers.at(-1)?.library?.games).toMatchObject([{ uri: 'gog:1', isFollowed: true, listings: [{ uri: 'gog:1' }] }]))
  await there.change('follow(uri: "gog:1", on: false)')
  await once(() => expect(library.answers.at(-1)?.library?.games).toEqual([]))
})

test('choices that arrive later never put back what a store has said since', async () => {
  const { server, watch, change, page } = setup(shop('gog', { game: async function* (id) { yield row(id, { title: 'New title' }) } }))
  const { answers } = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  await once(() => expect(answers.at(-1)?.game?.game?.title).toBe('New title'))
  void server.learnChoices(JSON.stringify({ version: 1, choices: { 'follow gog:1': { on: true, at: 1, row: row('gog:1', { title: 'Old title' }) } } }))
  await once(() => expect(answers.at(-1)?.game?.game).toMatchObject({ title: 'New title', isFollowed: true }))
  await change('hide(uri: "gog:1", on: true)')
  expect(page.keepChoices.mock.calls.at(-1)![0]).toContain('hide gog:1')
  await once(() => expect(answers.at(-1)?.game?.game).toMatchObject({ title: 'New title', isHidden: true }))
})

test('an old copy of the choices undoes nothing that was chosen since', async () => {
  const { server, watch, change, page } = setup(shop('gog'))
  const { answers } = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  await once(() => expect(isSettled(answers.at(-1))).toBe(true))
  await change('follow(uri: "gog:1", on: true)')
  const old = page.keepChoices.mock.calls.at(-1)![0]
  await change('hide(uri: "gog:1", on: true)')
  await change('follow(uri: "gog:1", on: false)')
  await server.learnChoices(old)
  expect(page.keepChoices.mock.calls.at(-1)![0]).toContain('hide gog:1')
  await server.learnChoices('')
  await change('hide(uri: "gog:1", on: true)')
  await once(() => expect(answers.at(-1)?.game?.game).toMatchObject({ isFollowed: false, isHidden: true }))
})

test('what was chosen on another device is kept on this one too, and only a choice made here counts as new', async () => {
  const { server, page, change } = setup(shop('gog'))
  const [here, there] = ['hide gog:1', 'hide gog:2'].map(word => JSON.stringify({ version: 1, choices: { [word]: { on: true, at: 1 } } })) as [string, string]
  // Nothing, and what only a newer Pipe can read, which stays in the browser as it is.
  for (const text of ['', here.replace('1', '2')]) expect(await server.learnChoices(text)).toBe('')
  expect(page.keepChoices).not.toHaveBeenCalled()
  for (const _time of [1, 2]) expect(await server.learnChoices(there, false)).toBe(there)
  expect(page.keepChoices.mock.calls).toEqual([[there]])
  const both = await server.learnChoices(here)
  expect(Object.keys((JSON.parse(both) as { choices: object }).choices)).toEqual(['hide gog:1', 'hide gog:2'])
  await server.learnChoices(both)
  expect(page.keepChoices.mock.calls).toEqual([[there], [both]])
  await change('disconnect(origin: "gog")')
  expect(page.keepChoices).toHaveBeenLastCalledWith(expect.stringContaining('link gog'), true)
})

test('whoever is back finds what they chose here before in the library at once, beside what was chosen since', async () => {
  const { server, watch } = setup(shop('gog'))
  const [hers, since] = ['gog:1', 'gog:2'].map(uri => JSON.stringify({ version: 1, choices: { [`follow ${uri}`]: { on: true, at: 1, row: row(uri) } } })) as [string, string]
  await server.learnChoices(since)
  const { answers } = watch(`subscription { library { games { ${GAME} } } }`)
  await once(() => expect(answers.at(-1)?.library?.games).toHaveLength(1))
  await server.adoptChoices(hers)
  await once(() => expect(answers.at(-1)?.library?.games.map(({ uri }) => uri)).toEqual(['gog:2', 'gog:1']))
})

test('two tabs that choose at the same moment end with both choices, and then stop writing', async () => {
  const tabs = [setup(shop('gog')), setup(shop('gog'))] as const
  let stored = ''
  let writes = 0
  tabs.forEach(({ page }, index) => page.keepChoices.mockImplementation(async text => {
    writes++
    if (text === stored) return
    stored = text
    // As a browser tells another tab of a write: a little later.
    setTimeout(() => { void tabs[1 - index]!.server.learnChoices(text) }, 5)
  }))
  const seen = tabs.map(({ watch }) => ['gog:1', 'gog:2'].map(uri => watch(`subscription { game(uri: "${uri}") ${ANSWER} }`)))
  await once(() => expect(seen.flat().every(({ answers }) => isSettled(answers.at(-1)))).toBe(true))
  await Promise.all([tabs[0].change('hide(uri: "gog:1", on: true)'), tabs[1].change('hide(uri: "gog:2", on: true)')])
  await once(() => expect(seen.flat().map(({ answers }) => answers.at(-1)!.game!.game!.isHidden)).toEqual([true, true, true, true]))
  await new Promise(resolve => setTimeout(resolve, 100))
  const before = writes
  await new Promise(resolve => setTimeout(resolve, 100))
  expect(writes).toBe(before)
  expect(Object.keys((JSON.parse(stored) as { choices: object }).choices)).toEqual(['hide gog:1', 'hide gog:2'])
})

test('two games become one by hand and two again, as often as one likes', async () => {
  const { watch, change } = setup(shop('gog'), shop('itch'))
  const gog = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  const itch = watch(`subscription { game(uri: "itch:a.b") ${ANSWER} }`)
  await once(() => expect([gog, itch].map(({ answers }) => isSettled(answers.at(-1)))).toEqual([true, true]))
  const listings = () => gog.answers.at(-1)!.game!.game!.listings.map(({ uri }) => uri)
  for (const _round of [1, 2]) {
    await change('join(uris: ["gog:1", "itch:a.b"])')
    await once(() => expect(listings()).toEqual(['gog:1', 'itch:a.b']))
    await change('split(uris: ["itch:a.b"])')
    await once(() => expect(listings()).toEqual(['gog:1']))
  }
  expect(itch.answers.at(-1)!.game!.game!.listings.map(({ uri }) => uri)).toEqual(['itch:a.b'])
})

test('a game split from several entries joins all of them again, named by any one', async () => {
  const known = { game: async function* (id: string) { yield row(id, { title: 'Moon', ids: ['steam:9'] }) }, gamePage: async () => null }
  const { watch, change } = setup(...['gog', 'epic', 'itch'].map(id => shop(id, { ...known, asksFor: () => [`${id}:1`] })))
  const { answers } = watch(`subscription { game(uri: "gog:1") ${ANSWER} }`)
  const listings = () => answers.at(-1)?.game?.game?.listings.map(({ uri }) => uri)
  await once(() => expect(listings()).toEqual(['gog:1', 'epic:1', 'itch:1']))
  await change('split(uris: ["itch:1"])')
  await once(() => expect(listings()).toEqual(['gog:1', 'epic:1']))
  await change('join(uris: ["gog:1", "itch:1"])')
  await once(() => expect(listings()).toEqual(['gog:1', 'epic:1', 'itch:1']))
})

test('a followed game that is separated is two games, and what a place says of one entry stays with it', async () => {
  const price = { amount: 5, fullAmount: 5, currency: 'USD' }
  const found = (id: string, uri: string, ids: string[]) => {
    const entry = () => ({ uri, ids, title: 'Moon', developers: ['Maker'], listing: { url: 'https://store.test', price } })
    return shop(id, { game: async function* () { yield entry() }, gamePage: async () => ({ games: [entry()], hasMore: false }) })
  }
  const about: Source = {
    origin: { id: 'gamesdb', name: 'GamesDB', url: 'https://gamesdb.test', isStore: false },
    asksFor: ids => ids.filter(id => id.startsWith('itch-id:')),
    game: async function* (id) { yield { uri: 'gamesdb:itch.5', title: 'Moon', ids: [id], summary: 'Told.' } },
  }
  const { watch, change } = setup(found('gog', 'gog:1', []), found('itch', 'itch:a.moon', ['itch-id:5']), about)
  const page = watch(`subscription { game(uri: "itch:a.moon") ${ANSWER} }`)
  await once(() => { expect(isSettled(page.answers.at(-1))).toBe(true); expect(page.answers.at(-1)!.game!.game!.listings).toHaveLength(2) })
  await change('follow(uri: "itch:a.moon", on: true)')
  await change('split(uris: ["itch:a.moon"])')
  const { answers } = watch('subscription { library { games { uri summary listings { uri } } sources { origin } } }')
  await once(() => expect(answers.at(-1)?.library?.games).toMatchObject([{ uri: 'itch:a.moon', summary: 'Told.' }, { uri: 'gog:1', summary: null }]))
})

test('whoever signs in sees what they own, and nothing of it stays when they leave', async () => {
  let person: { name: string } | null = null
  const { watch, change, page, server } = setup(shop('gog', {
    account: { signInUrl: 'https://gog.test/login', domains: ['gog.test'], check: async () => person },
    library: async function* () { yield [row('gog:1', { listing: { url: 'https://store.test', isOwned: true } })] },
  }))
  const library = watch(`subscription { library { games { ${GAME} } sources { origin state } } }`)
  const accounts = watch('subscription { accounts { origin state name isLinked } }')
  await once(() => expect(library.answers.at(-1)?.library?.sources).toEqual([]))
  expect(server.places).toEqual({ gog: { url: 'https://gog.test', signInUrl: 'https://gog.test/login', domains: ['gog.test'] } })
  const connect = async () => (await change('connect(origin: "gog") { state name isLinked }')).data!.connect
  expect(await connect()).toMatchObject({ state: 'SIGNED_OUT', isLinked: false })
  expect(page.keepChoices).not.toHaveBeenCalled()
  expect(page.keepSession).not.toHaveBeenCalled()
  person = { name: 'Ada' }
  expect(await connect()).toMatchObject({ state: 'SIGNED_IN', name: 'Ada', isLinked: true })
  expect(page.keepChoices.mock.calls.at(-1)![0]).toContain('"link gog":{"on":true')
  expect(page.keepSession.mock.calls).toEqual([['gog']])
  await once(() => expect(library.answers.at(-1)?.library).toMatchObject({ games: [{ uri: 'gog:1', isOwned: true }], sources: [{ state: 'ANSWERED' }] }))
  await change('disconnect(origin: "gog")')
  expect(page.keepChoices.mock.calls.at(-1)![0]).toContain('"link gog":{"on":false')
  await once(() => expect(library.answers.at(-1)?.library).toEqual({ games: [], sources: [] }))
  await once(() => expect(accounts.answers.at(-1)?.accounts).toMatchObject([{ origin: 'gog', state: 'SIGNED_OUT', isLinked: false }]))
  expect((await change('connect(origin: "nowhere") { state }')).data!.connect).toBeNull()
})

const SIGN_IN = 'subscription { signIn(origin: "gog", provider: "Google") { url endUrl } }'
/** Asks for an address to go to until there is one. */
const signInWith: Source['signInWith'] = async function* (provider, { fetch }) {
  const url = `https://gog.test/${provider}`
  yield { url }
  for (;;) {
    const answer = await fetch('https://gog.test/asked', { cache: 'no-store' })
    if (!answer.ok) throw Error(`answered ${answer.status}`)
    const endUrl = await answer.text()
    if (endUrl) return yield { url, endUrl }
    await new Promise(resolve => { setTimeout(resolve, 5) })
  }
}

test('a sign-in with an account of another site is told step by step by the store it is for', async () => {
  const { page, watch, client } = setup(shop('itch'), shop('gog', { signInWith, origin: { id: 'gog', name: 'GOG', url: 'https://gog.test', isStore: true, providers: ['Google'] } }))
  expect((await client.query('{ origins { providers } }', {}).toPromise()).data).toEqual({ origins: [{ providers: null }, { providers: ['Google'] }] })
  page.relayFetch.mockImplementation(async () => new Response(''))
  const { answers } = watch(SIGN_IN)
  await once(() => expect(page.relayFetch.mock.calls.length).toBeGreaterThan(3))
  expect(answers).toEqual([{ signIn: { url: 'https://gog.test/Google', endUrl: null } }])
  page.relayFetch.mockImplementation(async () => new Response('https://gog.test/in'))
  await once(() => expect(answers.at(-1)).toEqual({ signIn: { url: 'https://gog.test/Google', endUrl: 'https://gog.test/in' } }))
})

test('nothing asks on for a sign-in once its asker has left, and one that fails is told', async () => {
  const { page, watch, client } = setup(shop('gog', { signInWith }))
  page.relayFetch.mockImplementation(async () => new Response(''))
  const { leave } = watch(SIGN_IN)
  await once(() => expect(page.relayFetch.mock.calls.length).toBeGreaterThan(3))
  leave()
  await new Promise(resolve => { setTimeout(resolve, 50) })
  const asked = page.relayFetch.mock.calls.length
  await new Promise(resolve => { setTimeout(resolve, 100) })
  expect(page.relayFetch.mock.calls.length).toBe(asked)

  page.relayFetch.mockImplementation(async () => new Response('', { status: 404 }))
  const told = new Set<string | undefined>()
  client.subscription(SIGN_IN, {}).subscribe(({ error }) => told.add(error?.graphQLErrors[0]?.message))
  await once(() => expect([...told]).toEqual([undefined, 'answered 404']))
})

test('whoever is signed in has the store connected, also where its answer is kept back', async () => {
  const check = vi.fn<() => Promise<{ name: string } | null>>()
  const { change, page } = setup(shop('gog', { account: { signInUrl: '', domains: [], check }, library: async function* () {} }))
  for (const [name, state] of [['NotAllowed', 'NOT_ALLOWED'], ['NeedsExtension', 'NEEDS_EXTENSION'], ['down', 'FAILED']] as const) {
    check.mockRejectedValueOnce(Object.assign(Error(name), { name }))
    expect((await change('connect(origin: "gog") { state isLinked }')).data!.connect).toEqual({ state, isLinked: true })
    await change('disconnect(origin: "gog")')
  }
  expect(page.keepSession).not.toHaveBeenCalled()
})

test('a store that was linked is read again at the next start, and one that another tab takes out goes at once', async () => {
  const { watch, server } = setup(shop('gog', {
    account: { signInUrl: '', domains: [], check: async () => ({ name: 'Ada' }) },
    library: async function* () { yield [row('gog:1', { listing: { url: 'https://store.test', isOwned: true } })] },
  }))
  const kept = (on: boolean, at: number) => JSON.stringify({ version: 1, choices: { 'link gog': { on, at } } })
  await server.learnChoices(kept(true, 1))
  const library = watch(`subscription { library { games { ${GAME} } sources { origin state } } }`)
  await once(() => expect(library.answers.at(-1)?.library).toMatchObject({ games: [{ uri: 'gog:1', isOwned: true }], sources: [{ state: 'ANSWERED' }] }))
  await server.learnChoices(kept(false, 2))
  await once(() => expect(library.answers.at(-1)?.library).toEqual({ games: [], sources: [] }))
})

test('a file is asked of the store it is from', async () => {
  const download = vi.fn(async (file: string, part: string) => ({ url: `https://files.test/${file}/${part}` }))
  const { change } = setup(shop('gog'), shop('itch', { download }))
  expect((await change('download(file: "itch:a.b/1", part: "2") { url }')).data!.download).toMatchObject({ url: 'https://files.test/itch:a.b/1/2' })
  expect((await change('download(file: "gog:1/1", part: "2") { url }')).data!.download).toBeNull()
  download.mockResolvedValue({ url: 'javascript:alert(1)' })
  expect((await change('download(file: "itch:a.b/1", part: "2") { url }')).data!.download).toBeNull()
})

test('of somebody who has chosen nothing, nothing is kept', async () => {
  const { server, page } = setup(shop('gog'))
  await server.learnChoices('')
  expect(page.keepChoices).not.toHaveBeenCalled()
})
