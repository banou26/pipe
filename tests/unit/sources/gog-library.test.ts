import type { Answers } from './context.ts'

import { expect, test } from 'vite-plus/test'

import { gog } from '../../../src/sources/gog/index.ts'
import { checked, fakeContext, spoiled, taken } from './context.ts'
import { saved } from './gog-context.ts'

// The answers to somebody signed in are written by hand. Real libraries were read with this code on January 1, 2027.

const WHO = 'www.gog.com/userData.json'
const LIST = 'www.gog.com/account/getFilteredProducts'
const PRICES = 'api.gog.com/products/1453375253/prices'
const CATALOGUE = 'catalog.gog.com/v1/catalog'
const SIGN_IN_PAGE = '<!DOCTYPE html><html><body>Log in</body></html>'

const PICTURE = '27d65260098fedca970a717b09a3e2513d8c2a84d02a81ac508b768c011cb46b'
const owned = (id: number, slug: string, title: string) =>
  ({ id, slug, title, image: `//images-1.gog-statics.com/${PICTURE}`, worksOn: { Windows: true, Mac: false, Linux: true }, isGame: true })
const OWNED = [
  owned(1207658787, 'heroes_of_might_and_magic_3_complete_edition', 'Heroes of Might and Magic\u00ae 3: Complete'),
  // No longer sold.
  owned(1207658691, 'unreal_tournament_goty', ' Unreal  Tournament GOTY'),
]
const catalogue = () => ({ ...saved('catalogue'), pages: 1 })
const setup = (answers: Answers) => fakeContext({ [PRICES]: saved('prices-stardew-valley-jp'), [CATALOGUE]: catalogue(), ...answers })

test('GOG tells who is signed in, and is asked for data and not for a page', async () => {
  const { context, askedSignedIn } = setup({ [WHO]: { isLoggedIn: true, username: 'player' } })
  expect(await gog.account!.check(context)).toEqual({ name: 'player' })
  expect(askedSignedIn.map(({ url }) => url)).toEqual(['https://www.gog.com/userData.json'])
  expect(askedSignedIn[0]!.headers.get('accept')).toBe('application/json')
  expect(await gog.account!.check(setup({ [WHO]: { isLoggedIn: false, country: 'JP' } }).context)).toBeNull()
})

test('whoever is sent to the sign-in is signed out, and any other failure is one', async () => {
  for (const answer of [403, SIGN_IN_PAGE]) {
    const { context } = setup({ [WHO]: answer, [LIST]: answer })
    await expect(gog.account!.check(context)).rejects.toMatchObject({ name: 'SignedOut' })
    await expect(Array.fromAsync(gog.library!(context))).rejects.toMatchObject({ name: 'SignedOut' })
  }
  await expect(gog.account!.check(setup({ [WHO]: 500 }).context)).rejects.toMatchObject({ name: 'Error', message: 'www.gog.com answered 500' })
})

test('a library comes page after page, with the price and makers by which the same game is found elsewhere', async () => {
  // The shop sells the second one as a pack, with another number and address.
  const witcher = owned(1495134320, 'the_witcher_3_wild_hunt_game_of_the_year_edition_game', 'The Witcher 3: Wild Hunt \u2014 Remastered')
  const pages = [[OWNED[0]], [witcher], [owned(1361243432, 'manor_lords', 'Manor Lords')]]
  const { context, asked, askedSignedIn } = setup({
    [LIST]: ({ searchParams }) => ({ totalPages: 3, products: pages[Number(searchParams.get('page')) - 1]! }),
  })
  const rows = await Array.fromAsync(gog.library!(context))
  expect(rows).toHaveLength(3)
  for (const page of rows) checked(gog, page)
  expect(rows.flat().map(({ uri, developers, listing }) => [uri, developers, listing!.price?.fullAmount, listing!.isOwned])).toEqual([
    ['gog:1207658787', ['New World Computing, Inc.'], 9.99, true],
    ['gog:1495134320', ['CD PROJEKT RED'], 6600, true],
    ['gog:1361243432', ['Slavic Magic'], 39.99, true],
  ])
  expect(askedSignedIn.map(({ url, headers }) => [url, headers.get('accept')])).toEqual([1, 2, 3].map(page =>
    [`https://www.gog.com/account/getFilteredProducts?hiddenFlag=0&mediaType=1&sortBy=title&page=${page}`, 'application/json']))
  const questions = asked.filter(({ host }) => host === 'catalog.gog.com')
  expect(rows[1]![0]!.listing!.url).toBe('https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition')
  expect(questions.map(({ searchParams }) => searchParams.get('offerIds'))).toEqual(['in:1207658787', 'in:1640424747', 'in:1361243432'])
})

test('cards ask the shop for up to a hundred games at once, by what it sells them as', async () => {
  const { context, asked } = setup({})
  const many = Array.from({ length: 99 }, (_, index) => `gog:${index + 1}`)
  const pages = await Array.fromAsync(gog.cards!(['gog:1495134320', ...many, 'gog:1207658787'], context))
  expect(checked(gog, pages[0]!)).toContainEqual(expect.objectContaining({ uri: 'gog:1495134320', stage: 'RELEASED', listing: expect.objectContaining({ price: expect.objectContaining({ fullAmount: 6600 }) }) }))
  const questions = asked.filter(({ host }) => host === 'catalog.gog.com').map(({ searchParams }) => searchParams.get('offerIds')!.split(','))
  expect(questions.map(ids => [ids.length, ids[0]])).toEqual([[100, 'in:1640424747'], [1, 'in:1207658787']])
})

test('a game the catalogue does not know shows what the library tells, also when the catalogue fails', async () => {
  const wide = `https://images.gog-statics.com/${PICTURE}`
  const tournament = {
    uri: 'gog:1207658691',
    ids: ['gog:1207658691', 'gog-slug:unreal_tournament_goty'],
    title: 'Unreal Tournament GOTY',
    covers: [{ url: `${wide}_product_tile_540w_2x.webp`, width: 1080, height: 500, preview: `${wide}_product_tile_117h_2x.webp` }],
    systems: ['WINDOWS', 'LINUX'],
    listing: { url: 'https://www.gog.com/en/game/unreal_tournament_goty', isOwned: true },
  }
  const list = { [LIST]: { totalPages: 1, products: OWNED } }
  const { context, asked } = setup(list)
  const [[heroes, unknown]] = await Array.fromAsync(gog.library!(context)) as [[object, object]]
  expect(unknown).toEqual(tournament)
  expect(heroes).toMatchObject({ publishers: ['Ubisoft'], covers: [{ width: 342 }, { width: 1080 }], listing: { rating: { score: 96 } } })
  expect(asked.at(-1)!.searchParams.get('offerIds')).toBe('in:1207658787,1207658691')
  expect(asked.at(-1)!.searchParams.get('limit')).toBe('100')
  const [rows] = await Array.fromAsync(gog.library!(setup({ ...list, [CATALOGUE]: 500 }).context))
  expect(rows).toHaveLength(2)
  expect(rows![1]).toEqual(tournament)
  expect(rows![0]).toMatchObject({ uri: 'gog:1207658787', listing: { isOwned: true } })
})

test('whatever one field of an owned game turns into, the library stays', async () => {
  const list = { totalPages: 1, products: [OWNED[1], OWNED[0]] }
  const libraryOf = async (answer: object) => taken(gog, (await Array.fromAsync(gog.library!(setup({ [LIST]: answer }).context))).flat()).rows
  const [tournament, heroes] = await libraryOf(list)
  for (const { field, copy, change } of spoiled(list, ({ products }) => products[0]!)) {
    const rows = await libraryOf(copy)
    expect(rows.at(-1), change).toEqual(heroes)
    if (['id', 'slug', 'title'].includes(field)) continue
    expect(rows[0], change).toMatchObject({ uri: tournament!.uri, title: tournament!.title, listing: { isOwned: true } })
  }
  expect(await libraryOf({ ...list, products: [null, 5, {}, OWNED[0]] })).toEqual([heroes])
  // Nor does one odd game of the catalogue cost the others their price.
  const products = [null, ...saved('catalogue').products]
  const rows = await Array.fromAsync(gog.library!(setup({ [LIST]: list, [CATALOGUE]: { ...catalogue(), products } }).context))
  expect(taken(gog, rows.flat()).rows).toEqual([tournament, heroes])
})

test('an empty library is one', async () => {
  // Asked for no product at all, the catalogue could name any.
  expect((await Array.fromAsync(gog.library!(setup({ [LIST]: { totalPages: 0, products: [] } }).context))).flat()).toEqual([])
})

test('a file is had from the address that leads a signed in browser to it, and any other to the sign-in', async () => {
  const { context } = setup({ 'api.gog.com/products/1453375253': saved('v1-stardew-valley'), 'api.gog.com/products/1': 404 })
  const partOf = (id: string) => gog.download!(`gog:${id}/installer_windows_en`, 'en1installer0', context)
  expect(await partOf('1453375253')).toEqual({ url: 'https://www.gog.com/downloads/stardew_valley/en1installer0', isPage: true })
  expect(await partOf('1')).toBeNull()
})

test('the sign-in starts and ends at places it names', () => {
  const { signInUrl, domains } = gog.account!
  const end = new URL(new URL(signInUrl).searchParams.get('redirect_uri')!)
  expect(end.href).toBe('https://www.gog.com/on_login_success?returnTo=/en/games')
  for (const { host } of [new URL(signInUrl), end]) expect(domains).toContain(host)
  // GOG sends the first of them on to its form there.
  expect(domains).toContain('login.gog.com')
  // The session is asked at the store's own address.
  expect(end.origin).toBe(gog.origin.url)
})
