import type { GameRow } from '../../../src/sources/types.ts'
import type { Answers } from './context.ts'

import { expect, test } from 'vite-plus/test'

import { steam } from '../../../src/sources/steam/index.ts'
import { checked, spoiled, taken, told } from './context.ts'
import { CARD, entry, ITEMS, JAPAN, REFUSED, saved, setup, stardew, STOPS, TAGS } from './steam-context.ts'

const PICTURES = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps'
const FILMS = 'https://video.fastly.steamstatic.com/store_trailers'

const itemsOf = (...items: unknown[]) => ({ response: { store_items: items } })
const askGame = (answers: Answers, country?: string) => {
  const { context, questionsAt } = setup(answers, country)
  return { questionsAt, rows: () => Array.fromAsync(steam.game!('steam:413150', context)) }
}
/** The last word on Stardew Valley, were its entry changed like this. */
const changed = async (change: object): Promise<GameRow> =>
  checked(steam, await askGame({ [ITEMS]: itemsOf({ ...stardew(), ...change }) }).rows()).at(-1)!

test('a game comes at once, and once more with its price and the names of its tags', async () => {
  const { promise: later, resolve } = Promise.withResolvers<void>()
  const { context } = setup({
    [ITEMS]: saved('game'),
    [STOPS]: () => later.then(() => ({ response: { currency_code: 'JPY' } })),
    [TAGS]: () => later.then(() => saved('tags')),
  })
  const rows = steam.game!('steam:413150', context)[Symbol.asyncIterator]()
  const first: GameRow = (await rows.next()).value
  resolve()
  const last: GameRow = (await rows.next()).value
  expect((await rows.next()).done).toBe(true)
  const extra = `${PICTURES}/413150/extras/4aa7123b7bff518a6c3b640f51feb310.avif`
  const film = `${FILMS}/413150/336433/0058de516bf7c46986ba1e81172ffd3c2ca6cad7/1750527541`
  const needs = (system: string, os: string, graphics: string, ...more: string[]) => ({
    system,
    minimum: [`OS: ${os}`, 'Processor: 2 Ghz', 'Memory: 2 GB', `Graphics: 256 mb video memory, ${graphics}`, ...more, 'Storage: 500 MB'],
    recommended: [],
  })
  expect(checked(steam, [last])[0]).toEqual({
    uri: 'steam:413150',
    ids: ['steam:413150'],
    title: 'Stardew Valley',
    kind: 'GAME',
    stage: 'RELEASED',
    developers: ['ConcernedApe'],
    publishers: ['ConcernedApe'],
    releaseDate: '2016-02-26',
    summary: 'What the game is about.',
    description: [
      { paragraph: 'A farm to live on!' },
      { image: extra },
      { paragraph: "It was somebody's before. Now it is yours." },
      { heading: 'Features' },
      { items: ['Fields to clear! Animals too.', 'Fish'] },
    ],
    covers: [
      {
        url: `${PICTURES}/413150/library_600x900_2x.jpg?t=1786554168`,
        width: 600,
        height: 900,
        preview: `${PICTURES}/413150/library_600x900.jpg?t=1786554168`,
      },
      { url: `${PICTURES}/413150/capsule_616x353.jpg?t=1786554168`, width: 616, height: 353 },
    ],
    screenshots: ['b887651a93b0525739049eb4194f633de2df75be', '9ac899fe2cda15d48b0549bba77ef8c4a090a71c'].map(name => ({
      url: `${PICTURES}/413150/ss_${name}.1920x1080.jpg?t=1786554168`,
      preview: `${PICTURES}/413150/ss_${name}.600x338.jpg?t=1786554168`,
    })),
    videos: [{
      files: [
        { url: `${film}/hls_264_master.m3u8`, type: 'application/vnd.apple.mpegurl' },
        { url: `${film}/microtrailer.webm`, type: 'video/webm' },
      ],
      thumbnail: `${PICTURES}/256815967/movie.293x165.jpg?t=1754692862`,
    }],
    systems: ['WINDOWS', 'MACOS', 'LINUX'],
    genres: ['Role-playing', 'Simulation'],
    tags: ['RPG', 'Simulation', 'Indie', 'Singleplayer'],
    languages: ['en', 'es', 'pt-BR', 'ru'],
    requirements: [
      needs('WINDOWS', 'Windows Vista or greater', 'shader model 3.0+', 'DirectX: 10'),
      needs('MACOS', 'Mac OSX 10.10+', 'OpenGL 2'),
      needs('LINUX', 'Ubuntu 12.04 LTS', 'OpenGL 2'),
    ],
    links: [
      { name: 'Homepage', url: 'http://www.stardewvalley.net' },
      { name: 'X', url: 'https://x.com/ConcernedApe' },
      { name: 'YouTube', url: 'https://www.youtube.com/concernedape/' },
      { name: 'Discord', url: 'https://discord.gg/stardewvalley?proof=088f9af0f1c2bc3d' },
    ],
    listing: {
      url: 'https://store.steampowered.com/app/413150',
      addedAt: '2016-02-26',
      updatedAt: '2024-12-22',
      price: { amount: 888, fullAmount: 1480, currency: 'JPY', saleEnds: '2027-01-04' },
      rating: { score: 98, count: 915170 },
      launcher: 'steam://run/413150',
    },
  })
  expect(first).toEqual({ ...last, tags: undefined, listing: { ...last.listing, price: undefined } })
})

test('a game is asked for with all that its page shows, once', async () => {
  const { rows, questionsAt } = askGame({ [ITEMS]: saved('game') })
  await rows()
  expect(questionsAt(ITEMS)).toEqual([{
    ids: [{ appid: 413150 }],
    context: JAPAN,
    data_request: {
      ...CARD,
      include_supported_languages: true,
      include_full_description: true,
      include_screenshots: true,
      include_trailers: true,
      include_links: true,
      include_extra_details: true,
    },
  }])
})

test('a number that nobody has gives nothing, nor does a game that is not offered here', async () => {
  for (const number of [999999999, 288570]) expect(await askGame({ [ITEMS]: itemsOf(entry(number)) }).rows()).toEqual([])
})

test('a game keeps all but its price and tags when those cannot be had', async () => {
  const [first, last, ...more] = await askGame({ [ITEMS]: saved('game'), [STOPS]: 500, [TAGS]: 500 }).rows()
  expect(first).toMatchObject({ title: 'Stardew Valley', languages: ['en', 'es', 'pt-BR', 'ru'] })
  expect([last, more]).toEqual([first, []])
})

test('a game that Steam refuses or does not answer fails', async () => {
  await expect(askGame({ [ITEMS]: 500 }).rows()).rejects.toThrow(/^api\.steampowered\.com answered 500$/)
  await expect(askGame({ [ITEMS]: REFUSED }).rows()).rejects.toThrow(/^api\.steampowered\.com refused a question with 8$/)
})

test('in a country that Steam does not know a game has the price of the United States', async () => {
  const { best_purchase_option: _best, purchase_options: _options, ...priceless } = stardew()
  const askedFrom = (nowhere: object, states: object | number) =>
    askGame({ [STOPS]: REFUSED, [ITEMS]: url => url.search.includes('CW') ? itemsOf(nowhere) : states }, 'CW')
  const { rows, questionsAt } = askedFrom(priceless, itemsOf(stardew()))
  const price = { amount: 888, fullAmount: 1480, currency: 'USD', saleEnds: '2027-01-04' }
  expect((await rows()).map(({ listing }) => listing!.price)).toEqual([null, price])
  expect(questionsAt(ITEMS).map(({ context }) => context.country_code)).toEqual(['CW', 'US'])
  // Not offered in the United States, or without an answer for there, it keeps what is known.
  for (const states of [itemsOf(entry(288570)), 500]) {
    expect((await askedFrom(priceless, states).rows()).map(({ title }) => title)).toEqual(['Stardew Valley', 'Stardew Valley'])
  }
})

test('whatever one field of a page turns into, the rest of the game stays', async () => {
  const costs: Record<string, string[]> = {
    screenshots: ['screenshots'],
    trailers: ['videos'],
    supported_languages: ['languages'],
    full_description_bbcode: ['description'],
    links: ['links'],
    extra_details: ['requirements', 'links', 'updatedAt'],
  }
  const lastTaken = async (answer: object) => taken(steam, (await askGame({ [ITEMS]: answer }).rows()).slice(-1)).rows[0]!
  const whole = await lastTaken(saved('game'))
  const changes = spoiled(saved('game'), ({ response }) => response.store_items[0]).filter(({ field }) => costs[field])
  expect(new Set(changes.map(({ field }) => field)).size).toBe(6)
  for (const { field, copy, change } of changes) {
    const row = await lastTaken(copy)
    expect(JSON.stringify(row), change).not.toContain('undefined')
    const lost = told(whole).filter(name => !told(row).includes(name))
    expect(lost.filter(name => !costs[field]!.includes(name)), change).toEqual([])
  }
})

test.for([
  [
    '[h2][b]The valley[/b][/h2][p align="start"]One line\r\nand the next.[/p][p]\r\n[/p][p]Another [i]paragraph[/i].[/p]',
    [{ heading: 'The valley' }, { paragraph: 'One line\nand the next.' }, { paragraph: 'Another paragraph.' }],
  ],
  // Only a sign with a backslash is none of the markup, and HTML is only letters.
  ['Cats & dogs <3 \\[new] [strike]old[/strike] <b>&amp;', [{ paragraph: 'Cats & dogs <3 [new] old <b>&amp;' }]],
  ['[list][*]One\r\ntwo[/*][*][p]Three[/p][p]four[/p][/*][/list]', [{ items: ['One two', 'Three four'] }]],
  ['[olist][*]First[/*][*]Second[/*][/olist]', [{ items: ['First', 'Second'] }]],
  // Of a picture that moves, the still one.
  [
    '[img src="{STEAM_APP_IMAGE}/extras/a.webp" poster="{STEAM_APP_IMAGE}/extras/a.poster.avif" width="780" height="350" fromclient=1][/img]',
    [{ image: `${PICTURES}/413150/extras/a.poster.avif` }],
  ],
  [
    '[img src="{STEAM_APP_IMAGE}/extras/b.poster.avif" alt="A boat, and a whale" poster="{STEAM_APP_IMAGE}/extras/b.poster.avif" fromclient=1][/img]',
    [{ image: `${PICTURES}/413150/extras/b.poster.avif` }],
  ],
  // An old one has its address twice, as Left 4 Dead does.
  [
    '[img src="{STEAM_APP_IMAGE}/extras/c.PNG" fromclient=1]{STEAM_APP_IMAGE}/extras/c.PNG[/img]\r\nThe ship. [b]All[/b] of it.',
    [{ image: `${PICTURES}/413150/extras/c.PNG` }, { paragraph: 'The ship. All of it.' }],
  ],
  [' \r\n\r\n ', []],
] as const)('the description %j says %j', async ([markup, blocks]) => {
  expect((await changed({ full_description_bbcode: markup })).description).toEqual(blocks)
})

const requirementsOf = async (...platforms: object[]) => (await changed({ extra_details: { system_requirements: { platforms } } })).requirements

test('requirements name each thing they are about', async () => {
  const minimum = {
    os_version: 'Windows 11 64bit',
    processor: 'AMD Ryzen 5 1400  or better',
    memory: { amount: '12', units: 'GB' },
    graphics: 'NVIDIA GeForce GTX 1060',
    directx: '11',
    broadband: true,
    storage: { amount: '45', units: 'GB' },
    sound_card: 'Any',
    vr_support: 'OpenXR',
    notes: 'An SSD is better.',
  }
  const lines = [
    'OS: Windows 11 64bit', 'Processor: AMD Ryzen 5 1400 or better', 'Memory: 12 GB', 'Graphics: NVIDIA GeForce GTX 1060', 'DirectX: 11',
    'Network: Broadband', 'Storage: 45 GB', 'Sound card: Any', 'VR: OpenXR', 'Notes: An SSD is better.',
  ]
  expect(await requirementsOf(
    { platform: 1, minimum, recommended: { processor: 'Intel Core i7', broadband: false, notes: ' ' }, requires_64bit: true },
    { platform: 2, minimum: {}, recommended: minimum, requires_apple_silicon: true },
    { platform: 3, minimum: { broadband: false } },
    // No system that Pipe knows.
    { platform: 4, minimum },
  )).toEqual([
    {
      system: 'WINDOWS',
      minimum: ['64-bit processor and system', ...lines],
      recommended: ['64-bit processor and system', 'Processor: Intel Core i7'],
    },
    { system: 'MACOS', minimum: [], recommended: ['Apple processor', ...lines] },
  ])
})

test.for([
  [
    '[b]Minimum:[/b]\r\n[list][*][b]OS *:[/b]Windows 7\r\n\t[/*][*][b]Video:[/b]  DirectX 11+\r\n\t[/*][/list]\r\n\r\nNote: Not for Linux.\r\nBring a friend.',
    ['OS: Windows 7', 'Video: DirectX 11+', 'Note: Not for Linux.', 'Bring a friend.'],
  ],
  [
    '[h2][b]REQUIRED[/b][/h2]\r\n[list][*][b]OS: Windows Xp, 7[/b] \r\n\t\t[/*][*][b]Memory: 2 GB[/b][/*][/list]',
    ['OS: Windows Xp, 7', 'Memory: 2 GB'],
  ],
  ['[b]Recommended:[/b] Windows XP, 128 MB RAM', ['Recommended: Windows XP, 128 MB RAM']],
  ['[list][*][b]Supported OS: [/b]Windows XP[/*][*][b]RAM[/b]: 1 GB[/*][/list]', ['Supported OS: Windows XP', 'RAM: 1 GB']],
  // Some that Steam itself has not brought over well.
  ['Minimum Spec (1080p) \r\n\\[List][*]Win 10\r\n[/*][*]8GB RAM [/*]\\[/List]', ['Minimum Spec (1080p)', 'Win 10', '8GB RAM']],
  ['\n\t<p><strong>Minimum: </strong>OS X 10.5.8, 1GB RAM</p>\n\t', ['OS X 10.5.8, 1GB RAM']],
  ['<ul>\n\t<li><strong>OS:</strong> Windows XP</li>\n\t<li><strong>Memory:</strong> 512 MB</li></ul>', ['OS: Windows XP', 'Memory: 512 MB']],
  // What a line is about stays, but for the word that stands above it on the page.
  ['Minimum:  Mac OS X 10.6.3\r\nRecommended: Mac OS X 10.8', ['Mac OS X 10.6.3', 'Recommended: Mac OS X 10.8']],
  ['Minimum Requirements: Windows 98\r\n[b]Hard disk:[/b] Minimum 2GB', ['Windows 98', 'Hard disk: Minimum 2GB']],
  ['[b]Minimum System Requirements:[/b]\r\n[list][*]Windows 2000/XP[/*][/list]', ['Windows 2000/XP']],
  ['[b] Minimum[/b]\r\n[list][*][b]OS *:[/b] Windows Vista[/*][/list]', ['OS: Windows Vista']],
  ['[b]Recommended:[/b]\r\n[list][*]4 GB RAM[/*][/list]', ['4 GB RAM']],
] as const)('requirements in old markup, %j, say %j', async ([legacy_bbcode, minimum]) => {
  expect(await requirementsOf({ platform: 1, minimum: { legacy_bbcode } })).toEqual([{ system: 'WINDOWS', minimum, recommended: [] }])
})

test('requirements that only name a text of a page of Steam are none', async () => {
  const legacy = ['#sys_req_goldsrc', '#sys_req_OrangeBox<br><img src="gfx/apps_extras/OB/nvidia.jpg">', '[b]Minimum:[/b]\r\n[list][/list]']
  expect(await requirementsOf(...legacy.map(legacy_bbcode => ({ platform: 1, minimum: { legacy_bbcode }, requires_64bit: true })))).toEqual([])
})

test('languages come as browsers name them, each once', async () => {
  const language = (elanguage: number, eadditionallanguage = -1, supported = true) => ({ elanguage, eadditionallanguage, supported })
  const { languages } = await changed({
    supported_languages: [
      language(4), language(6), language(7), language(16), language(27),
      // The one of Steam in China, and one that only another list names.
      language(29), language(-1, 0), language(-1, 73),
      language(8, -1, false), language(99),
    ],
  })
  expect(languages).toEqual(['ko', 'zh-Hans', 'zh-Hant', 'no', 'es-419', 'af', 'zu'])
  for (const code of languages!) expect(Intl.getCanonicalLocales(code)).toEqual([code])
})

test('links are named by where they lead, the website of the game first', async () => {
  const [weibo, bluesky, unknown] = ['https://weibo.com/1', 'https://bsky.app/profile/x', 'https://example.com/'] as const
  const links = [{ link_type: 9, url: weibo }, { link_type: 20, url: bluesky }, { link_type: 99, url: unknown }, { link_type: 2 }]
  expect((await changed({ links })).links).toEqual([
    { name: 'Homepage', url: 'http://www.stardewvalley.net' }, { name: 'Weibo', url: weibo }, { name: 'Bluesky', url: bluesky },
  ])
  expect((await changed({ links: undefined, extra_details: {} })).links).toEqual([])
})

test('screenshots stand as on the page of the store, which keeps some apart but shows them all', async () => {
  const shot = (name: string, ordinal: number) => ({ filename: `steam/apps/413150/ss_${name}.jpg?t=1`, ordinal })
  const screenshots = { all_ages_screenshots: [shot('b', 2), shot('d', 10)], mature_content_screenshots: [shot('a', 1), shot('c', 3)] }
  const names = async (change: object) => (await changed(change)).screenshots!.map(({ url }) => /ss_(\w)/.exec(url)![1])
  expect(await names({ screenshots })).toEqual(['a', 'b', 'c', 'd'])
  // Violence, and what is not for all ages in general.
  expect(await names({ screenshots, content_descriptorids: [2, 5] })).toEqual(['a', 'b', 'c', 'd'])
  // Counter-Strike keeps all of them apart.
  expect(await names({ screenshots: { mature_content_screenshots: [shot('a', 1)] } })).toEqual(['a'])
  // The page of these the store hides itself.
  for (const mark of [3, 4]) expect(await names({ screenshots, content_descriptorids: [1, mark, 5] })).toEqual(['b', 'd'])
})

test('a film comes in the forms it has, and costs no other', async () => {
  const [{ adaptive_trailers: _adaptive, ...short }] = stardew().trailers.highlights
  const { videos } = await changed({ trailers: { highlights: [short, stardew().trailers.highlights[0]] } })
  expect(videos!.map(({ files }) => files!.map(({ type }) => type))).toEqual([['video/webm'], ['application/vnd.apple.mpegurl', 'video/webm']])
})

test('a game without a film that stands out has its others', async () => {
  const [film] = stardew().trailers.highlights
  const other = { ...film, screenshot_medium: 'other.jpg' }
  const shown = async (trailers: object) => (await changed({ trailers })).videos!.map(({ thumbnail }) => thumbnail!.includes('other.jpg'))
  expect(await shown({ highlights: [film], other_trailers: [other] })).toEqual([false])
  expect(await shown({ other_trailers: [other] })).toEqual([true])
})

test('a film that is not for all ages is left out where the store hides the page of the game', async () => {
  const [film] = stardew().trailers.highlights
  const trailers = { highlights: [film, { ...film, all_ages: false }] }
  const count = async (content_descriptorids: number[]) => (await changed({ trailers, content_descriptorids })).videos!.length
  // The Witcher 3 has no others.
  expect(await count([1, 5])).toBe(2)
  for (const mark of [3, 4]) expect(await count([1, mark, 5])).toBe(1)
})

test('a film without a larger picture has its small one', async () => {
  const [{ screenshot_medium: _medium, ...film }] = stardew().trailers.highlights
  const { videos } = await changed({ trailers: { highlights: [film, film] } })
  expect(videos!.map(({ thumbnail }) => thumbnail)).toEqual(Array(2).fill(`${PICTURES}/256815967/movie.184x123.jpg?t=1754692862`))
})

test('a game without pictures, films, languages and needs has none, and no day of a change', async () => {
  const parts = ['screenshots', 'trailers', 'supported_languages', 'links', 'full_description_bbcode']
  const row = await changed({ ...Object.fromEntries(parts.map(part => [part, undefined])), extra_details: {} })
  expect([row.description, row.screenshots, row.videos, row.languages, row.requirements, row.links]).toEqual([[], [], [], [], [], []])
  expect(row.listing!.updatedAt).toBeUndefined()
})

test('Steam is a store, and asked for its own numbers alone', () => {
  const ids = ['gog:1453375253', 'steam:413150', 'steam:', 'steam:stardew', 'itch:steam:1', 'steam:730']
  expect(steam.asksFor!(ids)).toEqual(['steam:413150', 'steam:730'])
  expect(steam.origin).toEqual({ id: 'steam', name: 'Steam', url: 'https://store.steampowered.com', isStore: true })
})
