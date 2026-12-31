import type { Row } from '../../../src/worker/clusters.ts'

import { expect, test } from 'vite-plus/test'

import { entryUris, gameUri, mergeRows } from '../../../src/worker/merge.ts'

const nobody = { follows: new Set<string>(), hides: new Set<string>() }
const order = ['gog', 'gamesdb', 'itch']
const usd = (amount: number, fullAmount = amount) => ({ amount, fullAmount, currency: 'USD' })

const itch: Row = {
  uri: 'itch:maddy.celeste', origin: 'itch', isStore: true, title: 'CELESTE', ids: ['itch:maddy.celeste', 'itch-id:216996'],
  developers: ['maddy'], systems: ['WINDOWS', 'LINUX'], tags: ['Platformer', 'mountain'], covers: [{ url: 'itch.png' }],
  summary: 'Climb.', screenshots: [{ url: '1.png' }], links: [{ name: 'Steam', url: 'steam-from-itch' }],
  listing: { url: 'https://maddy.itch.io/celeste', price: usd(19.99) },
}
const gog: Row = {
  uri: 'gog:1', origin: 'gog', isStore: true, title: 'Celeste', developers: ['Maddy Makes Games'],
  systems: ['WINDOWS', 'MACOS'], tags: ['platformer'], covers: [{ url: 'gog.png' }], summary: '', screenshots: [], isUnfinished: false,
  listing: { url: 'https://www.gog.com/en/game/celeste', price: usd(4.99, 19.99), title: 'Celeste Deluxe' },
}
const gamesdb: Row = {
  uri: 'gamesdb:7', origin: 'gamesdb', isStore: false, title: 'Celeste (db)', releaseDate: '2018-01-25', summary: 'Help Madeline.',
  links: [{ name: 'Steam', url: 'steam' }], listing: { url: 'never shown' },
}

test('the preferred source has the word on a field, and the next one where it says nothing', () => {
  const game = mergeRows([itch, gog, gamesdb], order, nobody)
  expect(game).toMatchObject({
    _id: 'itch:maddy.celeste', uri: 'ag:(gamesdb:7,gog:1,itch:maddy.celeste)', title: 'Celeste', developers: ['Maddy Makes Games'],
    summary: 'Help Madeline.', releaseDate: '2018-01-25', screenshots: [{ url: '1.png' }], isUnfinished: false,
  })
})

test('what adds up is added up, each thing once', () => {
  const game = mergeRows([itch, gog, gamesdb], order, nobody)
  expect(game.ids).toEqual(['gog:1', 'gamesdb:7', 'itch:maddy.celeste', 'itch-id:216996'])
  expect(game.systems).toEqual(['WINDOWS', 'MACOS', 'LINUX'])
  expect(game.tags).toEqual(['platformer', 'mountain'])
  expect(game.covers).toEqual([{ url: 'gog.png' }, { url: 'itch.png' }])
  expect(game.links).toEqual([{ name: 'Steam', url: 'steam' }])
})

test('each store has its listing, filled in from its entry, and a place that sells nothing has none', () => {
  const { listings } = mergeRows([itch, gog, gamesdb], order, nobody)
  expect(listings).toEqual([
    { uri: 'gog:1', origin: 'gog', url: 'https://www.gog.com/en/game/celeste', title: 'Celeste Deluxe', price: usd(4.99, 19.99), systems: ['WINDOWS', 'MACOS'], files: [], isOwned: false },
    { uri: 'itch:maddy.celeste', origin: 'itch', url: 'https://maddy.itch.io/celeste', title: 'CELESTE', price: usd(19.99), systems: ['WINDOWS', 'LINUX'], files: [], isOwned: false },
  ])
})

test('the best offer comes first: owned, then cheapest, and two currencies are never compared', () => {
  const origins = (one: object, other: object) =>
    mergeRows([{ ...gog, listing: { ...gog.listing!, ...one } }, { ...itch, listing: { ...itch.listing!, ...other } }], order, nobody).listings.map(({ origin }) => origin)
  expect(origins({}, { price: usd(1) })).toEqual(['itch', 'gog'])
  expect(origins({ isOwned: true }, { price: usd(0) })).toEqual(['gog', 'itch'])
  expect(origins({}, { price: { ...usd(1), currency: 'EUR' } })).toEqual(['gog', 'itch'])
  expect(origins({}, { price: { ...usd(0), currency: 'EUR' } })).toEqual(['itch', 'gog'])
  expect(origins({}, { price: undefined })).toEqual(['gog', 'itch'])
})

test('owned, followed and hidden hold for the whole game, whichever entry they were said of', () => {
  expect(mergeRows([itch, gog], order, nobody)).toMatchObject({ isOwned: false, isFollowed: false, isHidden: false })
  expect(mergeRows([{ ...itch, listing: { ...itch.listing!, isOwned: true } }, gog], order, { follows: new Set(['gog:1']), hides: new Set(['itch:maddy.celeste']) }))
    .toMatchObject({ isOwned: true, isFollowed: true, isHidden: true })
})

test('a lone entry that says little still makes a game', () => {
  const game = mergeRows([{ uri: 'itch:a.b', origin: 'itch', isStore: true, title: 'B' }], order, nobody)
  expect(game).toMatchObject({ uri: 'itch:a.b', kind: 'GAME', developers: [], covers: [], listings: [], systems: [], isUnfinished: false })
})

test('a uri names its entries, in one form whatever their order', () => {
  expect(gameUri(['itch:a.b', 'gog:1'])).toBe('ag:(gog:1,itch:a.b)')
  expect(gameUri(['gog:1'])).toBe('gog:1')
  expect(entryUris('ag:(gog:1,itch:a.b)')).toEqual(['gog:1', 'itch:a.b'])
  expect(entryUris('gog:1')).toEqual(['gog:1'])
})
