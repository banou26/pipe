import type { GameRow } from '../../../src/sources/types.ts'

import { expect, test } from 'vite-plus/test'

import { itch } from '../../../src/sources/itch/index.ts'
import { refusal } from '../../../src/sources/types.ts'
import { checked, fakeContext, saved, savedData, UNPRICED } from './itch-context.ts'

const CELESTE = 'itch:maddymakesgamesinc.celeste'
const [DATA, PAGE] = ['fetch maddymakesgamesinc.itch.io/celeste/data.json', 'own maddymakesgamesinc.itch.io/celeste']
const picture = (path: string) => `https://img.itch.zone/${path}`
const COVER = 'aW1hZ2UvMjE2OTk2LzEwMjQyNTUucG5n/315x250%23c/BFXDdz.png'

type Answers = Parameters<typeof fakeContext>[0]
/** The rows for an id, and what went wrong behind them. */
const rowsOf = async (id: string, answers: Answers, faults?: string[]) => {
  const { context, addresses } = fakeContext(answers)
  const rows: GameRow[] = []
  let error: Error | undefined
  try {
    for await (const row of itch.game!(id, context)) rows.push(row)
  } catch (thrown) { error = thrown as Error }
  return { rows: checked(rows, faults), error, addresses }
}
const later = <Given>(given: Given) => new Promise<Given>(resolve => { setTimeout(resolve, 20, given) })

test('itch.io is a store, of whose addresses a browser asks the feeds and the data of a game itself, and nothing else', () => {
  expect(itch.origin).toEqual({ id: 'itch', name: 'itch.io', url: 'https://itch.io', isStore: true })
  const isDirect = (address: string) => itch.isDirect!(new URL(address))
  const open = [
    'https://itch.io/games.xml?page=1',
    'https://itch.io/games/top-rated/free/genre-rpg.xml?page=2',
    'https://maddymakesgamesinc.itch.io/celeste/data.json',
  ]
  const others = [
    'https://itch.io/games',
    'https://itch.io/one/games.xml',
    'https://itch.io/search?q=a.xml',
    'https://itch.io/embed/216996',
    'https://itch.io/my-purchases?page=1&format=json',
    'https://itch.io/celeste/data.json',
    'https://maddymakesgamesinc.itch.io/celeste',
    'https://maddymakesgamesinc.itch.io/games.xml',
    'https://example.test/celeste/data.json',
  ]
  expect([...open, ...others].filter(isDirect)).toEqual(open)
})

test('of the ids of a game it asks for the address, and for the number where there is none', () => {
  expect(itch.asksFor!(['gog:1', 'itch-id:216996', CELESTE, 'itch:other.game'])).toEqual([CELESTE])
  expect(itch.asksFor!(['steam:504230', 'itch-id:216996'])).toEqual(['itch-id:216996'])
  expect(itch.asksFor!(['itch-id:celeste', 'gog:1'])).toEqual([])
})

test('what everybody may read comes at once, and the page after it with the small cover to show meanwhile', async () => {
  const { rows, error, addresses } = await rowsOf(CELESTE, { [DATA]: savedData('celeste'), [PAGE]: () => later(saved('page-celeste.html')) })
  expect(error).toBeUndefined()
  expect(addresses()).toEqual(['https://maddymakesgamesinc.itch.io/celeste/data.json', 'https://maddymakesgamesinc.itch.io/celeste'])
  expect(rows).toHaveLength(2)
  expect(rows[0]).toStrictEqual({
    uri: CELESTE,
    ids: [CELESTE, 'itch-id:216996'],
    title: 'Celeste',
    developers: ['Maddy Makes Games'],
    covers: [{ url: picture(COVER), width: 315, height: 250 }],
    screenshots: [
      { url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyODAucG5n/347x500/V9e%2By1.png') },
      { url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyNzkucG5n/347x500/jCHA%2Fq.png') },
    ],
    tags: ['celeste', 'fna', 'miniboss'],
    listing: { url: 'https://maddymakesgamesinc.itch.io/celeste', price: { amount: 19.99, fullAmount: 19.99, currency: 'USD' } },
  })
  expect(rows[1]).toMatchObject({
    ids: [CELESTE, 'itch-id:216996', 'steam:504230'],
    covers: [{ url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyNTUucG5n/original/vMjV6T.png'), preview: picture(COVER) }],
    listing: { version: '1.4.0.0' },
  })
})

test('the first answer does not wait for the second', async () => {
  let give = (_page: string) => {}
  const { context } = fakeContext({ [DATA]: savedData('celeste'), [PAGE]: () => new Promise<string>(resolve => { give = resolve }) })
  const rows = itch.game!(CELESTE, context)[Symbol.asyncIterator]()
  expect((await rows.next()).value).toMatchObject({ uri: CELESTE, tags: ['celeste', 'fna', 'miniboss'] })
  give(saved('page-celeste.html'))
  expect((await rows.next()).value).toMatchObject({ uri: CELESTE, kind: 'GAME' })
  expect((await rows.next()).done).toBe(true)
})

test('a page that is there first is the whole answer', async () => {
  const { rows, error } = await rowsOf(CELESTE, { [DATA]: () => later(savedData('celeste')), [PAGE]: saved('page-celeste.html') })
  expect(error).toBeUndefined()
  expect(rows.map(({ kind }) => kind)).toEqual(['GAME'])
})

test('a page that needs something of the person leaves the game with what everybody may read, and then the refusal', async () => {
  for (const name of ['NeedsExtension', 'NeedsVisit'] as const) {
    const { rows, error } = await rowsOf(CELESTE, { [DATA]: () => later(savedData('celeste')), [PAGE]: refusal(name) })
    expect(rows.map(({ title }) => title)).toEqual(['Celeste'])
    expect(error).toMatchObject({ name })
  }
})

test('one of the two is enough, and with neither it is the open one that failed', async () => {
  const [data, page] = [savedData('celeste'), saved('page-celeste.html')]
  const outcomes: [Answers, number, string?][] = [
    [{ [DATA]: data, [PAGE]: 503 }, 1],
    [{ [DATA]: data, [PAGE]: '<h1>Something else</h1>' }, 1],
    [{ [DATA]: 503, [PAGE]: page }, 1],
    [{ [DATA]: 503, [PAGE]: refusal('NeedsExtension') }, 0, 'itch.io answered 503'],
  ]
  for (const [answers, count, message] of outcomes) {
    const { rows, error } = await rowsOf(CELESTE, answers)
    expect([rows.length, error?.message]).toEqual([count, message])
  }
})

test('a game that itch.io does not have gives nothing, and asks for no extension', async () => {
  const none = { rows: [], error: undefined }
  expect(await rowsOf(CELESTE, { [DATA]: 404, [PAGE]: () => later(refusal('NeedsExtension')) })).toMatchObject(none)
  expect(await rowsOf(CELESTE, { [DATA]: 404, [PAGE]: 404 })).toMatchObject(none)
  expect(await rowsOf('itch-id:999999999', { 'fetch itch.io/embed/999999999': 404 })).toMatchObject(none)
  const { rows, error, addresses } = await rowsOf('itch:', {})
  expect([rows, error, addresses()]).toEqual([[], undefined, []])
})

test('a number leads to the address, over the card that itch.io draws for other sites', async () => {
  const { rows, addresses } = await rowsOf('itch-id:216996', {
    'fetch itch.io/embed/216996': saved('embed-card.html'),
    [DATA]: savedData('celeste'),
    [PAGE]: saved('page-celeste.html'),
  })
  expect(addresses()[0]).toBe('https://itch.io/embed/216996')
  expect(rows[0]).toStrictEqual({
    uri: CELESTE,
    ids: [CELESTE, 'itch-id:216996'],
    title: 'Celeste',
    developers: ['Maddy Makes Games'],
    summary: 'Climb a mountain.',
    systems: ['WINDOWS', 'MACOS', 'LINUX'],
    listing: { url: 'https://maddymakesgamesinc.itch.io/celeste' },
  })
  expect(rows.slice(1).map(({ uri }) => uri)).toEqual([CELESTE, CELESTE])
})

test('the card of a game that plays in the browser says so in its data alone', async () => {
  const systemsOf = async (card: string) => {
    const { rows } = await rowsOf('itch-id:216996', { 'fetch itch.io/embed/216996': card, [DATA]: 404, [PAGE]: 404 })
    return rows[0]?.systems
  }
  const card = saved('embed-card.html').replace('type_name&quot;:&quot;default', 'type_name&quot;:&quot;html')
  expect(await systemsOf(card)).toEqual(['WINDOWS', 'MACOS', 'LINUX', 'WEB'])
  expect(await systemsOf(card.replaceAll(/<span class="icon.*?<\/span>/g, ''))).toEqual(['WEB'])
  const named = saved('embed-card.html').replace('slug&quot;:&quot;celeste', 'slug&quot;:&quot;html')
  expect(await systemsOf(named)).toEqual(['WINDOWS', 'MACOS', 'LINUX'])
  // A page that holds no card is no game, and neither is a card that names none.
  expect(await systemsOf('<h1 class="game_title"><a href="https://maker.itch.io/one">One</a></h1>')).toBeUndefined()
  expect(await systemsOf(saved('embed-card.html').replace('class="game_title"', ''))).toBeUndefined()
})

test('a renamed game has its new address, and still answers to the old one', async () => {
  const { rows } = await rowsOf('itch:maker.old-name', {
    'fetch maker.itch.io/old-name/data.json': savedData('celeste'),
    'own maker.itch.io/old-name': () => later(saved('page-celeste.html')),
  })
  expect(rows.map(({ uri }) => uri)).toEqual([CELESTE, CELESTE])
  for (const { ids } of rows) expect(ids).toContain('itch:maker.old-name')
})

test('cards say what some games are now, under the address they were asked by too, and leave out those that are gone', async () => {
  const { context, addresses } = fakeContext({ 'fetch maker.itch.io/old-name/data.json': savedData('celeste'), 'fetch maker.itch.io/gone/data.json': 404, 'fetch maker.itch.io/seventh/data.json': savedData('celeste') })
  const uris = ['old-name', ...Array<string>(5).fill('gone'), 'seventh'].map(name => `itch:maker.${name}`)
  const rows = await Array.fromAsync(itch.cards!(uris, context))
  expect(rows.map(some => checked(some))).toMatchObject([[{ uri: CELESTE, listing: { price: { amount: 19.99 } } }], [{ uri: CELESTE }]])
  expect(rows.flat().map(({ ids }) => ids!.at(-1))).toEqual(['itch:maker.old-name', 'itch:maker.seventh'])
  expect(addresses()).toHaveLength(7)
})

/** What the open data of a game give, `change` applied to them. */
const dataOf = async (game: string, change: object = {}, faults?: string[]) => {
  const data = { ...savedData(game), ...change }
  const [, maker, name] = /https:\/\/([\w-]+)\.itch\.io\/([\w-]+)/.exec(data.links.self)!
  const address = `${maker}.itch.io/${name}`
  return (await rowsOf(`itch:${maker}.${name}`, { [`fetch ${address}/data.json`]: data, [`own ${address}`]: 503 }, faults)).rows[0]!
}

test('the open data tell a price by its sign, and none for a free game', async () => {
  const games = ['our-life', 'a-short-hike', 'ragbox', 'funkin', 'a-date-with-death', 'taken-down']
  expect(await Promise.all(games.map(async game => (await dataOf(game)).listing!.price))).toStrictEqual([
    { amount: 0, fullAmount: 0, currency: 'USD' },
    { amount: 4.39, fullAmount: 7.99, currency: 'USD', saleEnds: '2027-01-05' },
    { amount: 5.4, fullAmount: 6, currency: 'EUR', saleEnds: '2027-01-05' },
    { amount: 0, fullAmount: 0, currency: 'USD' },
    // It is on sale, for whatever the buyer names.
    { amount: 0, fullAmount: 0, currency: 'USD' },
    { amount: 28.99, fullAmount: 28.99, currency: 'USD' },
  ])
  expect((await dataOf('celeste', { price: 'R$19.99' })).listing!.price).toBeUndefined()
})

test('what the open data lack is left out, and what nobody sees in their words is gone', async () => {
  const bare = await dataOf('tavern-master-russian')
  expect([bare.covers, bare.screenshots, bare.tags]).toEqual([undefined, [], []])
  // A game that itch.io took down is still answered, without its pictures.
  expect((await dataOf('taken-down')).screenshots).toBeUndefined()
  expect(await dataOf('our-life')).toMatchObject({ title: 'Our Life: Beginnings & Always', tags: ['amare', 'comedy', 'dating sim'] })
  expect((await dataOf('celeste', { authors: [{ name: '\u200bMaddy  Makes Games' }, { name: '\u200b' }] })).developers).toEqual(['Maddy Makes Games'])
  expect((await dataOf('funkin')).covers).toStrictEqual([{ url: picture('aW1nLzQ1MjMxODcuZ2lm/original/5%2BUV5L.gif') }])
})

test('one odd part of the open data costs that part alone, and is reported', async () => {
  const whole = await dataOf('celeste')
  const parts = [['authors', 'developers'], ['tags', 'tags'], ['screenshots', 'screenshots'], ['cover_image', 'covers']] as const
  for (const [part, field] of parts) {
    for (const given of [undefined, null, {}]) {
      const isLacking = !given && (part === 'screenshots' || part === 'cover_image')
      expect(await dataOf('celeste', { [part]: given }, isLacking ? [] : [`${CELESTE}.${field} is no list`])).toEqual({ ...whole, [field]: undefined })
    }
  }
  expect(await dataOf('celeste', { price: 19.99 }, UNPRICED(CELESTE))).toEqual({ ...whole, listing: { ...whole.listing, price: undefined } })
  expect(await dataOf('celeste', { id: undefined })).toStrictEqual({ ...whole, ids: [CELESTE] })
  // It is the game that was asked for.
  const { context } = fakeContext({ [DATA]: { ...savedData('celeste'), links: undefined }, [PAGE]: 503 })
  expect(await Array.fromAsync(itch.game!(CELESTE, context))).toStrictEqual([whole])
})

const [LIFE, FUNKIN] = ['https://gbpatch.itch.io/our-life', 'https://ninja-muffin24.itch.io/funkin']
const ADDRESS = 'https://storage.test/file.zip?signed'
const asks = (asked: Request[]) => asked.map(({ method, url }) => `${method} ${url}`)

test('a file that anybody may have gives its address in one request', async () => {
  const { context, asked } = fakeContext({ 'own gbpatch.itch.io/our-life/file/5829933': { url: ADDRESS, external: false } })
  expect(await itch.download!('itch:gbpatch.our-life/5829933', '5829933', context)).toEqual({ url: ADDRESS, isPage: false })
  expect(asks(asked)).toEqual([`POST ${LIFE}/file/5829933?source=view_game`])
})

/** The game whose buyer names the price. Its files stand on a page at an address that is good for 10 seconds. */
const funkin = (list: object | number, files: string, ids = ['3300671', '3185018', '3004226']) => fakeContext({
  'own ninja-muffin24.itch.io/funkin/download_url': list,
  'own ninja-muffin24.itch.io/funkin/download/key': files,
  ...Object.fromEntries(ids.map(id => [`own ninja-muffin24.itch.io/funkin/file/${id}`, { url: `${ADDRESS}=${id}` }])),
})
const LIST = { url: `${FUNKIN}/download/key` }
const [WINDOWS, MAC] = ['Funkin (Windows x64 Build)', 'Funkin (Mac Universal Build)']

test('a file whose buyer names the price is looked up on the page behind the button', async () => {
  const { context, asked } = funkin(LIST, saved('files-funkin.html'))
  expect(await itch.download!('itch:ninja-muffin24.funkin/n2', MAC, context)).toEqual({ url: `${ADDRESS}=3185018` })
  expect(asks(asked)).toEqual([
    `POST ${FUNKIN}/download_url?source=view_game`, `GET ${FUNKIN}/download/key`, `POST ${FUNKIN}/file/3185018?source=view_game`,
  ])
})

test('there a file is known by its place, and by its name when that has another', async () => {
  const chosen = async (place: number, name: string, files = saved('files-funkin.html')) =>
    (await itch.download!(`itch:ninja-muffin24.funkin/n${place}`, name, funkin(LIST, files).context))?.url
  const sameNames = saved('files-funkin.html').replaceAll(MAC, WINDOWS)
  expect(await chosen(1, WINDOWS, sameNames)).toBe(`${ADDRESS}=3300671`)
  expect(await chosen(2, WINDOWS, sameNames)).toBe(`${ADDRESS}=3185018`)
  expect(await chosen(3, WINDOWS)).toBe(`${ADDRESS}=3300671`)
  expect(await chosen(9, MAC)).toBe(`${ADDRESS}=3185018`)
  expect(await chosen(1, 'Gone since')).toBe(FUNKIN)
})

test('a file kept elsewhere gives that address, which may be a page', async () => {
  const { context } = fakeContext({ 'own gbpatch.itch.io/our-life/file/5829933': { url: 'https://drive.test/one', external: true } })
  expect(await itch.download!('itch:gbpatch.our-life/5829933', '5829933', context)).toEqual({ url: 'https://drive.test/one', isPage: true })
})

/** As somebody saw it who has the game, on January 2, 2027. Without the sign-in the same key is refused. */
const BANNER = `<div class="purchase_banner above_game_banner"><div class="purchase_banner_inner above_game_banner_inner"><h2>You own this game</h2><div class="key_row">
  <a href="${FUNKIN}/download/Key1" class="button">Download</a><span class="ownership_reason">Claimed <span class="own_date">54 seconds ago</span></span></div></div></div>`
const bought = (page: string | Error, more = {}) => fakeContext({
  'own ninja-muffin24.itch.io/funkin/download_url': { errors: ['you must buy this game to download'] },
  'account ninja-muffin24.itch.io/funkin': page,
  'account ninja-muffin24.itch.io/funkin/download/Key1': saved('files-funkin.html'),
  'account ninja-muffin24.itch.io/funkin/file/3185018': { url: ADDRESS, external: false },
  ...more,
})
const WITHOUT_MAC = saved('files-funkin.html').replaceAll(MAC, 'Another')

test('a file that somebody bought comes from the page of their purchase, with its key', async () => {
  const { context, asked } = bought(BANNER + saved('page-funkin.html'))
  expect(await itch.download!('itch:ninja-muffin24.funkin/n2', MAC, context)).toEqual({ url: ADDRESS, isPage: false })
  expect(asks(asked)).toEqual([
    `POST ${FUNKIN}/download_url?source=view_game`, `GET ${FUNKIN}`, `GET ${FUNKIN}/download/Key1`,
    `POST ${FUNKIN}/file/3185018?source=game_download&key=Key1`,
  ])
})

test.each([
  ['a game that is given away for a while', '<div class="claim_to_download_box"></div>'],
  ['a file with a price of its own', WITHOUT_MAC],
])('%s is missing where somebody pays nothing, and comes from the page of the purchase too', async (_what, free) => {
  const { context } = bought(BANNER, { 'own ninja-muffin24.itch.io/funkin/download_url': LIST, 'own ninja-muffin24.itch.io/funkin/download/key': free })
  expect(await itch.download!('itch:ninja-muffin24.funkin/n2', MAC, context)).toEqual({ url: ADDRESS, isPage: false })
})

test.each([
  ['lacks the file', { '/download/Key1': WITHOUT_MAC }],
  ['does not answer', { '/download/Key1': 503 }],
  ['is for somebody else', { '/file/3185018': { errors: ['key is owned'] } }],
  ['wants to look at its visitor first', { '/file/3185018': refusal('NeedsVisit') }],
])('a purchase that %s leads to the page of its game', async (_what, answers) => {
  const { context } = bought(BANNER, Object.fromEntries(Object.entries(answers).map(([path, answer]) => [`account ninja-muffin24.itch.io/funkin${path}`, answer])))
  expect(await itch.download!('itch:ninja-muffin24.funkin/n2', MAC, context)).toEqual({ url: FUNKIN, isPage: true })
})

test('a file that has to be bought, or that somebody does not let Pipe fetch, is had on the page of its game', async () => {
  for (const page of [saved('page-funkin.html'), refusal('NotAllowed')]) {
    const { context, asked } = bought(page)
    expect(await itch.download!('itch:ninja-muffin24.funkin/n1', WINDOWS, context)).toEqual({ url: FUNKIN, isPage: true })
    expect(asked).toHaveLength(2)
  }
})

test('a file that itch.io holds back gives no address', async () => {
  const held = fakeContext({ 'own gbpatch.itch.io/our-life/file/5829933': { lightbox_type: 'QuarantineLightbox' } })
  expect(await itch.download!('itch:gbpatch.our-life/5829933', '5829933', held.context)).toBeNull()
  const down = fakeContext({ 'own gbpatch.itch.io/our-life/file/5829933': 503 })
  await expect(itch.download!('itch:gbpatch.our-life/5829933', '5829933', down.context)).rejects.toThrow('itch.io answered 503')
  const without = fakeContext({ 'own gbpatch.itch.io/our-life/file/5829933': refusal('NeedsExtension') })
  await expect(itch.download!('itch:gbpatch.our-life/5829933', '5829933', without.context)).rejects.toMatchObject({ name: 'NeedsExtension' })
})

// As the list of a real account showed a game on January 2, 2027.
const cell = (game: string, id: number, title: string) =>
  `<div class="game_cell" data-game_id="${id}"><a class="title game_link" href="https://${game}/download/key">${title}</a></div>`
const PURCHASES = 'account itch.io/my-purchases'
/** Each answer once and then an error, so that a broken loop ends too. */
const inTurn = (...answers: object[]) => () => answers.shift() ?? 503
const signedOutAnswer = () => Response.json({ errors: ['Please log in to continue'], login_url: 'https://itch.io/login' }, { status: 403 })

test('the library is read page by page until one is empty, and all of it is owned', async () => {
  const { context, asked, addresses } = fakeContext({ [PURCHASES]: inTurn(
    {
      num_items: 2,
      page: 1,
      content: cell('maddymakesgamesinc.itch.io/celeste', 216996, 'Celeste') + cell('adamgryu.itch.io/a-short-hike', 424895, 'A Short Hike'),
    },
    { num_items: 1, page: 2, content: cell('maker.itch.io/Tool', 7, 'Tool') },
    { num_items: 0, page: 3, content: '' },
  ) })
  const [first, second, ...others] = await Array.fromAsync(itch.library!(context))
  expect(others).toEqual([])
  expect(first).toMatchObject([
    { uri: CELESTE, ids: [CELESTE, 'itch-id:216996'], title: 'Celeste', listing: { isOwned: true, url: 'https://maddymakesgamesinc.itch.io/celeste' } },
    { uri: 'itch:adamgryu.a-short-hike', listing: { isOwned: true } },
  ])
  // Left out, so that what is known of it stays.
  expect([first![0]!.listing!.price, first![0]!.systems]).toEqual([undefined, undefined])
  // What it is, only its page tells.
  expect(second!.map(({ uri, kind }) => [uri, kind])).toEqual([['itch:maker.tool', undefined]])
  checked([...first!, ...second!])
  expect(addresses()).toEqual([1, 2, 3].map(page => `https://itch.io/my-purchases?page=${page}&format=json`))
  // Else a person who is signed out gets a page to sign in.
  expect(asked[0]!.headers.get('accept')).toBe('application/json')
})

test('purchases that nobody can read are an error, and not a library without a game', async () => {
  const odd = { num_items: 2, page: 1, content: '<div class="purchase">Celeste</div>' }
  const { context } = fakeContext({ [PURCHASES]: inTurn(odd, { num_items: 0, page: 2, content: '' }) })
  await expect(Array.fromAsync(itch.library!(context))).rejects.toThrow('itch.io shows purchases of another form')
})

test('nobody signed in is told apart from an answer that says nothing', async () => {
  const empty = { num_items: 0, page: 1, content: '' }
  const signedIn = fakeContext({ [PURCHASES]: inTurn(empty, empty) }).context
  expect(await itch.account!.check(signedIn)).toEqual({})
  expect(await Array.fromAsync(itch.library!(signedIn))).toEqual([])
  const signedOut = fakeContext({ [PURCHASES]: signedOutAnswer }).context
  expect(await itch.account!.check(signedOut)).toBeNull()
  await expect(Array.fromAsync(itch.library!(signedOut))).rejects.toMatchObject({ name: 'SignedOut' })
  for (const answer of ['<h1>Just a moment</h1>', 503]) {
    const broken = fakeContext({ [PURCHASES]: answer }).context
    await expect(itch.account!.check(broken)).rejects.toThrow(/^itch\.io answered \d+$/)
    await expect(Array.fromAsync(itch.library!(broken))).rejects.toThrow(/^itch\.io answered \d+$/)
  }
})

test('a person signs in at itch.io, and its session answers for the same site', () => {
  const { signInUrl, domains } = itch.account!
  expect(signInUrl).toBe('https://itch.io/login')
  expect(new URL(signInUrl).origin).toBe(itch.origin.url)
  expect(domains[0]).toBe('itch.io')
})
