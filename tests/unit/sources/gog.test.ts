import type { GamePageQuestion } from '../../../src/sources/types.ts'
import type { Answers } from './context.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { GENRES } from '../../../src/sources/genres.ts'
import { gog } from '../../../src/sources/gog/index.ts'
import { checked, fakeContext, spoiled, taken, told } from './context.ts'
import { saved } from './gog-context.ts'

const PRICES = 'api.gog.com/products/1453375253/prices'
const CATALOGUE = 'catalog.gog.com/v1/catalog'

const setup = (catalogue: Answers[string]) => {
  const { context, asked } = fakeContext({ [PRICES]: saved('prices-stardew-valley-jp'), [CATALOGUE]: catalogue })
  return {
    asked,
    ask: (question: Partial<GamePageQuestion> = {}) => gog.gamePage!({ page: 1, ...question }, context),
    /** What the catalogue was asked. */
    questions: () => asked.filter(({ host }) => host === 'catalog.gog.com').map(({ searchParams }) => Object.fromEntries(searchParams)),
  }
}

beforeEach(() => { vi.setSystemTime('2027-01-05') })
afterEach(() => { vi.useRealTimers() })

test('a game of the catalogue comes with all that its entry tells', async () => {
  const { games } = (await setup(saved('catalogue')).ask())!
  const picture = (hash: string, formatter: string) => `https://images.gog-statics.com/${hash}_${formatter}.webp`
  const [upright, wide, screenshot] = [
    '79ac87014addb87a16fb636a404ff8b667865f7059b9bc0a8438b69d17ddd88b',
    '536b00d90b91d9248d08aff37920d9706995337cb708cb69fa45e7900edf80b7',
    '7f90d3ceac2d240ff069544bd11ea2f5c3bab17c39a812dc2d37479e8958e243',
  ] as const
  expect(games[0]).toEqual({
    // The shop has it as the pack 1640424747, which holds this one game.
    uri: 'gog:1495134320',
    ids: ['gog:1495134320', 'gog:1640424747', 'gog-slug:the_witcher_3_wild_hunt_game_of_the_year_edition'],
    title: 'The Witcher 3: Wild Hunt \u2014 Remastered',
    kind: 'GAME',
    stage: 'RELEASED',
    developers: ['CD PROJEKT RED'],
    publishers: ['CD PROJEKT RED'],
    releaseDate: '2016-08-30',
    systems: ['WINDOWS'],
    genres: ['Role-playing', 'Adventure'],
    tags: ['Adventure', 'Fantasy'],
    covers: [
      { url: picture(upright, 'product_tile_374h_2x'), width: 342, height: 482, preview: picture(upright, 'product_tile_117h_2x') },
      { url: picture(wide, 'product_tile_540w_2x'), width: 1080, height: 500, preview: picture(wide, 'product_tile_117h_2x') },
    ],
    screenshots: [{ url: picture(screenshot, 'ggvgl_2x'), preview: picture(screenshot, 'product_card_screenshot_600') }],
    listing: {
      url: 'https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition',
      addedAt: '2016-08-29',
      price: { amount: 2640, fullAmount: 6600, currency: 'JPY' },
      rating: { score: 96, count: 14403 },
    },
  })
  checked(gog, games)
})

test('whatever one field of a game turns into, the shelf and the rest of the game stay', async () => {
  const answer = saved('catalogue')
  const whole = taken(gog, (await setup(answer).ask())!.games).rows
  for (const { field, copy, change } of spoiled(answer, ({ products }) => products[0])) {
    const { rows } = taken(gog, (await setup(copy).ask())!.games)
    // Without these three nobody knows which game it is.
    const isNameless = ['id', 'slug', 'title'].includes(field) && rows.length === 6
    expect(rows.slice(isNameless ? 0 : 1), change).toEqual(whole.slice(1))
    expect(JSON.stringify(rows[0]), change).not.toMatch(/undefined|null|NaN/)
    if (isNameless) continue
    const lost = told(whole[0]!).filter(name => !told(rows[0]!).includes(name))
    // The price also tells a demo from a game.
    expect(lost.length, `${change} costs ${lost.join(', ')}`).toBeLessThanOrEqual(field === 'price' ? 2 : 1)
  }
  // What stands where the first game was is no game at all.
  for (const nothing of [null, 5, 'a game', {}, []]) {
    const { games } = (await setup({ ...answer, products: [nothing, ...answer.products.slice(1)] }).ask())!
    expect(taken(gog, games).rows).toEqual(whole.slice(1))
  }
})

test('a field that GOG writes in another way than before is reported', async () => {
  const answer = saved('catalogue')
  answer.products[0].genres = { rpg: 'Role-playing' }
  expect(taken(gog, (await setup(answer).ask())!.games).faults).toEqual(['gog:1495134320.genres is no list'])
})

test('a maker with a space at the end of its name is the maker without', async () => {
  const answer = saved('catalogue')
  Object.assign(answer.products[0], { developers: ['Mimimi Productions ', ' '], publishers: [' Blue Ridge  Games'] })
  expect((await setup(answer).ask())!.games[0]).toMatchObject({ developers: ['Mimimi Productions'], publishers: ['Blue Ridge Games'] })
})

test('packs, demos, games in early access and games that are not out are told apart', async () => {
  const catalogue = saved('catalogue')
  // A pack of several games, or one whose title is not that of the game inside.
  Object.assign(catalogue.products[0], { id: '1604726955', title: 'Fallout Franchise Bundle' })
  const { games } = (await setup(catalogue).ask())!
  expect(games.map(({ title, kind, stage }) => [title, kind, stage])).toEqual([
    ['Fallout Franchise Bundle', 'PACK', 'RELEASED'],
    ['Heroes of Might and Magic\u00ae 3: Complete', 'GAME', 'RELEASED'],
    ['The Witcher 4', 'GAME', 'UPCOMING'],
    ['Manor Lords', 'GAME', 'EARLY'],
    // It has the tag "demo" and a price.
    ['Moons of Ardan', 'GAME', 'EARLY'],
    // No tag, but its name says it.
    ['Shogun Showdown: Prologue', 'DEMO', 'RELEASED'],
    ['NORCO Act One', 'DEMO', 'RELEASED'],
  ])
  expect(games[5]!.systems).toEqual(['WINDOWS', 'LINUX', 'MACOS'])
})

test('a full game is no demo, whatever its name and however low its price', async () => {
  const catalogue = saved('catalogue')
  const prologue = catalogue.products[5]
  prologue.price.baseMoney.amount = '9.99'
  expect((await setup(catalogue).ask())!.games[5]).toMatchObject({ kind: 'GAME', listing: { price: { amount: 0, fullAmount: 9.99 } } })
  prologue.price.baseMoney.amount = '0.00'
  for (const [title, kind] of [['Demolition Inc', 'GAME'], ['Democracy 5', 'GAME'], ['Outcast 2 DEMO', 'DEMO'], ['Demo: Outcast', 'DEMO']]) {
    prologue.title = title
    expect((await setup(catalogue).ask())!.games[5]).toMatchObject({ title, kind })
  }
})

test('a game of which GOG knows no more than the year has that alone', async () => {
  const answer = saved('catalogue')
  const dates = { '1988.01.01': '1988', '1988.01.02': '1988-01-02', '1988.11.01': '1988-11-01', '2021.10.01': '2021-10-01' }
  for (const [releaseDate, day] of Object.entries(dates)) {
    Object.assign(answer.products[0], { releaseDate })
    expect(checked(gog, (await setup(answer).ask())!.games)[0]!.releaseDate).toBe(day)
  }
})

test('what nobody can know yet is left out', async () => {
  const { games: [, heroes, witcher] } = (await setup(saved('catalogue')).ask())!
  expect(witcher!.title).toBe('The Witcher 4')
  expect([witcher!.releaseDate, witcher!.listing]).toEqual([undefined, { url: 'https://www.gog.com/en/game/the_witcher_4' }])
  expect([heroes!.releaseDate, heroes!.listing!.addedAt]).toEqual(['1999-06-01', undefined])
})

test('a shelf asks for games and packs, at the prices of the country, and for none that is for adults', async () => {
  const { ask, questions } = setup(saved('catalogue'))
  await ask({ page: 3 })
  expect(questions()).toEqual([
    { productType: 'in:game,pack', excludeTags: 'in:nsfw', limit: '36', countryCode: 'JP', currencyCode: 'JPY', locale: 'en-US', order: 'desc:trending', page: '3' },
  ])
})

test.for([
  [{ sort: 'POPULAR' }, { order: 'desc:trending' }],
  [{ sort: 'TOP_SELLERS' }, { order: 'desc:bestselling' }],
  [{ sort: 'NEW' }, { order: 'desc:bestselling', releaseStatuses: 'in:new-arrival', releaseDate: 'between:2026,2027' }],
  [{ sort: 'TOP_RATED' }, { order: 'desc:bestselling' }],
  [{ price: 'ON_SALE' }, { order: 'desc:trending', discounted: 'eq:true' }],
  [{ system: 'WINDOWS' }, { order: 'desc:trending', systems: 'in:windows' }],
  [{ system: 'MACOS' }, { order: 'desc:trending', systems: 'in:osx' }],
  [{ system: 'LINUX', genre: 'rpg', sort: 'NEW', price: 'ON_SALE' }, {
    order: 'desc:bestselling', systems: 'in:linux', genres: 'in:rpg', discounted: 'eq:true', releaseStatuses: 'in:new-arrival', releaseDate: 'between:2026,2027',
  }],
] satisfies [Partial<GamePageQuestion>, Record<string, string>][])('the shelf %j asks for %j', async ([question, expected]) => {
  const { ask, questions } = setup(saved('catalogue'))
  await ask(question)
  expect(questions()).toEqual([
    { productType: 'in:game,pack', excludeTags: 'in:nsfw', limit: '36', countryCode: 'JP', currencyCode: 'JPY', locale: 'en-US', page: '1', ...expected },
  ])
})

test('a question GOG has no way to answer is not asked', async () => {
  const { ask, asked } = setup(saved('catalogue'))
  for (const question of [{ system: 'ANDROID' }, { system: 'WEB' }, { system: 'WEB', price: 'FREE' }] as const) {
    expect(await ask(question)).toBeNull()
  }
  expect(asked).toEqual([])
})

test('there is more as long as there are pages', async () => {
  const { ask } = setup({ ...saved('catalogue'), pages: 3 })
  expect(await Promise.all([1, 2, 3, 4].map(async page => (await ask({ page }))!.hasMore))).toEqual([true, true, false, false])
})

test('a search looks at titles alone, and the filters of a shelf change nothing', async () => {
  const { ask, questions } = setup(saved('catalogue'))
  const { games } = (await ask({ search: 'heroes 3', sort: 'NEW', price: 'FREE', system: 'ANDROID', genre: 'rpg', page: 1 }))!
  expect(games.map(({ title }) => title)).toEqual(['Heroes of Might and Magic\u00ae 3: Complete'])
  expect(questions()).toEqual([{
    productType: 'in:game,pack', limit: '36', countryCode: 'JP', currencyCode: 'JPY', locale: 'en-US', page: '1',
    query: 'like:heroes 3', order: 'desc:score', scoring: 'tiered',
  }])
})

test.for([
  // With these signs as words of their own GOG finds none of them, though it sells all.
  ["Baldur's Gate - Enhanced Edition", "Baldur's Gate Enhanced Edition"],
  ['Sam & Max', 'Sam Max'],
  ['Hellfire + Diablo', 'Hellfire Diablo'],
  ['Kingdom Come: Deliverance \u2013 OST', 'Kingdom Come: Deliverance OST'],
  // The title says `Beyond Good & Evil`.
  ['beyond good and evil', 'beyond good evil'],
  ['Of Orcs AND Men', 'Of Orcs Men'],
  ['\u9ece\u660e\u4e3a\u6b4c - Melody before the Dawn', 'Melody before the Dawn'],
  // Signs, accents and other letters inside a word do no harm.
  ['Legacy of Kain\u2122 Soul Reaver 1&2 Remastered', 'Legacy of Kain\u2122 Soul Reaver 1&2 Remastered'],
  ['\u0394V: Rings of Saturn', '\u0394V: Rings of Saturn'],
  ['\u00c9lan S.T.A.L.K.E.R. Andy 1942', '\u00c9lan S.T.A.L.K.E.R. Andy 1942'],
  ['  witcher  3 ', 'witcher 3'],
  ['Sam&Max', 'Sam Max'],
  ['Heretic+Hexen', 'Heretic Hexen'],
  ['NieR:Automata', 'NieR Automata'],
  ['Master of Orion 1+2', 'Master of Orion 1+2'],
  ['one two three four five six seven eight nine ten eleven twelve thirteen', 'one two three four five six seven eight nine ten eleven twelve'],
] as const)('a search for %j asks GOG for %j', async ([search, words]) => {
  const { ask, questions } = setup(saved('catalogue'))
  await ask({ search })
  expect(questions().map(({ query }) => query)).toEqual([`like:${words}`])
})

test('a search that GOG cannot read finds nothing there, where it would name any game', async () => {
  const { ask, asked } = setup({ ...saved('catalogue'), pages: 4 })
  for (const search of ['\u9ece\u660e\u4e3a\u6b4c', '\u0412\u0435\u0434\u044c\u043c\u0430\u043a', '\ud83d\udc1f', '&', '   ']) {
    expect(await ask({ search })).toEqual({ games: [], hasMore: false })
  }
  expect(asked).toEqual([])
})

test('of what GOG names for a search the titles with all of its words count, and for a slip in typing the first few', async () => {
  const [, entry] = saved('catalogue').products
  const found = async (search: string, page: number, titles: string[]) => {
    const { games, hasMore } = (await setup({ ...saved('catalogue'), products: titles.map((title, index) => ({ ...entry, id: String(index + 1), title })) }).ask({ search, page }))!
    return { titles: games.map(({ title }) => title), hasMore }
  }
  const witchers = ['The Witcher 3: Wild Hunt', 'Thronebreaker: The Witcher Tales']
  expect(await found('the witch', 1, [...witchers, 'The Watchmaker'])).toEqual({ titles: witchers, hasMore: false })
  expect(await found('the witch', 1, witchers)).toEqual({ titles: witchers, hasMore: true })
  expect(await found('hunt witcher iii', 1, [...witchers, 'The Watchmaker'])).toEqual({ titles: witchers.slice(0, 1), hasMore: false })
  const others = ['Cyberpunk 2077', 'Cyber Hook', 'Two', 'Three', 'Four', 'Five', 'Six']
  expect(await found('cybrpunk', 1, others)).toEqual({ titles: others.slice(0, 6), hasMore: false })
  expect(await found('cybrpunk', 2, others)).toEqual({ titles: [], hasMore: false })
})

test('top rated are games that many rated high', async () => {
  const [, entry] = saved('catalogue').products
  const rated = [[50, 499], [50, 500], [45, 9_000], [46, 9_000]].map(([reviewsRating, reviewsCount], index) => ({ ...entry, id: String(index + 1), title: `${reviewsRating} by ${reviewsCount}`, reviewsRating, reviewsCount }))
  const { games, hasMore } = (await setup({ ...saved('catalogue'), products: [...rated, saved('catalogue').products[2]] }).ask({ sort: 'TOP_RATED' }))!
  expect(games.map(({ title }) => title)).toEqual(['50 by 500', '46 by 9000'])
  expect(hasMore).toBe(true)
})

test('games that GOG names because none fits the words are no result', async () => {
  const similar = saved('search-no-match')
  expect(similar.products).toHaveLength(2)
  expect(await setup({ ...similar, pages: 9 }).ask({ search: 'baba is you' })).toEqual({ games: [], hasMore: false })
})

test('the free shelf has every free game once, the best known first and without demos', async () => {
  const [, , , , , prologue, demo] = saved('catalogue').products
  // 97 games and 3 demos a page on two pages, and 5 games on a third. The higher the number, the better known.
  const free = (number: number) => ({ ...prologue, id: String(number), title: `Free game ${number}`, reviewsCount: number })
  const pages = [
    [...Array.from({ length: 97 }, (_, index) => free(1000 + index)), { ...demo, reviewsCount: 9_999 }, prologue, demo],
    [...Array.from({ length: 97 }, (_, index) => free(2000 + index)), prologue, demo, demo],
    Array.from({ length: 5 }, (_, index) => free(index)),
  ]
  const { ask, questions } = setup(({ searchParams }) =>
    ({ pages: 3, searchAlgo: 'default', products: pages[Number(searchParams.get('page')) - 1] }))

  const first = (await ask({ price: 'FREE', sort: 'NEW', genre: 'rpg', system: 'LINUX' }))!
  expect(first.hasMore).toBe(true)
  expect(first.games.map(({ title }) => title)).toEqual(Array.from({ length: 36 }, (_, index) => `Free game ${2096 - index}`))
  expect(questions()).toEqual(['1', '2', '3'].map(page => ({
    productType: 'in:game,pack', limit: '100', countryCode: 'JP', currencyCode: 'JPY', locale: 'en-US', page,
    price: 'between:0,0', excludeTags: 'in:demo,nsfw', order: 'desc:bestselling',
    releaseStatuses: 'in:new-arrival', releaseDate: 'between:2026,2027', genres: 'in:rpg', systems: 'in:linux',
  })))

  const all = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(async page => (await ask({ price: 'FREE', page }))!))
  expect(all.map(({ games }) => games.length)).toEqual([36, 36, 36, 36, 36, 19, 0])
  expect(all.map(({ hasMore }) => hasMore)).toEqual([true, true, true, true, true, false, false])
  const titles = all.flatMap(({ games }) => games.map(({ title }) => title))
  expect(new Set(titles).size).toBe(199)
  expect(titles.at(-1)).toBe('Free game 0')
})

test('every genre of Pipe is one of GOG, by the same word', () => {
  const known: string[] = saved('genres')
  expect(GENRES.map(({ id }) => id).filter(id => !known.includes(id))).toEqual([])
})

test.for([
  'as GOG lists them', 'the other way round',
])('a country is asked for in its own currency, else in the first that is not the dollar, %s', async order => {
  vi.resetModules()
  const { gog } = await import('../../../src/sources/gog/index.ts')
  const listed = Object.entries(saved('currencies') as Record<string, string[]>)
    .map(([country, currencies]) => [country, order === 'as GOG lists them' ? currencies : currencies.toReversed()] as const)
  const found = await Promise.all(listed.map(async ([country, currencies]) => {
    const prices = currencies.map(code => ({ currency: { code }, basePrice: `1499 ${code}`, finalPrice: `1499 ${code}` }))
    const { context, asked } = fakeContext({ [PRICES]: { _embedded: { prices } }, [CATALOGUE]: saved('catalogue') }, country)
    await gog.gamePage!({ page: 1 }, context)
    expect(asked[0]!.href).toBe(`https://api.gog.com/products/1453375253/prices?countryCode=${country}`)
    expect(asked[1]!.searchParams.get('countryCode')).toBe(country)
    return [country, asked[1]!.searchParams.get('currencyCode')]
  }))
  expect(Object.fromEntries(found)).toEqual({
    AE: 'AED', AU: 'AUD', BR: 'BRL', CA: 'CAD', CH: 'CHF', CN: 'CNY', CZ: 'CZK', DE: 'EUR', DK: 'DKK', GB: 'GBP', ID: 'IDR', IL: 'ILS',
    JP: 'JPY', KR: 'KRW', MX: 'MXN', NO: 'NOK', NZ: 'NZD', PL: 'PLN', RU: 'RUB', SA: 'SAR', SE: 'SEK', SG: 'SGD', TH: 'THB', TR: 'TRY',
    UA: 'UAH', ZA: 'ZAR',
    HU: 'HUF', KZ: 'KZT', RO: 'RON', BG: 'EUR', EE: 'EUR', HR: 'EUR', IS: 'EUR', LT: 'EUR', RS: 'EUR',
    AR: 'USD', BA: 'USD', BO: 'USD', CL: 'USD', CO: 'USD', EG: 'USD', GE: 'USD', HK: 'USD', IN: 'USD', KW: 'USD', MY: 'USD', PE: 'USD',
    PH: 'USD', QA: 'USD', TW: 'USD', UY: 'USD', VN: 'USD',
  })
})

test('a country is asked for its currency once, but again when that failed, and one GOG does not know is taken for the US', async () => {
  vi.resetModules()
  const { gog } = await import('../../../src/sources/gog/index.ts')
  const answers: Answers = { [PRICES]: 503, [CATALOGUE]: saved('catalogue') }
  const japan = fakeContext(answers)
  const currencies = ({ asked }: typeof japan) => asked.filter(({ pathname }) => pathname.endsWith('/prices')).length
  await expect(gog.gamePage!({ page: 1 }, japan.context)).rejects.toThrow('api.gog.com answered 503')
  answers[PRICES] = saved('prices-stardew-valley-jp')
  for (const page of [1, 2, 3]) await gog.gamePage!({ page }, japan.context)
  expect(currencies(japan)).toBe(2)

  const nowhere = fakeContext({ ...answers, [PRICES]: 400 }, 'AX')
  for (const page of [1, 2]) await gog.gamePage!({ page }, nowhere.context)
  expect(currencies(nowhere)).toBe(1)
  // Asked for that country itself, the catalogue has only what is not out yet.
  const { countryCode, currencyCode } = Object.fromEntries(nowhere.asked.at(-1)!.searchParams)
  expect([countryCode, currencyCode]).toEqual(['US', 'USD'])
})

test('a shelf that GOG does not answer fails with its host and status', async () => {
  await expect(setup(500).ask()).rejects.toThrow(/^catalog\.gog\.com answered 500$/)
})

test('words that GOG refuses find nothing, and a list that it refuses is a failure', async () => {
  expect(await setup(400).ask({ search: 'half-life 2 demo' })).toEqual({ games: [], hasMore: false })
  await expect(setup(400).ask()).rejects.toThrow(/^catalog\.gog\.com answered 400$/)
})
