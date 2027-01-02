import type { Answer, Answers } from './context.ts'

import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { isNamed } from '../../../src/page/hosts.ts'
import { gog } from '../../../src/sources/gog/index.ts'
import { all, parseHtml } from '../../../src/sources/html.ts'
import { steam } from '../../../src/sources/steam/index.ts'
import { createStore } from '../../../src/worker/store.ts'
import { checked, taken } from './context.ts'
import { saved as savedAtGog } from './gog-context.ts'
import { CARD, entry, ITEMS, JAPAN, questionOf, REFUSED, setup, STOPS, TAGS } from './steam-context.ts'

// The answers to somebody signed in are written by hand. Real libraries were read with this code on January 1, 2027.

const DETAILS = 'store.steampowered.com/api/appuserdetails/'
const OWNED = 'store.steampowered.com/dynamicstore/userdata/'
const owning = (apps: number[], packages: number[] = [1]) => ({ rgWishlist: [], rgOwnedPackages: packages, rgOwnedApps: apps, rgFollowedApps: [] })
const RENEWAL = 'login.steampowered.com/jwt/ajaxrefresh'
const SET = 'store.steampowered.com/login/settoken'
const NOBODY = { [DETAILS]: { 440: { success: false } }, [OWNED]: owning([], []), [RENEWAL]: { success: false, error: 21 } }

/** Steam's answer for any numbers, each of them a game unless `entries` has it. */
const games = (...entries: { id: number }[]) => (url: URL) => {
  const numbers: number[] = questionOf(url).ids.map(({ appid }: { appid: number }) => appid)
  return { response: { store_items: numbers.map(appid => entries.find(({ id }) => id === appid) ?? { ...entry(730), id: appid, appid }) } }
}
const libraryOf = (apps: number[], answers: Answers = {}, country?: string) => {
  const { context, ...rest } = setup({ [OWNED]: owning(apps), [ITEMS]: games(), ...answers }, country)
  return { ...rest, pages: () => steam.library!(context) }
}

test.for([
  ['who has details of a game', { [DETAILS]: { 440: { success: true, data: { is_owned: true } } } }, {}, 1],
  ['who owns games', { [OWNED]: owning([440]) }, {}, 2],
  ['who owns no more than a pack', { [OWNED]: owning([], [469]) }, {}, 2],
  ['nobody', {}, null, 3],
] as const)('Steam tells %s from anybody else', async ([, answers, found, questions]) => {
  const { context, askedSignedIn } = setup({ ...NOBODY, ...answers })
  expect(await steam.account!.check(context)).toEqual(found)
  expect(askedSignedIn.map(({ url }) => url)).toEqual([
    'https://store.steampowered.com/api/appuserdetails/?appids=440', 'https://store.steampowered.com/dynamicstore/userdata/',
    'https://login.steampowered.com/jwt/ajaxrefresh',
  ].slice(0, questions))
})

/** As Steam gave it on January 2, 2027, with other values. */
const NEXT = { success: true, login_url: `https://${SET}`, steamID: '76561190000000000', nonce: 'a+b/c=', redir: 'https://store.steampowered.com/', auth: 'd&e' }

test('whoever signed in more than a day ago is let in again, the way a script on the pages of Steam\'s store does it', async () => {
  const { context, askedSignedIn } = setup({ ...NOBODY, [RENEWAL]: NEXT, [SET]: { result: 1, rtExpiry: 1_800_000_000 } })
  expect(await steam.account!.check(context)).toEqual({})
  const [renewal, set, ...more] = askedSignedIn.slice(2)
  expect(more).toEqual([])
  const formOf = async (request: Request) => [request.method, request.url, Object.fromEntries(new URLSearchParams(await request.text()))]
  expect(await formOf(renewal!)).toEqual(['POST', `https://${RENEWAL}`, { redir: 'https://store.steampowered.com/' }])
  expect(await formOf(set!)).toEqual(['POST', NEXT.login_url, { ...NEXT, success: 'true' }])
  for (const { url, headers } of [renewal!, set!]) {
    // It is the store's own page that asks, by these also where FKN's extension asks for it.
    expect(Object.fromEntries(headers)).toEqual({ 'content-type': 'application/x-www-form-urlencoded', origin: 'https://store.steampowered.com', referer: 'https://store.steampowered.com/' })
    // Then it comes from the person's own browser, so the privacy page has both sites.
    expect(isNamed(url)).toBe(true)
  }
})

test.for<[string, Answers]>([
  ['the next one is refused', { [RENEWAL]: NEXT, [SET]: { result: 8 } }],
  ['Steam is down in the middle of it', { [RENEWAL]: NEXT, [SET]: 'Something went wrong' }],
  ['its sign-in does not answer', { [RENEWAL]: () => { throw Error('down') } }],
])('where %s, a person signs in again', async ([, answers]) => {
  expect(await steam.account!.check(setup({ ...NOBODY, ...answers }).context)).toBe(null)
})

test('a renewal that no sign-out would wait for is left out', async () => {
  const waiting = vi.spyOn(navigator.locks, 'request').mockRejectedValue(new DOMException('The time is over', 'TimeoutError'))
  const { context, askedSignedIn } = setup({ ...NOBODY, [RENEWAL]: NEXT, [SET]: { result: 1 } })
  expect(await steam.account!.check(context)).toBe(null)
  expect(askedSignedIn).toHaveLength(2)
  waiting.mockRestore()
})

test('an account that Steam gives no answer about is no sign of nobody', async () => {
  for (const failing of [DETAILS, OWNED]) {
    const { context } = setup({ ...NOBODY, [failing]: 429 })
    await expect(steam.account!.check(context)).rejects.toMatchObject({ name: 'Error', message: 'store.steampowered.com answered 429' })
  }
})

test('a library has the games a person owns, and nothing else of theirs', async () => {
  const items = [1599600, 378648, 440820, 3841850, 1201280, 1289670, 266410, 601360, 1293830, 999999999].map(entry)
  const { pages, asked, questionsAt } = libraryOf(items.map(({ id }) => id), { [ITEMS]: games(...items) })
  const [given, ...more] = await Array.fromAsync(pages())
  expect(more).toEqual([])
  const rows = given!.filter(({ title }) => title)
  expect(given!.slice(rows.length)).toEqual([{ uri: 'steam:999999999', title: '' }])
  expect(checked(steam, rows).map(({ title, listing }) => [title, listing!.isOwned, listing!.launcher])).toEqual([
    ['PlateUp!', true, 'steam://run/1599600'],
    ['iRacing', true, 'steam://run/266410'],
    ['Portal: Revolution', true, 'steam://run/601360'],
    // Taken out of the store.
    ['Forza Horizon 4', true, 'steam://run/1293830'],
  ])
  expect(rows[0]).toMatchObject({ developers: ["It's happening"], covers: [{ width: 600 }, { width: 1232 }], listing: { price: { amount: 575 } } })
  expect(questionsAt(ITEMS)).toEqual([{ ids: items.map(({ id }) => ({ appid: id })), context: JAPAN, data_request: CARD }])
  // What a person owns is asked for as them, and all else without them.
  expect(asked.map(({ host }) => host)).toEqual(Array(3).fill('api.steampowered.com'))
})

/** The entries of the fixtures, but in one country no more than the name of some. */
const hiddenIn = (country: string, ...hidden: number[]) => (url: URL) => {
  const { ids, context } = questionOf(url)
  const store_items = ids.map(({ appid }: { appid: number }) => context.country_code === country && hidden.includes(appid)
    ? { ...entry(288570), id: appid, appid, name: entry(appid).name }
    : entry(appid))
  return { response: { store_items } }
}

test('of what is not offered here Steam is asked as elsewhere, but not for the price', async () => {
  const { pages, questionsAt } = libraryOf([1296360, 1599600, 378648, 730, 288570], { [ITEMS]: hiddenIn('JP', 1599600, 378648, 730) })
  const [rows] = await Array.fromAsync(pages())
  const told = checked(steam, rows!).map(({ title, kind, covers, listing }) => [title, kind, covers?.length, listing!.price?.amount, listing!.launcher])
  expect(told).toEqual([
    ['Archvale', 'GAME', 2, 608, 'steam://run/1296360'],
    ['PlateUp!', 'GAME', 2, undefined, 'steam://run/1599600'],
    ['Counter-Strike 2', 'GAME', 2, 0, 'steam://run/730'],
    // Offered nowhere, it is no more than a name.
    ['Wolfenstein: The New Order', undefined, undefined, undefined, 'steam://run/288570'],
  ])
  expect(rows![2]!.tags).toEqual(['Shooter'])
  expect(rows!.every(({ listing }) => listing!.isOwned)).toBe(true)
  const [here, elsewhere, ...more] = questionsAt(ITEMS)
  expect(elsewhere).toEqual({ ...here, ids: [1599600, 378648, 730, 288570].map(appid => ({ appid })), context: { ...JAPAN, country_code: 'US' } })
  expect(more).toEqual([])
  // Whoever is in the United States lacks what only Japan gets.
  const { pages: pagesThere, questionsAt: askedThere } = libraryOf([1599600], { [ITEMS]: hiddenIn('US', 1599600) }, 'US')
  expect((await Array.fromAsync(pagesThere()))[0]![0]).toMatchObject({ title: 'PlateUp!', kind: 'GAME' })
  expect(askedThere(ITEMS).map(({ context }) => context.country_code)).toEqual(['US', 'JP'])
})

test('a game that is offered nowhere is owned all the same, with no more than its name', async () => {
  const nameAlone = {
    uri: 'steam:288570',
    ids: ['steam:288570'],
    title: 'Wolfenstein: The New Order',
    listing: { url: 'https://store.steampowered.com/app/288570', launcher: 'steam://run/288570', isOwned: true },
  }
  const [rows] = await Array.fromAsync(libraryOf([288570], { [ITEMS]: games(entry(288570)) }).pages())
  expect(checked(steam, rows!)).toEqual([nameAlone])
  // Nor does it cost the library anything when the question for elsewhere fails.
  const failing = (url: URL) => questionOf(url).context.country_code === 'US' ? 500 : games(entry(288570))(url)
  expect((await Array.fromAsync(libraryOf([288570, 1], { [ITEMS]: failing }).pages()))[0]).toMatchObject([{ title: 'Counter-Strike 2' }, nameAlone])
})

/** What Pipe makes of a number without a name at Steam, by the answer of GOG's games database. */
const unnamed = (number: number, answer: Answer, ...owned: number[]) =>
  steam.unnamed!(`steam:${number}`, new Set([number, ...owned].map(number => `steam:${number}`)), setup({ [`gamesdb.gog.com/platforms/steam/external_releases/${number}`]: answer }).context)
const deadpool = (change: object = {}) => ({ ...savedAtGog('gamesdb-deadpool-from-steam'), ...change })

test('a game that left the store has its name and picture from GOG, and is owned and started like any other', async () => {
  const cover = 'https://images.gog-statics.com/33b52d351988b616cf598ab45560843da7fcefdffb1fe0a2d169fbd931d04b83'
  expect(checked(steam, [await unnamed(224060, deadpool())])).toEqual([{
    uri: 'steam:224060',
    ids: ['steam:224060'],
    title: 'Deadpool',
    summary: 'A hero who talks too much. He talks to you as well.',
    releaseDate: '2013-06-25',
    genres: ['Adventure', 'Shooter', "Hack and slash/Beat 'em up"],
    developers: ['High Moon Studios'],
    publishers: ['Activision'],
    covers: [{ url: `${cover}_product_tile_180x240_2x.webp`, width: 360, height: 480, preview: `${cover}_product_tile_117h_2x.webp` }],
    listing: { url: 'https://steamcommunity.com/app/224060', launcher: 'steam://run/224060', isOwned: true },
  }])
})

test('its day is that of its release at Steam, or else of the game', async () => {
  const dayOf = async (first_release_date: string | null) => (await unnamed(224060, deadpool({ first_release_date }))).releaseDate
  expect(await dayOf('2008-05-30T00:00:00+0000')).toBe('2008-05-30')
  expect(await dayOf(null)).toBe('2013-06-25')
})

test('it is one game with the same one at GOG', async () => {
  const store = createStore([gog, steam], () => ({ joined: [], apart: [], follows: new Set(), hides: new Set() }))
  const price = { amount: 20, fullAmount: 20, currency: 'USD' }
  store.put(gog, [{ uri: 'gog:1', title: 'Deadpool™', publishers: ['Activision'], releaseDate: '2015-11-18', listing: { url: 'https://www.gog.com/en/game/deadpool', price } }])
  store.put(steam, [await unnamed(224060, deadpool())])
  expect(store.games()).toMatchObject([{ title: 'Deadpool', isOwned: true, listings: [{ origin: 'steam', isOwned: true }, { origin: 'gog', isOwned: false }] }])
})

test.for<[string, number, Answer]>([
  ['the test branch of a game', 700580, savedAtGog('gamesdb-rust-staging-from-steam')],
  ['a test server with an entry of its own', 224060, deadpool({ title: { '*': 'Just Survive Test Server' } })],
  ['a beta with an entry of its own', 224060, deadpool({ title: { '*': 'Deadpool (Beta)' } })],
  ['a demo with an entry of its own', 224060, deadpool({ title: { '*': 'Deadpool Demo' } })],
  ['a playtest with an entry of its own', 224060, deadpool({ title: { '*': 'Deadpool Playtest' } })],
  ['an add-on', 224060, deadpool({ type: 'dlc' })],
  ['a tool', 224060, deadpool({ type: 'spam' })],
  ['a game without a name', 224060, deadpool({ title: { '*': ' ' } })],
  ['what the database does not know', 224060, 404],
])('%s is no game', async ([, number, answer]) => {
  expect(await unnamed(number, answer)).toEqual({ uri: `steam:${number}`, title: '' })
})

test('an edition that stood beside the plain game is one too', async () => {
  const plain = savedAtGog('gamesdb-rust-staging-from-steam')
  expect(await unnamed(700580, { ...plain, title: { '*': 'Rust Gold' } })).toMatchObject({ title: 'Rust Gold' })
  expect(await unnamed(700580, { ...plain, title: { '*': 'Rust: Deluxe Edition' } })).toMatchObject({ title: 'Rust: Deluxe Edition' })
})

test('a game under the number it had before is one for whoever has no other', async () => {
  // GOG files the two numbers under one game, the new one first.
  const old = savedAtGog('gamesdb-rust-staging-from-steam')
  const renumbered = { ...old, title: old.game.title }
  expect(await unnamed(700580, renumbered)).toMatchObject({ uri: 'steam:700580', title: 'Rust', listing: { isOwned: true } })
  expect(await unnamed(700580, renumbered, 252490)).toEqual({ uri: 'steam:700580', title: '' })
})

test('a game can have such a word in its name, and a question that fails says nothing of it', async () => {
  expect(await unnamed(224060, deadpool({ title: { '*': 'Test Drive Unlimited 2' } }))).toMatchObject({ title: 'Test Drive Unlimited 2' })
  await expect(unnamed(224060, 500)).rejects.toThrow(/^gamesdb\.gog\.com answered 500$/)
})

test('a game to come can be owned, but not started', async () => {
  const [rows] = await Array.fromAsync(libraryOf([5604610], { [ITEMS]: games(entry(5604610)) }).pages())
  expect(rows![0]!.listing).toMatchObject({ isOwned: true, launcher: undefined })
})

test('one odd entry costs a library no other', async () => {
  const store_items = [null, { success: 1, appid: 2, name: 'Bare', type: 0 }, entry(1296360)]
  const [rows] = await Array.fromAsync(libraryOf([1, 2, 3], { [ITEMS]: { response: { store_items } } }).pages())
  expect(taken(steam, rows!).rows.map(({ title }) => title)).toEqual(['Bare', 'Archvale'])
})

const numbers = (length: number) => Array.from({ length }, (_, index) => index + 1)
/** One answer after another, whenever `answer` is told a page by its first number. */
const slowly = () => {
  const waiting = new Map<number, (given: 'games' | number) => void>()
  let most = 0
  return {
    waiting: () => [...waiting.keys()],
    most: () => most,
    answer: (first: number, given: 'games' | number = 'games') => { waiting.get(first)!(given); waiting.delete(first) },
    [ITEMS]: async (url: URL) => {
      const { promise, resolve } = Promise.withResolvers<'games' | number>()
      waiting.set(questionOf(url).ids[0].appid, resolve)
      most = Math.max(most, waiting.size)
      const given = await promise
      return given === 'games' ? games()(url) : given
    },
  }
}

test('a large library comes 200 games at a time, three questions at once, each page when it is there', async () => {
  const { answer, waiting, most, ...answers } = slowly()
  const { pages, questionsAt } = libraryOf(numbers(1001), answers)
  const reading = pages()[Symbol.asyncIterator]()
  const next = async () => {
    const { value } = await reading.next()
    return [value[0].uri, value.length]
  }

  const third = next()
  await expect.poll(waiting).toEqual([1, 201, 401])
  answer(401)
  expect(await third).toEqual(['steam:401', 200])
  const first = next()
  await expect.poll(waiting).toEqual([1, 201, 601])
  // Two that come at the same time are two pages.
  answer(1)
  answer(201)
  expect([await first, await next()]).toEqual([['steam:1', 200], ['steam:201', 200]])
  const last = next()
  await expect.poll(waiting).toEqual([601, 801, 1001])
  answer(1001)
  expect(await last).toEqual(['steam:1001', 1])
  answer(801)
  answer(601)
  expect(new Set([(await next())[0], (await next())[0]])).toEqual(new Set(['steam:601', 'steam:801']))
  expect((await reading.next()).done).toBe(true)
  expect(most()).toBe(3)
  expect(questionsAt(ITEMS).flatMap(({ ids }) => ids.map(({ appid }: { appid: number }) => appid))).toEqual(numbers(1001))
})

test('a page that fails costs no other page, but the library says so at its end', async () => {
  const answers = { [ITEMS]: (url: URL) => questionOf(url).ids[0].appid === 201 ? 500 : games()(url) }
  const given: number[] = []
  const read = async () => { for await (const rows of libraryOf(numbers(900), answers).pages()) given.push(rows.length) }
  await expect(read()).rejects.toThrow(/^api\.steampowered\.com answered 500$/)
  expect(given.toSorted((one, other) => one - other)).toEqual([0, 100, 200, 200, 200])
})

test('nobody has no library, and whoever owns no game an empty one', async () => {
  const signedOut = setup({ ...NOBODY, [ITEMS]: games() })
  await expect(Array.fromAsync(steam.library!(signedOut.context))).rejects.toMatchObject({ name: 'SignedOut' })
  expect(signedOut.questionsAt(ITEMS)).toEqual([])
  expect(await Array.fromAsync(libraryOf([]).pages())).toEqual([])
  // Not even a pack, as in a new account: that they are signed in only the other answer says.
  expect(await Array.fromAsync(libraryOf([], { ...NOBODY, [DETAILS]: { 440: { success: true } } }).pages())).toEqual([])
  const failing = Array.fromAsync(libraryOf([1], { [OWNED]: 503 }).pages())
  await expect(failing).rejects.toMatchObject({ name: 'Error', message: 'store.steampowered.com answered 503' })
})

test('a library comes without prices when those fail, and with those of the United States where Steam knows no country', async () => {
  const [rows] = await Array.fromAsync(libraryOf([1296360], { [ITEMS]: games(entry(1296360)), [STOPS]: 500, [TAGS]: 500 }).pages())
  expect(checked(steam, rows!)[0]).toMatchObject({ title: 'Archvale', listing: { isOwned: true, price: undefined } })
  const elsewhere = libraryOf([1296360], { [ITEMS]: games(entry(1296360)), [STOPS]: REFUSED }, 'CW')
  expect((await Array.fromAsync(elsewhere.pages()))[0]![0]!.listing!.price).toMatchObject({ amount: 608, currency: 'USD' })
  expect(elsewhere.questionsAt(ITEMS).map(({ context }) => context.country_code)).toEqual(['US'])
})

const { signInUrl, domains, marker } = steam.account!

test('the sign-in starts and ends at the store, and every place on its way is named', () => {
  const end = new URL(new URL(signInUrl).searchParams.get('redir')!, signInUrl.slice(0, signInUrl.indexOf('login')))
  expect(end.href).toBe('https://store.steampowered.com/subscriber_agreement/english/')
  expect(end.origin).toBe(steam.origin.url)
  // All that Steam's page for signing in may ask, by its own policy, but for the host of its files.
  const policy = 'https://api.steampowered.com/ https://steamcommunity.com/ https://login.steampowered.com/ https://store.steampowered.com/ '
    + 'https://help.steampowered.com/ https://checkout.steampowered.com/ https://steam.tv/'
  expect(new Set(domains)).toEqual(new Set(policy.split(' ').map(url => new URL(url).host)))
})

test('somebody signed in is seen by their name or picture in the head of the page', () => {
  const found = (html: string) => all(marker!, parseHtml(html)).length
  expect(found(readFileSync(new URL('../../fixtures/steam/page-signed-out.html', import.meta.url), 'utf8'))).toBe(0)
  const head = (inside: string) => `<div id="global_header"><div id="global_actions"><div id="global_action_menu">${inside}</div></div></div>`
  expect(found(head('<button class="pulldown global_action_link" id="account_pulldown">player</button>'))).toBe(1)
  expect(found(head('<div class="popup_block_new" id="account_dropdown" style="display: none;"></div>'))).toBe(1)
  expect(found(head('<a class="user_avatar playerAvatar" href="https://steamcommunity.com/id/player/"></a>'))).toBe(1)
  // Whoever writes a review has a picture too.
  expect(found('<div class="review"><a class="user_avatar"></a></div>')).toBe(0)
  // FKN looks for nothing that compares only a piece of an attribute.
  expect(marker).not.toMatch(/[~|^$*]=/)
})
