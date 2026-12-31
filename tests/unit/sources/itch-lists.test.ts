import type { GamePageQuestion } from '../../../src/sources/types.ts'

import { expect, test } from 'vite-plus/test'

import { GENRES } from '../../../src/sources/genres.ts'
import { itch } from '../../../src/sources/itch/index.ts'
import { checked, fakeContext, saved } from './itch-context.ts'

const FREE = { amount: 0, fullAmount: 0, currency: 'USD' }
const picture = (path: string) => ({ url: `https://img.itch.zone/${path}`, width: 315, height: 250 })

/** The address that a question asks, and its answer. */
const ask = async (question: Partial<GamePageQuestion>, shelf: string, answer: string | number = saved('shelf.xml')) => {
  const { context, addresses } = fakeContext({ [`fetch itch.io/${shelf}.xml`]: answer })
  return { answer: await itch.gamePage!({ page: 1, ...question }, context), addresses }
}

const found = async (page = saved('search.html')) =>
  (await itch.gamePage!({ page: 1, search: 'any' }, fakeContext({ 'own itch.io/search': page }).context))!.games

test('each question asks one shelf, its parts in the only order that itch.io does not redirect', async () => {
  const shelves: [Partial<GamePageQuestion>, string][] = [
    [{}, 'games'],
    [{ sort: 'POPULAR' }, 'games'],
    [{ sort: 'TOP_SELLERS' }, 'games/top-sellers'],
    [{ sort: 'NEW' }, 'games/new-and-popular'],
    [{ sort: 'TOP_RATED' }, 'games/top-rated'],
    [{ price: 'FREE' }, 'games/free'],
    [{ price: 'ON_SALE' }, 'games/on-sale'],
    [{ system: 'WINDOWS' }, 'games/platform-windows'],
    [{ system: 'MACOS' }, 'games/platform-osx'],
    [{ system: 'LINUX' }, 'games/platform-linux'],
    [{ system: 'ANDROID' }, 'games/platform-android'],
    [{ system: 'WEB' }, 'games/platform-web'],
    [{ sort: 'TOP_RATED', price: 'FREE', genre: 'rpg', system: 'LINUX' }, 'games/top-rated/free/genre-rpg/platform-linux'],
    [{ sort: 'TOP_SELLERS', price: 'ON_SALE', genre: 'survival', system: 'WEB' }, 'games/top-sellers/on-sale/platform-web/tag-survival'],
  ]
  for (const [question, shelf] of shelves) {
    expect((await ask({ ...question, page: 3 }, shelf)).addresses()).toEqual([`https://itch.io/${shelf}.xml?page=3`])
  }
})

test('on sale is what costs less than before, and not what a sale of something else goes along with', async () => {
  const { games } = (await ask({ price: 'ON_SALE' }, 'games/on-sale')).answer!
  expect(games.map(({ title }) => title)).toEqual(['A Love Like Broken Glass', 'RagBox', 'Repugnant Bounty', 'Fear Assessment', 'PilotError26 [EarlyAccess]'])
})

test('six of the genres are tags at itch.io, which has no shelf for them under the other word', async () => {
  const { context, addresses } = fakeContext(Object.fromEntries(GENRES.flatMap(({ id }) =>
    ['genre', 'tag'].map(word => [`fetch itch.io/games/${word}-${id}.xml`, saved('shelf.xml')]))))
  for (const { id } of GENRES) await itch.gamePage!({ page: 1, genre: id }, context)
  const parts = addresses().map(address => /games\/(.+)\.xml/.exec(address)![1]!)
  expect(parts).toHaveLength(GENRES.length)
  expect(parts.filter(part => part.startsWith('tag-')))
    .toEqual(['tag-card-game', 'tag-educational', 'tag-fighting', 'tag-horror', 'tag-racing', 'tag-survival'])
})

test('an entry of a shelf gives all that it tells, and not the day it was put there as its release', async () => {
  const { games } = (await ask({}, 'games')).answer!
  expect(games).toHaveLength(9)
  expect(games[0]).toStrictEqual({
    uri: 'itch:garula.the-freak-circus',
    title: 'The Freak Circus',
    kind: 'GAME',
    developers: ['garula'],
    summary: 'A circus & what it hides',
    covers: [picture('aW1nLzIxNjQxODI1LnBuZw==/315x250%23c/LC5bpl.png')],
    systems: ['WINDOWS', 'MACOS', 'LINUX', 'ANDROID', 'WEB'],
    genres: ['Visual Novel'],
    listing: { url: 'https://garula.itch.io/the-freak-circus', addedAt: '2025-06-10', price: FREE },
  })
  checked(games)
})

test('a price on a shelf has its currency, and while a sale runs its full amount and last day', async () => {
  const { games } = (await ask({}, 'games')).answer!
  const saleEnds = '2027-01-05'
  expect(games.map(({ title, listing }) => [title, listing!.price])).toStrictEqual([
    ['The Freak Circus', FREE],
    ['A Love Like Broken Glass', { amount: 1.99, fullAmount: 4.99, currency: 'USD', saleEnds }],
    ['RagBox', { amount: 5.4, fullAmount: 6, currency: 'EUR', saleEnds }],
    ['Repugnant Bounty', { amount: 2.5, fullAmount: 5, currency: 'CAD', saleEnds }],
    ['Fear Assessment', { amount: 0, fullAmount: 1, currency: 'USD', saleEnds }],
    // A sale of 50 percent on nothing.
    ['A Date with Death', FREE],
    ['PilotError26 [EarlyAccess]', { amount: 2.99, fullAmount: 3.99, currency: 'USD', saleEnds }],
    ['The Choicer Voicer', { amount: 5, fullAmount: 5, currency: 'USD' }],
    ['Our Life: Beginnings & Always', FREE],
  ])
})

test('the brackets behind a title tell genre and systems, and those inside it stay', async () => {
  const { games } = (await ask({}, 'games')).answer!
  expect(games.map(({ title, genres, systems }) => [title, genres, systems!.join(' ')])).toEqual([
    ['The Freak Circus', ['Visual Novel'], 'WINDOWS MACOS LINUX ANDROID WEB'],
    ['A Love Like Broken Glass', ['Visual Novel'], 'WINDOWS MACOS LINUX ANDROID'],
    ['RagBox', ['Simulation'], 'WINDOWS ANDROID'],
    ['Repugnant Bounty', ['Action'], ''],
    ['Fear Assessment', ['Simulation'], 'WINDOWS MACOS LINUX WEB'],
    ['A Date with Death', ['Visual Novel'], 'WINDOWS MACOS LINUX'],
    ['PilotError26 [EarlyAccess]', ['Simulation'], 'WINDOWS'],
    // Its genre is "Other".
    ['The Choicer Voicer', undefined, 'WINDOWS LINUX'],
    ['Our Life: Beginnings & Always', ['Visual Novel'], 'WINDOWS MACOS LINUX ANDROID'],
  ])
})

test('a free game is a demo when its title says so, on a shelf and in a search', async () => {
  const kinds = async (title: string, name: string) => {
    const [feed, page] = [saved('shelf.xml'), saved('search.html')].map(answer => answer.replaceAll(title, name))
    const { games } = (await ask({}, 'games', feed)).answer!
    return [...games, ...await found(page)].filter(game => game.title === name).map(({ kind }) => kind)
  }
  expect(await kinds('The Freak Circus', 'The Freak Circus [DEMO]')).toEqual(['DEMO'])
  expect(await kinds('Celeste 64: Fragments of the Mountain', 'Celeste 64 (Demo)')).toEqual(['DEMO'])
  expect(await kinds('A Date with Death', 'A Date with a Demon')).toEqual(['GAME', 'GAME'])
  expect(await kinds('A Love Like Broken Glass', 'Broken Demo')).toEqual(['GAME', 'GAME'])
})

test('what an entry leaves empty is left out, and a cover that moves has no size', async () => {
  const { games } = (await ask({}, 'games')).answer!
  expect(games.find(({ uri }) => uri === 'itch:net-official.pe26')!.summary).toBeUndefined()
  expect(games.find(({ uri }) => uri === 'itch:alexander-wiseman.fear-assessment')!.covers)
    .toStrictEqual([{ url: 'https://img.itch.zone/aW1nLzIxMTk0MDU2LmdpZg==/original/eFLzVJ.gif' }])
})

test('one odd entry of a shelf costs what it lacks, and never the others', async () => {
  const [first, ...others] = (await ask({}, 'games')).answer!.games
  const change = async (part: RegExp) => (await ask({}, 'games', saved('shelf.xml').replace(part, ''))).answer!.games
  // Genre and systems stand in this title alone, but for the browser.
  expect(await change(/<title>The Freak Circus.*?<\/title>/)).toStrictEqual([{ ...first, genres: undefined, systems: ['WEB'] }, ...others])
  expect(await change(/<price>.*?<\/price>/)).toStrictEqual([{ ...first, listing: { ...first!.listing, price: undefined } }, ...others])
  for (const part of [/<plainTitle>.*?<\/plainTitle>/, /<link>https:\/\/garula.*?<\/link>/]) expect(await change(part)).toStrictEqual(others)
})

test('a full page has another behind it, up to the last that itch.io gives', async () => {
  const [entry] = /<item>[\s\S]*?<\/item>/.exec(saved('shelf.xml'))!
  const feed = (count: number) => `<rss><channel>${entry.repeat(count)}</channel></rss>`
  for (const [page, count, hasMore] of [[1, 36, true], [1, 35, false], [199, 36, true], [200, 36, false]] as const) {
    const { answer } = await ask({ page }, 'games', feed(count))
    expect([page, answer!.games.length, answer!.hasMore]).toEqual([page, count, hasMore])
  }
  const { answer, addresses } = await ask({ page: 201 }, 'games', feed(36))
  expect(answer).toEqual({ games: [], hasMore: false })
  expect(addresses()).toEqual([])
})

test('a shelf that itch.io does not have is empty, and one it cannot give now is an error', async () => {
  expect((await ask({}, 'games', 404)).answer).toEqual({ games: [], hasMore: false })
  await expect(ask({}, 'games', 503)).rejects.toThrow('itch.io answered 503')
})

test('a search asks once for games alone, over the own connection of the person', async () => {
  const { context, addresses } = fakeContext({ 'own itch.io/search': saved('search.html') })
  const answer = (await itch.gamePage!({ page: 1, search: 'love & glass' }, context))!
  expect(addresses()).toEqual(['https://itch.io/search?q=love+%26+glass&facets=c.1'])
  expect([answer.games.length, answer.hasMore]).toEqual([8, false])
  // Its second page would give the same games again.
  expect(await itch.gamePage!({ page: 2, search: 'love & glass' }, context)).toBeNull()
  expect(addresses()).toHaveLength(1)
})

test('a game that a search finds comes with all that its card tells', async () => {
  const games = await found()
  expect(games[0]).toStrictEqual({
    uri: 'itch:maddymakesgamesinc.celeste',
    ids: ['itch:maddymakesgamesinc.celeste', 'itch-id:216996'],
    title: 'Celeste',
    kind: 'GAME',
    developers: ['Maddy Makes Games'],
    summary: 'Climb a mountain.',
    covers: [picture('aW1hZ2UvMjE2OTk2LzEwMjQyNTUucG5n/315x250%23c/BFXDdz.png')],
    systems: ['WINDOWS', 'MACOS', 'LINUX'],
    genres: ['Platformer'],
    listing: {
      url: 'https://maddymakesgamesinc.itch.io/celeste',
      price: { amount: 19.99, fullAmount: 19.99, currency: 'USD' },
      rating: { score: 97.8, count: 2720 },
    },
  })
  expect(games.find(({ title }) => title === 'Glory Hunters')!.systems).toEqual(['WEB'])
  expect(games.find(({ title }) => title === 'RagBox')!.listing!.rating).toBeUndefined()
  checked(games)
})

test('one odd card costs what it lacks, and never the others', async () => {
  const [first, ...others] = await found()
  const change = (part: string | RegExp, to = '') => found(saved('search.html').replace(part, to))
  expect(await change('data-game_id="216996"')).toStrictEqual([{ ...first, ids: ['itch:maddymakesgamesinc.celeste'] }, ...others])
  expect(await change('href="https://maddymakesgamesinc.itch.io/celeste">Celeste<', '>Celeste<')).toStrictEqual(others)
  expect(await change('>Celeste<', '><')).toStrictEqual(others)
  // Behind the name of a maker that itch.io knows stands a sign with a title of its own.
  const sign = '<svg><title>Verified Account</title></svg>'
  expect(await change('>Maddy Makes Games</a>', `>Maddy Makes Games</a>${sign}`)).toStrictEqual([first, ...others])
})

test('the full price behind a percentage is found where it can be, and no price is not free', async () => {
  const prices = async (page?: string) =>
    (await found(page)).map(({ title, listing: { price } = {} }) => [title, price && [price.amount, price.fullAmount, price.currency]])
  expect(await prices()).toEqual([
    ['Celeste', [19.99, 19.99, 'USD']],
    ['Celeste 64: Fragments of the Mountain', undefined],
    ['A Love Like Broken Glass', [1.99, 4.99, 'USD']],
    // 4.96 less 20 percent is 3.96 as well.
    ['Night of the Nun... aka Nun Massacre', [3.96, 4.95, 'USD']],
    ['RagBox', [5.4, 6, 'EUR']],
    // It says "In bundle" where the percentage would stand.
    ['Glory Hunters', [2.25, 2.25, 'USD']],
    // Free for now, from a price that nothing tells.
    ['Fear Assessment', undefined],
    ['A Date with Death', undefined],
  ])
  expect((await prices(saved('search.html').replace('>$19.99<', '>$6.66<')))[0]).toEqual(['Celeste', [6.66, 6.66, 'USD']])
  expect((await prices(saved('search.html').replace('>$1.99<', '>$1,333<')))[2]).toEqual(['A Love Like Broken Glass', [1333, 3332.5, 'USD']])
  // Of $5.00 to $5.04 all cost a dollar at 80 percent off, and of $12.49 and $12.50 the first alone costs $10.61 at 15.
  const sale = async (now: string, percent: string) =>
    (await prices(saved('search.html').replace('>$1.99<', `>${now}<`).replace('>-60%<', `>${percent}<`)))[2]![1]
  expect([await sale('$1.00', '-80%'), await sale('$10.61', '-15%')]).toEqual([[1, 5, 'USD'], [10.61, 12.49, 'USD']])
})
