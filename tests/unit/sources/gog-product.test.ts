import type { GameRow } from '../../../src/sources/types.ts'
import type { Answers } from './context.ts'
import type { Part } from './gog-context.ts'

import { expect, test } from 'vite-plus/test'

import { gog } from '../../../src/sources/gog/index.ts'
import { checked, fakeContext, spoiled, told } from './context.ts'
import { askProduct, lastRow, lastTaken, saved, STARDEW, stardew, UNKNOWN } from './gog-context.ts'

const picture = (hash: string, formatter: string) => `https://images.gog-statics.com/${hash}_${formatter}.webp`

test('a product tells everything about a game', async () => {
  const [upright, wide, ...screenshots] = [
    '882582078ddac553dd0a63c4a1f9cbe1a20774692cffce786cf9bc89338be930',
    '27d65260098fedca970a717b09a3e2513d8c2a84d02a81ac508b768c011cb46b',
    '3f56b69c38b21a44c8e1b526dd8835a1e391caf121339dcaf7ed0cb5b173e24a',
    'c2b5fafe3295f9c8a34f1df45446236fbeeaea2336846629cd8e194d4b69691a',
  ] as const
  const version = '1.6.15.24357.8705766150'
  const file = (id: string, name: string, kind: string, system: string, part: string, size: number) =>
    ({ uri: `gog:1453375253/${id}`, name, kind, systems: [system], language: 'en', version, size, parts: [{ id: part, size }], isFree: false })
  expect(await lastRow(STARDEW, stardew())).toEqual({
    uri: 'gog:1453375253',
    ids: ['gog:1453375253', 'gog-slug:stardew_valley'],
    title: 'Stardew Valley',
    kind: 'GAME',
    stage: 'RELEASED',
    developers: ['ConcernedApe'],
    publishers: ['ConcernedApe'],
    releaseDate: '2016-02-26',
    description: [
      { image: 'https://items.gog.com/stardew_valley/animalStrip2.png' },
      { paragraph: 'A farm of your own.' },
      { heading: 'Features' },
      { items: ['Farm! Grow crops.', 'Fish.'] },
    ],
    covers: [
      { url: picture(upright, 'product_tile_374h_2x'), width: 342, height: 482, preview: picture(upright, 'product_tile_117h_2x') },
      { url: picture(wide, 'product_tile_540w_2x'), width: 1080, height: 500, preview: picture(wide, 'product_tile_117h_2x') },
    ],
    screenshots: screenshots.map(hash => ({ url: picture(hash, 'ggvgl_2x'), preview: picture(hash, 'product_card_screenshot_600') })),
    videos: [{ embedUrl: 'https://www.youtube-nocookie.com/embed/UqC_MELvUXQ?autoplay=1', thumbnail: 'https://i.ytimg.com/vi/UqC_MELvUXQ/hqdefault.jpg' }],
    systems: ['WINDOWS', 'LINUX', 'MACOS'],
    genres: ['Simulation', 'Managerial'],
    tags: ['Indie', 'Role-playing'],
    languages: ['pt-BR', 'zh-Hans', 'de', 'en', 'es', 'fr', 'hu'],
    requirements: [
      { system: 'WINDOWS', minimum: ['System: Windows 7 / 8 / 10', 'Memory: 2 GB RAM'], recommended: [] },
      { system: 'LINUX', minimum: ['System: Ubuntu 14.04, 16.04 or newer', 'Memory: 2 GB RAM'], recommended: [] },
      { system: 'MACOS', minimum: ['System: OS X 10.10 or later', 'Memory: 2 GB RAM'], recommended: [] },
    ],
    listing: {
      url: 'https://www.gog.com/en/game/stardew_valley',
      addedAt: '2016-02-26',
      price: { amount: 1480, fullAmount: 1480, currency: 'JPY' },
      rating: { score: 96, count: 4266 },
      version,
      files: [
        file('installer_windows_en', 'Stardew Valley', 'GAME', 'WINDOWS', 'en1installer0', 645922816),
        file('installer_mac_en', 'Stardew Valley', 'GAME', 'MACOS', 'en2installer0', 489684992),
        file('installer_linux_en', 'Stardew Valley', 'GAME', 'LINUX', 'en3installer0', 493879296),
        file('en1patch0', 'Patch (1.6.15.24355.8684237877 to 1.6.15.24357.8705766150)', 'PATCH', 'WINDOWS', 'en1patch0', 5242880),
        {
          uri: 'gog:1453375253/93064', name: 'MAC 1.5.6 32bit Build', kind: 'EXTRA', systems: [],
          size: 512753664, parts: [{ id: '93064', size: 512753664 }], isFree: false,
        },
      ],
    },
  })
})

test('a product is asked for at four addresses at once, in English and for the country', async () => {
  const { asked, rows } = askProduct(STARDEW, stardew())
  await Array.fromAsync(rows())
  expect(asked.map(({ href }) => href)).toEqual([
    'https://api.gog.com/v2/games/1453375253?locale=en-US',
    'https://api.gog.com/products/1453375253?expand=downloads&locale=en-US',
    'https://api.gog.com/products/1453375253/prices?countryCode=JP',
    'https://reviews.gog.com/v1/products/1453375253/averageRating',
  ])
})

test.for([
  [['shown', 'description'], ['files', 'files'], ['addedAt', 'description', 'rating', 'releaseDate', 'title', 'url']],
  [['files', 'files'], ['shown', 'description'], ['files', 'rating', 'title', 'url', 'version']],
] as const)('a page that hears first of %j and then of %j fills in', async ([first, second, known]) => {
  const parts = ['shown', 'files', 'price', 'rating'] as const
  const answers = stardew()
  const held = Object.fromEntries(parts.map(part => [part, Promise.withResolvers<object>()])) as Record<Part, PromiseWithResolvers<object>>
  const rows = askProduct(STARDEW, Object.fromEntries(parts.map(part => [part, () => held[part].promise]))).rows()[Symbol.asyncIterator]()
  /** Gives one more answer, and reads on until a row tells this. */
  const hear = async ([part, name]: readonly [Part, string]) => {
    held[part].resolve(answers[part])
    let row: string[]
    do row = told((await rows.next()).value as GameRow)
    while (!row.includes(name))
    return row.filter(name => all.includes(name))
  }
  const all = ['addedAt', 'description', 'files', 'price', 'rating', 'releaseDate', 'title', 'url', 'version']
  // As long as nobody knows its title it is no row.
  held.rating.resolve(answers.rating)
  expect(await hear(first)).toEqual(known)
  expect(await hear(second)).toEqual(all.filter(name => name !== 'price'))
  expect(await hear(['price', 'price'])).toEqual(all)
})

test('what is answered while a page still looks at a row is not lost', async () => {
  let shown: GameRow | undefined
  for await (const row of askProduct(STARDEW, stardew()).rows()) {
    await new Promise(resolve => { setTimeout(resolve) })
    shown = row
  }
  expect(shown).toEqual(await lastRow(STARDEW, stardew()))
})

test.for([
  ['shown', [
    'addedAt', 'covers', 'description', 'developers', 'genres', 'kind', 'languages', 'publishers',
    'releaseDate', 'requirements', 'screenshots', 'stage', 'systems', 'tags', 'videos',
  ]],
  ['files', ['files', 'version']],
  ['price', ['price']],
  ['rating', ['rating']],
] as const)('where GOG does not tell the %s, only what it says is missing', async ([part, lost]) => {
  const complete = await lastRow(STARDEW, stardew())
  for (const answer of [500, undefined]) {
    const row = await lastRow(STARDEW, { ...stardew(), [part]: answer })
    expect(told(complete).filter(name => !told(row).includes(name))).toEqual(lost)
    expect(complete).toMatchObject(JSON.parse(JSON.stringify(row)))
  }
})

test('whatever one field turns into, the rest of the game stays', async () => {
  const answers = stardew()
  const spoil = async (part: Part, partOf: (answer: ReturnType<typeof saved>) => object, most: number) => {
    const whole = await lastRow(STARDEW, stardew())
    for (const { copy, change } of spoiled(answers[part], partOf)) {
      const row = await lastTaken(STARDEW, { ...answers, [part]: copy })
      const lost = told(whole).filter(name => !told(row).includes(name))
      expect(lost.length, `${part} with ${change} costs ${lost.join(', ')}`).toBeLessThanOrEqual(most)
    }
  }
  // The links hold the address against which pictures of the text are read.
  await spoil('shown', answer => answer, 13)
  await spoil('shown', answer => answer._links, 1)
  // What stands in `product`: the kind, both dates and the wide cover.
  await spoil('shown', answer => answer._embedded, 4)
  await spoil('shown', answer => answer._embedded.product, 1)
  await spoil('files', answer => answer.downloads, 1)
  await spoil('files', answer => answer.downloads.installers[0], 1)
  await spoil('price', answer => answer._embedded.prices[0], 1)
  await spoil('rating', answer => answer, 1)
})

test('a name comes from whichever answer has it', async () => {
  const { files, shown } = stardew()
  const name = { title: 'Stardew Valley', ids: ['gog:1453375253', 'gog-slug:stardew_valley'] }
  for (const nameless of [{ ...files, title: '', slug: '' }, { downloads: files.downloads }]) {
    expect(await lastRow(STARDEW, { ...stardew(), files: nameless })).toMatchObject(name)
  }
  // A page without a name can also be the first to come.
  const later = () => new Promise<object>(resolve => { setTimeout(resolve, 0, files) })
  for (const nameless of [{}, { ...shown, _links: {}, _embedded: {} }, { ...shown, _embedded: { ...shown._embedded, product: null } }]) {
    const row = await lastTaken(STARDEW, { ...stardew(), shown: nameless, files: later })
    expect(row).toMatchObject({ ...name, listing: { price: { amount: 1480 } } })
  }
})

test('an id GOG does not know gives nothing, and no answer at all is a failure', async () => {
  expect(await Array.fromAsync(askProduct('999999999', UNKNOWN).rows())).toEqual([])
  // Neither the price nor the rating could name a game.
  expect(await Array.fromAsync(askProduct('999999999', { ...UNKNOWN, price: 500, rating: 500 }).rows())).toEqual([])
  await expect(Array.fromAsync(askProduct('999999999', { ...UNKNOWN, shown: 500 }).rows())).rejects.toThrow(/^api\.gog\.com answered 500$/)
  await expect(Array.fromAsync(askProduct('999999999', { ...UNKNOWN, files: 500 }).rows())).rejects.toThrow(/^api\.gog\.com answered 500$/)
  const nothing = { shown: 500, files: 500, price: 500, rating: 500 }
  await expect(Array.fromAsync(askProduct(STARDEW, nothing).rows())).rejects.toThrow(/^api\.gog\.com answered 500$/)
})

test('a pack on sale costs what it costs now, and its store page tells until when', async () => {
  // One of several games, for which the saved answers of another stand in.
  const PACK = '1604726955'
  const [shown, files, price] = [saved('v2-witcher-3-pack'), saved('v1-witcher-3-pack'), saved('prices-witcher-3-us')]
  const answers = { shown, files, price, rating: { value: 4.75, count: 3 } }
  const page = 'www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition'
  const offer = '<script type="application/ld+json">{"offers":[{"@type":"Offer","price":"19.99","priceValidUntil":"2027-01-03"}]}</script>'
  const row = await lastRow(PACK, answers, { [page]: offer })
  expect([row.kind, row.releaseDate, row.listing!.addedAt]).toEqual(['PACK', '2016-08-30', '2016-08-29'])
  expect(row.listing!.price).toEqual({ amount: 19.99, fullAmount: 49.99, currency: 'USD', saleEnds: '2027-01-03' })
  expect(row.listing!.rating).toEqual({ score: 95, count: 3 })
  expect(row.listing!.version).toBeUndefined()
  expect(row.listing!.files).toEqual([
    // GOG says that it has 0 bytes.
    { uri: 'gog:1604726955/70273', name: 'artworks', kind: 'EXTRA', systems: [], parts: [{ id: '70273' }], isFree: false },
  ])
  // Pictures that lead to other games are no part of the text.
  expect(row.description).toEqual([
    { paragraph: 'Two expansions & the game.' },
    { image: 'https://images.gog.com/2c36590b99f4813b54060d32dfe4ec4710e7f672db48b2baf387fe2711d54934.jpg' },
  ])

  for (const answer of ['<p>No sale</p>', undefined]) {
    const { price } = (await lastRow(PACK, answers, answer ? { [page]: answer } : {})).listing!
    expect(price).toEqual({ amount: 19.99, fullAmount: 49.99, currency: 'USD' })
  }
})

test('a pack of one game is that game, with the page and the price of the pack and with installers of its own', async () => {
  const files = { ...saved('v1-stardew-valley'), title: 'The Witcher 3: Wild Hunt \u2014 Remastered', slug: 'the_witcher_3_wild_hunt_game_of_the_year_edition_game' }
  const answers = { shown: saved('v2-witcher-3-pack'), price: saved('prices-witcher-3-us'), rating: { value: 4.75, count: 3 } }
  for (const number of ['1640424747', '1495134320']) {
    const { context } = fakeContext({
      'api.gog.com/v2/games/1640424747': answers.shown,
      'api.gog.com/products/1640424747/prices': answers.price,
      'reviews.gog.com/v1/products/1640424747/averageRating': answers.rating,
      'api.gog.com/products/1495134320': files,
    })
    expect(gog.asksFor!([`gog:${number}`, 'gog:1495134320', 'steam:292030'])).toEqual(['gog:1495134320'])
    const row = checked(gog, await Array.fromAsync(gog.game!(`gog:${number}`, context))).at(-1)!
    expect(row).toMatchObject({
      uri: 'gog:1495134320',
      ids: ['gog:1495134320', 'gog:1640424747', 'gog-slug:the_witcher_3_wild_hunt_game_of_the_year_edition'],
      kind: 'GAME',
      developers: ['CD PROJEKT RED'],
      listing: {
        url: 'https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition',
        price: { amount: 19.99, fullAmount: 49.99 },
        rating: { score: 95, count: 3 },
      },
    })
    expect(row.listing!.files!.map(({ uri }) => uri.split('/')[0])).toContain('gog:1495134320')
  }
})

test('the store page is not read outside of a sale', async () => {
  const { asked, rows } = askProduct(STARDEW, stardew())
  await Array.fromAsync(rows())
  expect(asked.filter(({ host }) => host === 'www.gog.com')).toEqual([])
})

test('what comes as a game is told apart by what GOG says of it', async () => {
  const free = { _embedded: { prices: [{ currency: { code: 'USD' }, basePrice: '0 USD', finalPrice: '0 USD' }] } }
  const kindOf = async (name: string, price: Answers[string], change: (answer: ReturnType<typeof saved>) => void = () => {}) => {
    const shown = saved(name)
    change(shown)
    const { kind, stage } = await lastRow('1', { ...UNKNOWN, shown, price })
    return [kind, stage]
  }
  const paid = saved('prices-stardew-valley-jp')
  expect(await kindOf('v2-outward-ost', paid)).toEqual(['OTHER', 'RELEASED'])
  expect(await kindOf('v2-witcher-4', 400)).toEqual(['GAME', 'UPCOMING'])
  // Before it is out, nothing can be installed.
  expect(await kindOf('v2-witcher-4', 400, answer => { answer._embedded.product.isInstallable = false })).toEqual(['GAME', 'UPCOMING'])
  expect(await kindOf('v2-3-minutes-to-midnight-demo', free)).toEqual(['DEMO', 'RELEASED'])
  expect(await kindOf('v2-stardew-valley', free)).toEqual(['GAME', 'RELEASED'])
  const tagged = await kindOf('v2-stardew-valley', free, answer => { answer._embedded.properties.push({ name: 'Demo', slug: 'demo' }) })
  expect(tagged).toEqual(['DEMO', 'RELEASED'])
  expect(await kindOf('v2-stardew-valley', paid, answer => { answer._embedded.productType = 'DLC' })).toEqual(['ADDON', 'RELEASED'])
  const stages = { 'early-access': 'EARLY', preorder: 'UPCOMING', unavailable: 'RELEASED', 'something new': undefined }
  for (const [state, stage] of Object.entries(stages)) {
    expect(await kindOf('v2-stardew-valley', paid, answer => { answer.releaseStatus = state })).toEqual(['GAME', stage])
  }
})

test('a game that is not out yet has no price, date, rating or files', async () => {
  const downloads = { installers: [], patches: [], language_packs: [], bonus_content: [] }
  const files = { id: 1587135163, title: 'The Witcher 4', slug: 'the_witcher_4', downloads }
  const { title, releaseDate, languages, requirements, listing } = await lastRow('1587135163', { ...UNKNOWN, shown: saved('v2-witcher-4'), files })
  expect([title, releaseDate]).toEqual(['The Witcher 4', undefined])
  expect(languages).toEqual(['ar', 'pt-BR', 'zh-Hans', 'cs', 'de'])
  expect(requirements).toEqual([{ system: 'WINDOWS', minimum: ['System: TBA'], recommended: ['System: TBA'] }])
  expect(listing).toEqual({ url: 'https://www.gog.com/en/game/the_witcher_4', files: [] })
})

test('makers and publishers are not mixed up, and a video of a site the page cannot show is left out', async () => {
  const shown = saved('v2-outward-ost')
  shown._embedded.videos = ['https://videos.test/embed/1', 'https://www.youtube.com/embed/UqC_MELvUXQ?autoplay=1'].map(href => ({ _links: { self: { href } } }))
  const { developers, publishers, videos } = await lastRow('1181883665', { ...UNKNOWN, shown })
  expect([developers, publishers]).toEqual([['Nine Dots Studio'], ['Prime Matter']])
  expect(videos!.map(({ embedUrl }) => embedUrl)).toEqual(['https://www.youtube-nocookie.com/embed/UqC_MELvUXQ?autoplay=1'])
})

test('a line of the requirements is plain text, and a system without lines is left out', async () => {
  const shown = saved('v2-stardew-valley')
  const [windows, linux] = shown._embedded.supportedOperatingSystems
  windows.systemRequirements[0].requirements[0].description = 'Windows 10<br>\n (64-bit) &amp; later'
  linux.systemRequirements[0].requirements[0].description = '<br>'
  linux.systemRequirements[0].requirements[1].description = ''
  expect((await lastRow(STARDEW, { ...stardew(), shown })).requirements).toEqual([
    { system: 'WINDOWS', minimum: ['System: Windows 10 (64-bit) & later', 'Memory: 2 GB RAM'], recommended: [] },
    { system: 'MACOS', minimum: ['System: OS X 10.10 or later', 'Memory: 2 GB RAM'], recommended: [] },
  ])
})

test('every language that GOG has on a product has its tag, once for text and voices', async () => {
  const tags = {
    ar: 'ar', be: 'be', bl: 'bg', br: 'pt-BR', ca: 'ca', cn: 'zh-Hans', cz: 'cs', da: 'da', de: 'de', en: 'en', es: 'es', es_mx: 'es-419',
    et: 'et', fi: 'fi', fr: 'fr', gk: 'el', he: 'he', hr: 'hr', hu: 'hu', id: 'id', is: 'is', it: 'it', jp: 'ja', ko: 'ko', nl: 'nl',
    no: 'no', pl: 'pl', pt: 'pt', ro: 'ro', ru: 'ru', sb: 'sr', sk: 'sk', sv: 'sv', th: 'th', tr: 'tr', uk: 'uk', vi: 'vi', zh: 'zh-Hant',
  }
  const shown = saved('v2-stardew-valley')
  shown._embedded.localizations = Object.keys(tags).flatMap(code =>
    ['text', 'audio'].map(type => ({ _embedded: { language: { code }, localizationScope: { type } } })))
  expect((await lastRow(STARDEW, { ...stardew(), shown })).languages).toEqual(Object.values(tags))
})

test('GOG is a store, asked for its own numbers among the ids of a game', () => {
  expect(gog.origin).toEqual({ id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true })
  const ids = ['itch:a.b', 'gog-slug:stardew_valley', 'gog:1453375253', 'gog:1453375253/en1', 'gog:', 'steam:413150', 'xgog:1', 'gog:2']
  expect(gog.asksFor!(ids)).toEqual(['gog:1453375253', 'gog:2'])
})
