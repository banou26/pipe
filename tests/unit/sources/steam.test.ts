import type { GamePageQuestion } from '../../../src/sources/types.ts'

import { expect, onTestFinished, test, vi } from 'vite-plus/test'

import { GENRES } from '../../../src/sources/genres.ts'
import { steam } from '../../../src/sources/steam/index.ts'
import { checked, spoiled, taken, told } from './context.ts'
import { CARD, entry, ITEMS, JAPAN, LIST, listOf, questionOf, REFUSED, refusing, rowsOf, saved, SEARCH, setup, STOPS, TAGS } from './steam-context.ts'

const PICTURES = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps'

const listed = async (question: Partial<GamePageQuestion>, answer: object = saved('list')) => {
  const { context, questionsAt } = setup({ [LIST]: answer })
  const page = await steam.gamePage!({ page: 1, ...question }, context)
  return { ...page!, question: questionsAt(LIST)[0] }
}

test('a game of a list comes with all that its entry tells', async () => {
  const { games } = await listed({})
  expect(games.map(({ title }) => title)).toEqual(['Slay the Spire 2', 'Counter-Strike 2', 'Dead by Daylight'])
  expect(checked(steam, games)[0]).toEqual({
    uri: 'steam:2868840',
    ids: ['steam:2868840'],
    title: 'Slay the Spire 2',
    kind: 'GAME',
    stage: 'EARLY',
    developers: ['Mega Crit'],
    publishers: ['Mega Crit'],
    releaseDate: '2026-03-05',
    summary: 'What the game is about.',
    covers: [
      {
        url: `${PICTURES}/2868840/4bf4dad2c9c82b1989eee4a664ca7ce7bf3cc4a7/library_600x900_2x.jpg?t=1797608977`,
        width: 600,
        height: 900,
        preview: `${PICTURES}/2868840/4bf4dad2c9c82b1989eee4a664ca7ce7bf3cc4a7/library_600x900.jpg?t=1797608977`,
      },
      {
        url: `${PICTURES}/2868840/6a19172e7bc3045dd4625018ca82dce8a18ed0ab/capsule_616x353_2x.jpg?t=1797608977`,
        width: 1232,
        height: 706,
        preview: `${PICTURES}/2868840/6a19172e7bc3045dd4625018ca82dce8a18ed0ab/capsule_616x353.jpg?t=1797608977`,
      },
    ],
    systems: ['WINDOWS', 'MACOS', 'LINUX'],
    genres: ['Card game', 'Strategy'],
    // The four of its twenty that the saved table names.
    tags: ['Card Game', 'Strategy', 'Indie', 'Singleplayer'],
    listing: {
      url: 'https://store.steampowered.com/app/2868840',
      addedAt: '2026-03-05',
      price: { amount: 2240, fullAmount: 2800, currency: 'JPY', saleEnds: '2027-01-04' },
      rating: { score: 66, count: 220172 },
      launcher: 'steam://run/2868840',
    },
  })
})

test('whatever one field of an entry turns into, the list and the rest of the game stay', async () => {
  /** What is read out of each part. */
  const costs: Record<string, string[]> = {
    type: ['launcher'],
    tagids: ['genres', 'tags'],
    reviews: ['rating'],
    basic_info: ['developers', 'publishers', 'summary'],
    assets: ['covers'],
    release: ['stage', 'releaseDate', 'addedAt', 'launcher'],
    platforms: ['systems'],
    best_purchase_option: ['price'],
    purchase_options: ['price'],
  }
  const answer = saved('list')
  const whole = taken(steam, (await listed({}, answer)).games).rows
  for (const { field, copy, change } of spoiled(answer, ({ response }) => response.store_items[0])) {
    const { rows } = taken(steam, (await listed({}, copy)).games)
    expect(rows.slice(-2), change).toEqual(whole.slice(1))
    // One hides the entry, one is its number and one its name.
    if (['success', 'appid', 'name'].includes(field)) continue
    expect(rows[0], change).toMatchObject({ uri: 'steam:2868840', title: 'Slay the Spire 2', listing: { url: whole[0]!.listing!.url } })
    expect(JSON.stringify(rows[0]), change).not.toContain('undefined')
    const lost = told(whole[0]!).filter(name => !told(rows[0]!).includes(name))
    expect(lost.filter(name => !costs[field]?.includes(name)), change).toEqual([])
  }
  answer.response.store_items.push(null)
  expect((await listed({}, answer)).games).toHaveLength(3)
})

test.for([
  [{}, { sort: 30 }, {}],
  [{ sort: 'POPULAR' }, { sort: 30 }, {}],
  [{ sort: 'TOP_SELLERS' }, { sort: 10 }, {}],
  // The first second of 1 January 2027 in UTC, less 60 days.
  [{ sort: 'NEW' }, { sort: 10 }, { release_date_filter: { release_date_type: 1, start_date: 1793577600 }, review_score_filter: { min_score: 6 } }],
  [{ sort: 'TOP_RATED' }, { sort: 30 }, { review_score_filter: { min_score: 9 } }],
  [{ page: 3 }, { sort: 30, start: 72 }, {}],
  [{ price: 'FREE' }, { sort: 30 }, { price_filters: { only_free_items: true } }],
  [{ price: 'ON_SALE' }, { sort: 30 }, { price_filters: { min_discount_percent: 1 } }],
  [{ system: 'WINDOWS' }, { sort: 30 }, { platform_filter: { include_windows: true } }],
  [{ system: 'MACOS' }, { sort: 30 }, { platform_filter: { include_mac: true } }],
  [{ genre: 'rpg', system: 'LINUX', sort: 'TOP_SELLERS', price: 'ON_SALE' }, { sort: 10 }, {
    tagids_must_match: [{ tagids: ['122'] }], platform_filter: { include_linux: true }, price_filters: { min_discount_percent: 1 },
  }],
] satisfies [Partial<GamePageQuestion>, object, object][])('the list %j asks for %j within %j', async ([question, order, within]) => {
  vi.useFakeTimers({ now: new Date('2027-01-01T16:20:00Z') })
  onTestFinished(() => { vi.useRealTimers() })
  expect((await listed(question)).question).toEqual({
    query_name: 'q',
    query: {
      start: 0,
      count: 36,
      ...order,
      filters: { type_filters: { include_games: true }, content_descriptors_excluded: [3, 4], released_only: true, ...within },
    },
    context: JAPAN,
    data_request: CARD,
  })
})

test('every genre of Pipe is a tag of Steam, and a game has its genres by weight', async () => {
  const names = new Map<number, string>(saved('tags').response.tags.map(({ tagid, name }: { tagid: number, name: string }) => [tagid, name]))
  const tags = await Promise.all(GENRES.map(async ({ id }) => {
    const { filters } = (await listed({ genre: id })).question.query
    return Number(filters.tagids_must_match[0].tagids[0])
  }))
  expect(Object.fromEntries(GENRES.map(({ name }, index) => [name, names.get(tags[index]!)]))).toEqual({
    Action: 'Action',
    Adventure: 'Adventure',
    'Card game': 'Card Game',
    Educational: 'Education',
    Fighting: 'Fighting',
    Horror: 'Horror',
    Platformer: 'Platformer',
    Puzzle: 'Puzzle',
    Racing: 'Racing',
    'Role-playing': 'RPG',
    Shooter: 'Shooter',
    Simulation: 'Simulation',
    Sports: 'Sports',
    Strategy: 'Strategy',
    Survival: 'Survival',
    'Visual novel': 'Visual Novel',
  })
  const [row] = await rowsOf([{ ...entry(730), tagids: [492, ...tags.toReversed(), 1] }])
  expect(row!.genres).toEqual(GENRES.map(({ name }) => name).toReversed())
  const [untagged] = checked(steam, await rowsOf([{ ...entry(730), tagids: undefined }]))
  expect([untagged!.genres, untagged!.tags]).toEqual([[], []])
})

test('a system that Steam has no games for is not asked about', async () => {
  const { context, asked } = setup({ [LIST]: saved('list') })
  for (const system of ['ANDROID', 'WEB'] as const) expect(await steam.gamePage!({ system, price: 'FREE', page: 1 }, context)).toBeNull()
  expect(asked).toEqual([])
})

test('there is more until the last game, and nothing behind it', async () => {
  const more = (page: number, total: number) => listed({ page }, listOf([entry(730)], total)).then(({ hasMore }) => hasMore)
  expect(await Promise.all([more(1, 37), more(2, 73), more(1, 36), more(2, 72)])).toEqual([true, true, false, false])
  const behind = await listed({ page: 9 }, { response: { metadata: { total_matching_records: 40, start: 288, count: 0 } } })
  expect(behind).toMatchObject({ games: [], hasMore: false })
  const uncounted = await listed({}, { response: { store_items: [entry(730)] } })
  expect(uncounted).toMatchObject({ games: [{ title: 'Counter-Strike 2' }], hasMore: false })
})

test('what costs nothing are games alone, and only those without a price', async () => {
  // Steam names a few that cost something among its free ones.
  const entries = [entry(730), entry(2868840), entry(1201280), entry(601360), entry(3841850)]
  const { games, hasMore } = await listed({ price: 'FREE' }, listOf(entries, 50))
  expect(games.map(({ title }) => title)).toEqual(['Counter-Strike 2', 'Portal: Revolution'])
  expect(hasMore).toBe(true)
  // One that is given away for some days does cost something.
  const offer = { packageid: 71374, final_price_in_cents: '0', original_price_in_cents: '249900' }
  const given = { ...entry(381210), best_purchase_option: offer, purchase_options: [offer] }
  expect((await listed({ price: 'FREE' }, listOf([given]))).games).toEqual([])
  expect((await listed({}, listOf([given]))).games[0]!.listing!.price).toEqual({ amount: 0, fullAmount: 2499, currency: 'JPY' })
})

test('a search looks at titles alone, and the filters of a list change nothing', async () => {
  const { context, questionsAt } = setup({ [SEARCH]: saved('list') })
  // Signs that mean something else in an address.
  const search = 'sam & max #1 + 50%'
  const answer = await steam.gamePage!({ search, sort: 'NEW', price: 'FREE', system: 'WEB', genre: 'rpg', page: 1 }, context)
  expect(answer!.games.map(({ title }) => title)).toEqual(['Slay the Spire 2', 'Counter-Strike 2', 'Dead by Daylight'])
  expect(questionsAt(SEARCH)).toEqual([{
    query_name: 'q',
    search_term: search,
    max_results: 36,
    filters: { type_filters: { include_games: true }, content_descriptors_excluded: [3, 4] },
    context: JAPAN,
    data_request: CARD,
  }])
})

test('each page of a search is the end of a longer list', async () => {
  const all = Array.from({ length: 80 }, (_, index) => ({ ...entry(730), appid: index + 1 }))
  const { context, questionsAt } = setup({ [SEARCH]: url => listOf(all.slice(0, questionOf(url).max_results), all.length) })
  const pages = await Promise.all([1, 2, 3, 4].map(page => steam.gamePage!({ search: 'game', page }, context)))
  expect(pages.map(page => [page!.games[0]?.uri, page!.games.length, page!.hasMore])).toEqual([
    ['steam:1', 36, true], ['steam:37', 36, true], ['steam:73', 8, false], [undefined, 0, false],
  ])
  expect(questionsAt(SEARCH).map(({ max_results }) => max_results)).toEqual([36, 72, 108, 144])
})

test('a game that is not shown moves no other to another page of a search', async () => {
  const all = Array.from({ length: 40 }, (_, index) => ({ ...entry(730), appid: index + 1, success: index === 4 ? 15 : 1 }))
  const { context } = setup({ [SEARCH]: url => listOf(all.slice(0, questionOf(url).max_results), all.length) })
  const pages = await Promise.all([1, 2].map(page => steam.gamePage!({ search: 'game', page }, context)))
  expect(pages.map(page => [page!.games.length, page!.games[0]!.uri, page!.hasMore])).toEqual([[35, 'steam:1', true], [4, 'steam:37', false]])
})

test('of a long text a search asks for the hundred letters that Steam takes', async () => {
  const { context, questionsAt } = setup({ [SEARCH]: saved('list') })
  const search = 'BRAZILIAN DRUG DEALER 3: I OPENED A PORTAL TO HELL IN THE FAVELA TRYING TO REVIVE MIT AIA I NEED TO CLOSE IT'
  await steam.gamePage!({ search, page: 1 }, context)
  expect(questionsAt(SEARCH).map(({ search_term }) => search_term)).toEqual([
    'BRAZILIAN DRUG DEALER 3: I OPENED A PORTAL TO HELL IN THE FAVELA TRYING TO REVIVE MIT AIA I NEED TO ',
  ])
})

test('a search is over with its last game, whatever Steam counts', async () => {
  const some = (length: number, total: number) => setup({ [SEARCH]: listOf(Array.from({ length }, () => entry(730)), total) }).context
  expect((await steam.gamePage!({ search: 'civilization iii', page: 1 }, some(20, 40)))!.hasMore).toBe(false)
  expect((await steam.gamePage!({ search: 'civilization iii', page: 1 }, some(36, 36)))!.hasMore).toBe(false)
  expect((await steam.gamePage!({ search: 'civilization iii', page: 1 }, some(36, 37)))!.hasMore).toBe(true)
})

test('words that no title has are looked for again with other spellings', async () => {
  const nothing = { response: { metadata: { total_matching_records: 0, start: 0, count: 0 } } }
  const { context, questionsAt } = setup({ [SEARCH]: url => url.search.includes('use_spellcheck') ? saved('list') : nothing })
  expect((await steam.gamePage!({ search: 'slay the spyre', page: 1 }, context))!.games).toHaveLength(3)
  const [first, second, ...more] = questionsAt(SEARCH)
  expect(second).toEqual({ ...first, use_spellcheck: true })
  expect(more).toEqual([])
  expect(await steam.gamePage!({ search: 'qqqq', page: 1 }, setup({ [SEARCH]: nothing }).context)).toEqual({ games: [], hasMore: false })
})

test('entries that Steam does not show are left out', async () => {
  const rows = await rowsOf([entry(999999999), entry(288570), { ...entry(730), name: '' }, entry(1296360)])
  expect(rows.map(({ title }) => title)).toEqual(['Archvale'])
})

test('cards say what two hundred games at a time are now, in the money of the country', async () => {
  const uris = [1599600, 288570, 1296360, ...Array.from({ length: 199 }, (_, index) => 3_000_000 + index)].map(number => `steam:${number}`)
  const answer = (url: URL) => ({ response: { store_items: questionOf(url).ids.map(({ appid }: { appid: number }) => entry(appid) ?? { ...entry(730), appid }) } })
  const { context, questionsAt } = setup({ [ITEMS]: answer })
  const pages = await Array.fromAsync(steam.cards!(uris, context))
  // The second is not offered here.
  expect(checked(steam, pages[0]!).slice(0, 2)).toMatchObject([
    { uri: 'steam:1599600', stage: 'RELEASED', listing: { price: { amount: 575, currency: 'JPY' } } },
    { uri: 'steam:1296360', listing: { price: { amount: 608 } } },
  ])
  expect(pages.map(({ length }) => length)).toEqual([199, 2])
  expect(questionsAt(ITEMS).map(({ ids, data_request, context }) => [ids.length, data_request, context])).toEqual([[200, CARD, JAPAN], [2, CARD, JAPAN]])
  expect(questionsAt(STOPS)).toHaveLength(1)
  // Where Steam knows no such country, those of the United States.
  const elsewhere = setup({ [ITEMS]: answer, [STOPS]: REFUSED }, 'CW')
  expect((await Array.fromAsync(steam.cards!(['steam:1296360'], elsewhere.context)))[0]).toMatchObject([{ listing: { price: { currency: 'USD' } } }])
})

test('a price is that of the game itself, not of a bundle it is cheaper in', async () => {
  const plateUp = entry(1599600)
  expect(plateUp.best_purchase_option.purchase_option_name).toBe('KayaUp!')
  // Its sale may end sooner.
  plateUp.best_purchase_option.active_discounts[0].discount_end_date -= 24 * 60 * 60
  const priceOf = async (item: object) => checked(steam, await rowsOf([item]))[0]!.listing!.price
  expect(await priceOf(plateUp)).toEqual({ amount: 575, fullAmount: 2300, currency: 'JPY', saleEnds: '2027-01-04' })
  // Had in bundles alone, it has the price of the best one.
  expect(await priceOf({ ...plateUp, purchase_options: plateUp.purchase_options.slice(0, 1) })).toMatchObject({ amount: 532, fullAmount: 1850 })
  // A subscription that holds it costs nothing here, and names no price before a sale. Larger editions come behind the game.
  const byTheMonth = { packageid: 540237, purchase_option_name: 'EA Play', final_price_in_cents: '0' }
  const deluxe = { packageid: 566473, purchase_option_name: 'PlateUp! Deluxe', final_price_in_cents: '400000' }
  expect(await priceOf({ ...plateUp, purchase_options: [byTheMonth, ...plateUp.purchase_options, deluxe] })).toMatchObject({ amount: 575 })
  // Outside of a sale.
  const [own] = entry(2868840).purchase_options
  const plain = { packageid: own.packageid, final_price_in_cents: '280000' }
  const before = { ...entry(2868840), best_purchase_option: plain, purchase_options: [plain] }
  expect(await priceOf(before)).toEqual({ amount: 2800, fullAmount: 2800, currency: 'JPY' })
})

test('a game that nobody can buy has no price, and says so of one it had', async () => {
  // Taken out of the store, had only as one of its editions, to come, and to come for nothing.
  const free = { ...entry(5660540), is_free: true }
  const rows = checked(steam, await rowsOf([entry(1293830), entry(1938090), entry(5604610), free]))
  expect(rows.map(({ listing }) => listing!.price)).toEqual([null, null, null, null])
  const [counterStrike] = await rowsOf([entry(730)])
  expect(counterStrike!.listing!.price).toEqual({ amount: 0, fullAmount: 0, currency: 'JPY' })
})

test('without the currency or the names of the tags a list lacks only those', async () => {
  const [whole, free] = await rowsOf([entry(2868840), entry(730)])
  const { tags: _tags, listing, ...rest } = whole!
  const { price: _price, ...sold } = listing!
  // 16 is for an answer that took too long: it does not make the country one that Steam does not know.
  for (const failure of [500, refusing(16), 'not now']) {
    const rows = checked(steam, await rowsOf([entry(2868840), entry(730)], { [STOPS]: failure, [TAGS]: failure }))
    expect(rows[0]).toEqual({ ...rest, tags: undefined, listing: { ...sold, price: undefined } })
    expect(rows[1]!.listing!.price).toEqual({ ...free!.listing!.price, currency: 'USD' })
  }
})

test('a country that Steam does not know sees what the United States do', async () => {
  // Asked for Curaçao itself, Steam names no price at all.
  const { best_purchase_option: _best, purchase_options: _options, ...priceless } = entry(2868840)
  const { context, asked, questionsAt } = setup({
    [STOPS]: REFUSED,
    [LIST]: url => listOf([url.search.includes('CW') ? priceless : entry(2868840)]),
  }, 'CW')
  const { games } = (await steam.gamePage!({ page: 1 }, context))!
  expect(games[0]!.listing!.price).toMatchObject({ amount: 2240, currency: 'USD' })
  expect(questionsAt(STOPS)).toEqual([{ country_code: 'CW' }])
  expect(questionsAt(TAGS)).toEqual([{ language: 'english' }])
  expect(questionsAt(LIST).map(({ context }) => context.country_code)).toEqual(['CW', 'US'])
  expect(asked).toHaveLength(4)
})

test('a refusal that may pass is told from an answer and from a question that makes no sense', () => {
  const isBusy = (reason?: string) => steam.isBusy!(new Response('', { headers: reason ? { 'x-eresult': reason } : {} }))
  expect(['1', '8', undefined, '16', '2', '84'].map(isBusy)).toEqual([false, false, false, true, true, true])
})

test('a list that Steam refuses or does not answer fails, and is not taken for an empty one', async () => {
  await expect(listed({}, REFUSED)).rejects.toThrow(/^api\.steampowered\.com refused a question with 8$/)
  await expect(listed({}, refusing(11, { metadata: {} }))).rejects.toThrow(/^api\.steampowered\.com refused a question with 11$/)
  await expect(steam.gamePage!({ page: 1 }, setup({ [LIST]: 503 }).context)).rejects.toThrow(/^api\.steampowered\.com answered 503$/)
})

test('games, demos, add-ons and all else are told apart', async () => {
  const kinds = async (items: readonly object[]) => checked(steam, await rowsOf(items)).map(({ title, kind }) => [title, kind])
  expect(await kinds([1599600, 601360, 3841850, 1201280, 378648, 440820, 1289670, 266410].map(entry))).toEqual([
    ['PlateUp!', 'GAME'],
    ['Portal: Revolution', 'GAME'],
    ['Loopstructor 2: Skyspine Demo', 'DEMO'],
    // Steam has it as a game, but its name and price say it.
    ['A Space For The Unbound - Prologue', 'DEMO'],
    ['The Witcher 3: Wild Hunt - Blood and Wine', 'ADDON'],
    ['Stardew Valley Soundtrack', 'OTHER'],
    // A subscription to games is none, but a game may be had by the month.
    ['EA Play', 'OTHER'],
    ['iRacing', 'GAME'],
  ])
  const named = (name: string, is_free: boolean) => ({ ...entry(730), name, is_free })
  const names = [named('Demolition Inc', true), named('Outcast 2 DEMO', true), named('Prologue: Go Wayback!', true), named('Our Prologue', false)]
  expect(await kinds(names)).toEqual([
    ['Demolition Inc', 'GAME'], ['Outcast 2 DEMO', 'DEMO'], ['Prologue: Go Wayback!', 'DEMO'], ['Our Prologue', 'GAME'],
  ])
  // A demo such as Portal: First Slice, a playtest, and an old game such as Rayman 2, which Steam calls advertising.
  const rows = await rowsOf([1, 12, 14].map(type => ({ ...entry(730), type })))
  expect(rows.map(({ kind }) => kind)).toEqual(['DEMO', 'DEMO', 'GAME'])
})

test('a game runs on the systems that Steam names', async () => {
  const others = [{ mac: true, vr_support: {} }, { windows: false }].map(platforms => ({ ...entry(730), platforms }))
  const rows = checked(steam, await rowsOf([entry(730), ...others]))
  expect(rows.map(({ systems }) => systems)).toEqual([['WINDOWS', 'LINUX'], ['MACOS'], []])
})

test('of a game to come the day is told as closely as Steam tells it', async () => {
  const rows = checked(steam, await rowsOf([5604610, 3902160, 4197390, 2471330, 5660540].map(entry)))
  expect(rows.map(({ title, stage, releaseDate, listing }) => [title, stage, releaseDate, listing!.addedAt, listing!.launcher])).toEqual([
    ['ALL PASSENGERS BUCKLE UP', 'UPCOMING', '2027-01-12', null, undefined],
    ['A Game About Breaking A Cube', 'UPCOMING', '2027-02', null, undefined],
    // A quarter, and a year.
    ['FENDERSHOT', 'UPCOMING', '2027', null, undefined],
    ["Cathedral: Crow's Curse", 'UPCOMING', '2027', null, undefined],
    ['The Witcher 4', 'UPCOMING', null, null, undefined],
  ])
  // Steam may keep a day to itself.
  const [secret] = await rowsOf([{ ...entry(5604610), release: { ...entry(5604610).release, coming_soon_display: 'text_comingsoon' } }])
  expect(secret!.releaseDate).toBeNull()
})

test('a game came out when it first did anywhere, and came to Steam on its own day', async () => {
  const daysOf = async (number: number, release: object = {}) => {
    const [row] = checked(steam, await rowsOf([{ ...entry(number), release: { ...entry(number).release, ...release } }]))
    return [row!.releaseDate, row!.listing!.addedAt]
  }
  expect(await daysOf(254800)).toEqual(['2007-11-06', '2026-05-26'])
  // 0 is a day that Steam does not know.
  expect(await daysOf(1293830)).toEqual(['2021-03-09', '2021-03-09'])
  // It was in the store before it was finished.
  expect(await daysOf(1293830, { original_steam_release_date: 1514764800 })).toEqual(['2021-03-09', '2018-01-01'])
  // Of old games often no more is known than the year.
  expect(await daysOf(254800, { original_release_date: 915177600 })).toEqual(['1999', '2026-05-26'])
  expect(await daysOf(1293830, { steam_release_date: 0 })).toEqual([null, null])
})

test('a cover is the best picture there is, and never a stand-in', async () => {
  const coversOf = async (number: number) => checked(steam, await rowsOf([entry(number)]))[0]!.covers
  expect(await coversOf(1296360)).toEqual([
    {
      url: `${PICTURES}/1296360/library_600x900_2x.jpg?t=1773690523`,
      width: 600,
      height: 900,
      preview: `${PICTURES}/1296360/library_600x900.jpg?t=1773690523`,
    },
    { url: `${PICTURES}/1296360/capsule_616x353.jpg?t=1773690523`, width: 616, height: 353 },
  ])
  // Its upright one is made of the wide one.
  expect(await coversOf(298140)).toEqual([{ url: `${PICTURES}/298140/capsule_616x353.jpg?t=1766090277`, width: 616, height: 353 }])
  expect((await coversOf(320))![1]).toEqual({ url: `${PICTURES}/320/header.jpg?t=1749481506`, width: 460, height: 215 })
  // As One Piece Burning Blood - Platinum Luffy has them.
  const [bare] = checked(steam, await rowsOf([{ ...entry(320), assets: { asset_url_format: 'steam/apps/458444/${FILENAME}?t=1483526402' } }]))
  expect(bare!.covers).toEqual([])
})

test('a title has no blank too many, and makers come once each with the signs of their names', async () => {
  const [archvale] = await rowsOf([entry(1296360)])
  expect(archvale!.developers).toEqual(['idoz & phops'])
  const makers = [{ name: 'Twice' }, { name: ' Tom &amp;  Jerry ' }, { name: 'Twice' }, { name: '' }]
  const [other] = checked(steam, await rowsOf([{ ...entry(730), name: 'Kingdom Rush  - Tower Defense', basic_info: { developers: makers } }]))
  expect(other).toMatchObject({ title: 'Kingdom Rush - Tower Defense', developers: ['Twice', 'Tom & Jerry'], publishers: [] })
  expect(other!.summary).toBeUndefined()
})

test('a game that nobody has rated yet has no rating', async () => {
  const [row] = checked(steam, await rowsOf([{ ...entry(730), reviews: { summary_filtered: { review_count: 0, percent_positive: 0 } } }]))
  expect(row!.listing!.rating).toBeUndefined()
})

test('only what can be started has a launcher', async () => {
  const rows = await rowsOf([730, 1293830, 3841850, 378648, 440820, 1289670].map(entry))
  const launchers = ['steam://run/730', 'steam://run/1293830', 'steam://run/3841850', undefined, undefined, undefined]
  expect(rows.map(({ listing }) => listing!.launcher)).toEqual(launchers)
})
