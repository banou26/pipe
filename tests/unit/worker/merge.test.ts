import type { Row } from '../../../src/worker/clusters.ts'

import { expect, test } from 'vite-plus/test'

import { mergeRows } from '../../../src/worker/merge.ts'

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
  systems: ['WINDOWS', 'MACOS'], tags: ['platformer'], covers: [{ url: 'gog.png' }], summary: '', screenshots: [], stage: 'EARLY',
  listing: { url: 'https://www.gog.com/en/game/celeste', price: usd(4.99, 19.99), title: 'Celeste Deluxe' },
}
const gamesdb: Row = {
  uri: 'gamesdb:7', origin: 'gamesdb', isStore: false, title: 'Celeste (db)', releaseDate: '2018-01-25', summary: 'Help Madeline.',
  links: [{ name: 'Steam', url: 'steam' }], listing: { url: 'never shown' },
}

const owned = (row: Row): Row => ({ ...row, listing: { ...row.listing!, isOwned: true } })

test('the preferred source has the word on a field, and the next one where it says nothing', () => {
  const game = mergeRows([itch, gog, gamesdb], order, nobody)
  expect(game).toMatchObject({
    title: 'Celeste', developers: ['Maddy Makes Games'],
    summary: 'Help Madeline.', releaseDate: '2018-01-25', screenshots: [{ url: '1.png' }], stage: 'EARLY',
  })
})

test('a game of which one store sells an edition alone has the plain name that another one gives it', () => {
  const titleOf = (...titles: string[]) => mergeRows([gog, itch, gamesdb].map((row, index) => ({ ...row, title: titles[index]! })), order, nobody).title
  expect(titleOf('Fallout 4: Game of the Year Edition', 'FALLOUT 4', 'Fallout')).toBe('FALLOUT 4')
  expect(titleOf('Fallout 4', 'Fallout 4: Game of the Year Edition', 'Fallout')).toBe('Fallout 4')
  // Shorter, and no plainer.
  expect(titleOf("Sid Meier's Civilization V", 'Civilization V: Complete', '')).toBe("Sid Meier's Civilization V")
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
})

test('of three stores the cheapest of one currency comes first, wherever a price in another one stands', () => {
  const at = (origin: string, amount: number, currency: string): Row =>
    ({ uri: `${origin}:1`, origin, isStore: true, title: 'Moon', listing: { url: '', price: { amount, fullAmount: amount, currency } } })
  const { listings } = mergeRows([at('gog', 19.99, 'EUR'), at('steam', 9.99, 'EUR'), at('itch', 15, 'USD')], ['gog', 'itch', 'steam'], nobody)
  expect(listings.map(({ origin }) => origin)).toEqual(['steam', 'gog', 'itch'])
})

test('a store that asks no price comes after one that does, and among such stores the order stays', () => {
  const origins = (...prices: (object | null | undefined)[]) =>
    mergeRows([gog, itch].map((row, index) => ({ ...row, listing: { ...row.listing!, price: prices[index] as undefined } })), order, nobody).listings.map(({ origin }) => origin)
  expect(origins(undefined, usd(9))).toEqual(['itch', 'gog'])
  expect(origins(null, usd(9))).toEqual(['itch', 'gog'])
  expect(origins(usd(9), undefined)).toEqual(['gog', 'itch'])
  expect(origins(undefined, null)).toEqual(['gog', 'itch'])
})

test('a game is out as soon as one store has it, whatever the first of them says', () => {
  const stage = (...stages: Row['stage'][]) => mergeRows([gog, itch, gamesdb].map((row, index) => ({ ...row, stage: stages[index] })), order, nobody).stage
  expect(stage('UPCOMING')).toBe('UPCOMING')
  expect(stage('UPCOMING', 'UPCOMING')).toBe('UPCOMING')
  expect(stage('UPCOMING', 'EARLY')).toBe('EARLY')
  expect(stage('EARLY', 'RELEASED')).toBe('EARLY')
  expect(stage(undefined, 'UPCOMING')).toBe('UPCOMING')
  expect(stage()).toBe('RELEASED')
})

test('a game is of the day it first came out, whatever editions the stores have', () => {
  const dayOf = (...rows: Partial<Row>[]) => mergeRows([gog, itch, gamesdb].map((row, index) => ({ ...row, stage: undefined, releaseDate: undefined, ...rows[index] })), order, nobody).releaseDate
  expect(dayOf({ releaseDate: '2026-02-24' }, { releaseDate: '2013-07-04' }, { releaseDate: '1997-01-31' })).toBe('1997-01-31')
  expect(dayOf({}, { releaseDate: '2013-07-04' })).toBe('2013-07-04')
  // A year alone says less than a day in it.
  expect(dayOf({ releaseDate: '2013' }, { releaseDate: '2013-07-04' }, { releaseDate: '2013-07-02' })).toBe('2013-07-02')
  expect(dayOf({ releaseDate: '2012' }, { releaseDate: '2013-07-04' })).toBe('2012')
  // The day that one store waits for is none of a game that another has.
  expect(dayOf({ stage: 'UPCOMING', releaseDate: '2027-03-01' }, { stage: 'RELEASED', releaseDate: '2027-04-02' })).toBe('2027-04-02')
  expect(dayOf({ stage: 'UPCOMING', releaseDate: '2027-03-01' }, { stage: 'RELEASED' })).toBeUndefined()
  expect(dayOf({ stage: 'UPCOMING', releaseDate: '2027-03-01' }, { stage: 'UPCOMING', releaseDate: '2027-02' })).toBe('2027-03-01')
})

test('owned, followed and hidden hold for the whole game, whichever entry they were said of', () => {
  expect(mergeRows([itch, gog], order, nobody)).toMatchObject({ isOwned: false, isFollowed: false, isHidden: false })
  expect(mergeRows([itch, gog], order, { follows: new Set(), hides: new Set(['gog:1']) })).toMatchObject({ isHidden: true })
  expect(mergeRows([owned(itch), gog], order, { follows: new Set(['gog:1']), hides: new Set() })).toMatchObject({ isOwned: true, isFollowed: true, isHidden: false })
})

test('who hid one of two entries they own keeps the other once both are one game, and an entry that nobody owns brings no game back', () => {
  const isHidden = (rows: Row[], ...hides: string[]) => mergeRows(rows, order, { follows: new Set(), hides: new Set(hides) }).isHidden
  expect(isHidden([owned(itch), owned(gog)], 'itch:maddy.celeste')).toBe(false)
  expect(isHidden([owned(itch), owned(gog)], 'itch:maddy.celeste', 'gog:1')).toBe(true)
  expect(isHidden([owned(itch), gog, gamesdb], 'itch:maddy.celeste')).toBe(true)
  expect(mergeRows([owned(itch), gog], order, { follows: new Set(['gog:1']), hides: new Set(['itch:maddy.celeste']) }).isHidden).toBe(false)
})

test('a lone entry that says little still makes a game', () => {
  const game = mergeRows([{ uri: 'itch:a.b', origin: 'itch', isStore: true, title: 'B' }], order, nobody)
  expect(game).toMatchObject({ uri: 'itch:a.b', kind: 'GAME', developers: [], covers: [], listings: [], systems: [], stage: 'RELEASED' })
})

test('a game goes by the first store entry that came, which a later entry never changes', () => {
  const uris = (...rows: Row[]) => mergeRows(rows, order, nobody).uri
  expect(uris(itch, gog)).toBe('itch:maddy.celeste')
  expect(uris(gamesdb, gog, itch)).toBe('gog:1')
  expect(uris(gamesdb)).toBe('gamesdb:7')
})
