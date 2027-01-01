import { expect, test } from 'vite-plus/test'

import { itch } from '../../../src/sources/itch/index.ts'
import { checked, fakeContext, saved, UNPRICED } from './itch-context.ts'

const picture = (path: string) => `https://img.itch.zone/${path}`

type Change = (html: string) => string
/** What a game's page alone gives, as if `data.json` had not answered. */
const pageOf = async (name: string, change: Change = html => html, faults?: string[]) => {
  const html = saved(`page-${name}.html`)
  const [, maker, game] = /content="https:\/\/([\w-]+)\.itch\.io\/([\w-]+)"/.exec(html)!
  const { context } = fakeContext({ [`own ${maker}.itch.io/${game}`]: change(html), [`fetch ${maker}.itch.io/${game}/data.json`]: 503 })
  const [row, ...others] = checked(await Array.fromAsync(itch.game!(`itch:${maker}.${game}`, context)), faults)
  expect(others).toEqual([])
  return row!
}
const filesOf = async (name: string, change?: Change) => (await pageOf(name, change)).listing!.files!
/** One fact about several pages, some of them changed. */
const table = async (fact: (row: Awaited<ReturnType<typeof pageOf>>) => unknown, pages: [string, Change?][]) =>
  Promise.all(pages.map(async ([name, change]) => fact(await pageOf(name, change))))

test('the page of a game tells everything about it', async () => {
  const file = (place: number, name: string, system: string, size: number, version?: string) => ({
    uri: `itch:maddymakesgamesinc.celeste/n${place}`,
    name,
    kind: 'GAME',
    systems: [system],
    version,
    size,
    parts: [{ id: name, size }],
    isFree: false,
  })
  expect(await pageOf('celeste')).toEqual({
    uri: 'itch:maddymakesgamesinc.celeste',
    ids: ['itch:maddymakesgamesinc.celeste', 'itch-id:216996', 'steam:504230'],
    title: 'Celeste',
    kind: 'GAME',
    stage: 'RELEASED',
    developers: ['Maddy Makes Games'],
    publishers: ['Maddy Makes Games Inc.'],
    releaseDate: '2018-01-25',
    summary: 'Climb a mountain.',
    description: [
      { heading: 'The mountain' },
      { paragraph: 'Climb it, jump and hold on.' },
      { items: ['700 rooms', 'Pie'] },
      { image: picture('one.png') },
    ],
    covers: [{ url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyNTUucG5n/original/vMjV6T.png') }],
    screenshots: [
      {
        url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyODAucG5n/original/Nt%2FcfZ.png'),
        preview: picture('aW1hZ2UvMjE2OTk2LzEwMjQyODAucG5n/347x500/V9e%2By1.png'),
      },
      {
        url: picture('aW1hZ2UvMjE2OTk2LzEwMjQyNzkucG5n/original/Usrjwz.png'),
        preview: picture('aW1hZ2UvMjE2OTk2LzEwMjQyNzkucG5n/347x500/jCHA%2Fq.png'),
      },
    ],
    videos: [],
    systems: ['WINDOWS', 'MACOS', 'LINUX'],
    genres: ['Platformer'],
    tags: ['celeste', 'fna', 'miniboss', 'towerfall', 'xna'],
    languages: ['de', 'en', 'es', 'fr', 'it', 'ja', 'pt', 'ru'],
    links: [{ name: 'Steam', url: 'http://store.steampowered.com/app/504230/Celeste/' }, { name: 'Homepage', url: 'http://celestegame.com' }],
    listing: {
      url: 'https://maddymakesgamesinc.itch.io/celeste',
      price: { amount: 19.99, fullAmount: 19.99, currency: 'USD' },
      rating: { score: 97.8, count: 2720 },
      version: '1.4.0.0',
      files: [
        file(1, 'Celeste Windows (XNA)', 'WINDOWS', 833 * 1024 ** 2, '1.4.0.0'),
        file(2, 'Celeste OSX', 'MACOS', 847 * 1024 ** 2, '1.4.0.0'),
        file(3, 'Celeste Linux', 'LINUX', 842 * 1024 ** 2),
      ],
    },
  })
})

test('a game costs something, nothing, what the buyer names, or for now less or nothing', async () => {
  const saleEnds = '2027-01-05'
  expect(await table(({ listing }) => listing!.price, [
    ['celeste'], ['our-life'], ['funkin'],
    // As a game without files has it. Its maker chooses the last word on the button.
    ['funkin', html => html.replace(/<div class="buy_row">.*/, '<div class="donate"><a href="https://ninja-muffin24.itch.io/funkin/donate" class="button donate_btn" data-donate="true">Support This Potato</a>')],
    ['pilot-error'], ['fear-assessment'],
    // The Canadian dollar has the sign of the American one, and the page tells them apart.
    ['pilot-error', html => html.replace('"priceCurrency":"USD"', '"priceCurrency":"CAD"')],
    // "This game is currently unavailable"
    ['rail-route'],
  ])).toStrictEqual([
    { amount: 19.99, fullAmount: 19.99, currency: 'USD' },
    { amount: 0, fullAmount: 0, currency: 'USD', payUrl: undefined },
    { amount: 0, fullAmount: 0, currency: 'USD', payUrl: 'https://ninja-muffin24.itch.io/funkin/purchase' },
    { amount: 0, fullAmount: 0, currency: 'USD', payUrl: 'https://ninja-muffin24.itch.io/funkin/donate' },
    { amount: 2.99, fullAmount: 3.99, currency: 'USD', saleEnds },
    { amount: 0, fullAmount: 1, currency: 'USD', saleEnds },
    { amount: 2.99, fullAmount: 3.99, currency: 'CAD', saleEnds },
    // Its open data still tell the last price, which this takes back.
    null,
  ])
})

test('what is no game says so, and a free page with nothing but a demo is one', async () => {
  const withoutFiles: Change = html => html.replace('class="upload"', 'class="gone"')
  expect(await table(({ kind }) => kind, [
    ['modern-interiors'], ['modern-interiors', html => html.replace('>Assets<', '>Game mod<')], ['raji'],
    ['raji', html => html.replaceAll('Raji Demo v11.zip', 'Demon v11.zip')], ['raji', withoutFiles],
    ['our-life', html => html.replaceAll('Our Life (Mac)', 'Our Life Demo (Mac)')],
    ['celeste', html => html.replaceAll(/Celeste (Windows|OSX|Linux)/g, 'Celeste Demo')],
    ['funkin', html => html.replaceAll('Funkin (', 'Demo (')],
    // Its title is enough, but for a game that costs something.
    ['funkin', html => html.replace(/(game_title">)[^<]*/, '$1Funkin (demo)')], ['celeste', html => html.replace(/(game_title">)[^<]*/, '$1Celeste Demo')],
  ])).toEqual(['OTHER', 'ADDON', 'DEMO', 'GAME', 'GAME', 'GAME', 'GAME', 'GAME', 'DEMO', 'GAME'])
})

test('a game under way is early, and one that was given up has no stage', async () => {
  const status = (to: string): Change => html => html.replace('>In development<', `>${to}<`)
  expect(await table(({ stage }) => stage, [
    ['funkin'], ['funkin', status('Prototype')], ['funkin', status('Released')], ['funkin', status('Canceled')],
  ])).toEqual(['EARLY', 'EARLY', 'RELEASED', undefined])
})

test('only the row for it tells a release', async () => {
  expect(await table(({ releaseDate }) => releaseDate, [
    ['pilot-error'], ['pilot-error', html => html.replace('Release date', 'Another')], ['fear-assessment'],
  ])).toEqual(['2026-12-12', undefined, '2023-06-15'])
})

test('the version is that of the newest build, and never that of a demo', async () => {
  const newMac: Change = html =>
    html.replace(/(Our Life \(Mac\)<[\s\S]*?Version )1\.7\.1([\s\S]*?title=")23 June 2023/, '$11.8$224 June 2023')
  expect(await table(({ listing }) => listing!.version, [
    ['our-life'], ['our-life', newMac], ['celeste', html => html.replace('Version 1.4.0.0', '')],
    ['rings-of-saturn'], ['rings-of-saturn', html => html.replace('Version 1.93.1', '')],
  ])).toEqual(['1.7.1', '1.8', '1.4.0.0', '1.93.1', undefined])
})

test('every author is a developer, under the name that people know', async () => {
  expect(await table(({ developers, publishers }) => [developers, publishers], [['funkin'], ['fear-assessment']]))
    .toEqual([[['ninjamuffin99', 'PhantomArcade', "The Funkin' Crew, Inc."], undefined], [['ALEXANDER'], undefined]])
})

test('languages are tags that a browser knows', async () => {
  const { languages } = await pageOf('rings-of-saturn')
  expect(languages).toEqual(['de', 'en', 'es', 'es-419', 'fr', 'pl', 'zh-Hans', 'zh-Hant'])
  expect(Intl.getCanonicalLocales(languages!)).toEqual(languages)
})

test('systems, genres, tags and the video are those of the page, and its words lose what nobody sees', async () => {
  const { title, systems, genres, tags, videos } = await pageOf('our-life')
  expect({ title, systems, genres, tags: tags!.slice(0, 3), videos }).toEqual({
    title: 'Our Life: Beginnings & Always',
    systems: ['WINDOWS', 'MACOS', 'LINUX', 'ANDROID'],
    genres: ['Visual Novel', 'Interactive Fiction'],
    tags: ['Amare', 'Comedy', 'Dating Sim'],
    videos: [{ embedUrl: 'https://www.youtube-nocookie.com/embed/Q1I31U8iW24?autoplay=1', thumbnail: 'https://i.ytimg.com/vi/Q1I31U8iW24/hqdefault.jpg' }],
  })
  expect((await pageOf('our-life', html => html.replace('Grow up', '&#8203;Grow  up'))).summary).toBe('Grow up beside a neighbour.')
  expect((await pageOf('funkin')).systems).toEqual(['WEB', 'WINDOWS', 'MACOS', 'LINUX'])
})

test('a link that leads nowhere is left out, and one to Steam is an id in each of its forms', async () => {
  const { links, ids } = await pageOf('celeste', html => html
    .replace('http://celestegame.com', 'http:// https://discord.gg/one')
    .replace('http://store.steampowered.com/app/504230/Celeste/', 'https://steamcommunity.com/app/504230'))
  expect(links).toEqual([{ name: 'Steam', url: 'https://steamcommunity.com/app/504230' }])
  expect(ids).toContain('steam:504230')
  expect((await pageOf('funkin')).ids).toEqual(['itch:ninja-muffin24.funkin', 'itch-id:792778'])
})

test('one odd part of a page costs that part alone, and is reported', async () => {
  const whole = await pageOf('celeste')
  const unpriced = { ...whole.listing, price: undefined }
  const unread = UNPRICED(whole.uri)
  const without: [Change, object, string[]?][] = [
    [html => html.replace('"itch:path"', '"gone"'), { ids: ['itch:maddymakesgamesinc.celeste', 'steam:504230'] }],
    [html => html.replace('"games/216996"', '"games/"'), { ids: ['itch:maddymakesgamesinc.celeste', 'steam:504230'] }],
    // The address it was asked at says the same.
    [html => html.replace('"twitter:url"', '"gone"'), {}],
    [html => html.replace(/(ld\+json">)[^<]*/g, '$1'), { listing: unpriced }, unread],
    [html => html.replace(/(ld\+json">)[^<]*/g, '$1Try again later'), { listing: unpriced }, unread],
    [html => html.replace(/href="[^"]*lang-ja"/, 'href="/games"'), { languages: ['de', 'en', 'es', 'fr', 'it', 'pt', 'ru'] }],
    [html => html.replace(/href="[^"]*lang-ja"/, ''), { languages: ['de', 'en', 'es', 'fr', 'it', 'pt', 'ru'] }],
    // Left out, so that what `data.json` says of them stays.
    [html => html.replace('>Author<', '>Made by<'), { developers: undefined }],
    [html => html.replace('>Platforms<', '>Runs on<'), { systems: undefined }],
    // Here its genres would stay, which are tags there.
    [html => html.replace('>Tags<', '>Words<'), { tags: [] }],
  ]
  for (const [change, rest, faults] of without) expect(await pageOf('celeste', change, faults)).toEqual({ ...whole, ...rest })
})

test('a page without its table of facts, such as that of a game taken down, is none', async () => {
  await expect(pageOf('raji', html => html.replace('game_info_panel_widget', ''))).rejects.toThrow('itch.io answered 503')
})

test('of a paid game anybody may have the demos, which are not that game, and neither are its extras', async () => {
  const [mega, uri] = [1024 ** 2, 'itch:koder.dv-rings-of-saturn']
  const file = (id: string, name: string, systems: string[], size: number, more: object) => ({
    uri: `${uri}/${id}`, name, kind: 'GAME', systems, size: size * mega, parts: [{ id: name, size: size * mega }], isFree: false, ...more,
  })
  const demo = (id: string, name: string, system: string, size: number) =>
    file(id, name, [system], size, { kind: 'EXTRA', parts: [{ id, size: size * mega }], isFree: true, version: '1.93.1' })
  expect(await filesOf('rings-of-saturn')).toEqual([
    file('n1', 'dv-rings-of-saturn-linux.zip', ['LINUX'], 840, { version: '1.93.1' }),
    file('n2', 'DLC: Tales from the Rings', [], 269, {}),
    file('n3', 'Delta V - Original Soundtrack (flac).zip', [], 670, { kind: 'EXTRA' }),
    demo('1132344', 'dv-rings-of-saturn-demo-mac-demo.zip', 'MACOS', 849),
    demo('1132351', 'dv-rings-of-saturn-demo-windows-demo.zip', 'WINDOWS', 839),
  ])
})

test('a demo without the word in its name gets it, and is asked for by the name itch.io has', async () => {
  const files = await filesOf('rings-of-saturn', html => html
    .replace('data-upload_id="1132344"', '')
    .replaceAll('dv-rings-of-saturn-demo-mac-demo.zip', 'Demons (Mac)')
    .replaceAll('dv-rings-of-saturn-demo-windows-demo.zip', 'RingsDemo.zip'))
  expect(files.slice(2).map(({ name, kind }) => [name, kind])).toEqual([
    ['Delta V - Original Soundtrack (flac).zip', 'EXTRA'], ['Demons (Mac) (Demo)', 'EXTRA'], ['RingsDemo.zip', 'EXTRA'],
  ])
  expect(files.slice(3).map(({ parts }) => parts[0]!.id)).toEqual(['Demons (Mac)', '1132351'])
  // Where there is nothing to pay, the demo is what the page is for.
  expect((await filesOf('raji')).map(({ name, kind }) => [name, kind])).toEqual([['Raji Demo v11.zip', 'GAME']])
})

test('the names of extras, and nothing that runs on a system is one', async () => {
  const kinds = async (name: string, system = '') => (await filesOf('raji', html => html
    .replaceAll('Raji Demo v11.zip', name).replace('class="download_platforms">', `class="download_platforms">${system}`)))[0]!.kind
  const extras = ['Original Soundtrack', 'Raji_OST_MP3.zip', 'OST', 'Art Book', 'artbook.pdf', 'Raji manual', 'Wallpapers.zip']
  const others = ['Raji v11.zip', 'Ghosts', 'Lost.zip']
  expect(await Promise.all(extras.map(name => kinds(name)))).toEqual(extras.map(() => 'EXTRA'))
  expect(await Promise.all(others.map(name => kinds(name)))).toEqual(others.map(() => 'GAME'))
  expect(await kinds('Raji with Soundtrack.zip', '<span class="icon icon-windows8"></span>')).toBe('GAME')
})

test('a file of a free game is free, but for one with a price of its own and those of a game that is free for now', async () => {
  expect(await table(({ listing }) => listing!.files!.map(({ uri, isFree }) => [uri.split('/')[1], isFree]), [
    ['our-life'], ['funkin'], ['modern-interiors'], ['fear-assessment'],
  ])).toEqual([
    [['5829933', true], ['5829966', true], ['5830030', true]],
    [['n1', true], ['n2', true]],
    [['n1', true], ['n2', false], ['n3', false]],
    [['n1', false]],
  ])
})

test('sizes are read in every unit, and a file kept elsewhere has none', async () => {
  const size = async (written: string) => (await filesOf('raji', html => html.replace('2.8 GB', written)))[0]!
  expect((await size('2.8 GB')).size).toBe(Math.round(2.8 * 1024 ** 3))
  expect((await size('1,010 MB')).size).toBe(1010 * 1024 ** 2)
  expect((await size('48 kB')).size).toBe(48 * 1024)
  expect((await size('512 bytes')).size).toBe(512)
  expect((await size('2 floppies')).size).toBeUndefined()
  const elsewhere = await size('')
  expect([elsewhere.size, elsewhere.parts]).toEqual([undefined, [{ id: '2380023', size: undefined }]])
})

test('a file has the systems it runs on, and the day of its build', async () => {
  expect((await filesOf('our-life')).map(({ systems, updatedAt }) => [systems.join(' '), updatedAt]))
    .toEqual([['WINDOWS LINUX', '2023-06-23'], ['MACOS', '2023-06-23'], ['ANDROID', '2023-06-23']])
})

test('a game that plays in the browser plays in the frame made for other sites, also where a click has to start it', async () => {
  expect(await table(({ listing }) => listing!.webPlayer, [['funkin'], ['fear-assessment'], ['celeste']])).toEqual([
    { url: 'https://itch.io/embed-upload/16944508', width: 960, height: 540 },
    { url: 'https://itch.io/embed-upload/8991133', width: 640, height: 360 },
    undefined,
  ])
})
