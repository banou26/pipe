import type { Card, FullGame } from '../../../src/page/games.ts'

import { expect, test } from 'vite-plus/test'

import { actionOf, beginning, factOf, matching, ownSystem, SORTS, whenOf, wideCover } from '../../../src/page/games.ts'

type Listing = FullGame['listings'][number]
type File = Listing['files'][number]

const usd = (amount: number, fullAmount = amount) => ({ amount, fullAmount, currency: 'USD' })
const file = (name: string, systems: File['systems'], more: Partial<File> = {}): File =>
  ({ uri: `gog:1/${name}`, name, kind: 'GAME', systems, parts: [{ id: name }], isFree: false, ...more })
const listing = (more: Partial<Listing> = {}): Listing =>
  ({ uri: 'gog:1', origin: 'gog', url: 'https://gog.test/1', title: 'Moon', systems: [], files: [], isOwned: false, ...more })
const card = (more: Partial<FullGame> = {}) =>
  ({ uri: 'gog:1', title: 'Moon', kind: 'GAME', stage: 'RELEASED', isOwned: false, covers: [], listings: [listing()], ...more }) as FullGame

test('the cover that loses least in a wide place is shown, a sharp one before a small one', () => {
  const upright = { url: 'https://a.test/upright', width: 600, height: 900 }
  const wide = { url: 'https://a.test/wide', width: 460, height: 215 }
  const large = { url: 'https://a.test/large', width: 1080, height: 500 }
  const still = { url: 'https://a.test/still', width: 315, height: 250 }
  expect(wideCover([upright, wide])).toBe(wide)
  expect(wideCover([upright, wide, large, still])).toBe(still)
  expect(wideCover([upright, wide, large, still], 640)).toBe(large)
  expect(wideCover([upright, still], 640)).toBe(still)
  expect(wideCover([{ url: 'https://a.test/unknown' }, upright])).toBe(upright)
  expect(wideCover([])).toBeUndefined()
})

test('a card says one thing: owned, a demo, the price of the best offer, or that it is still to come', () => {
  expect(factOf(card({ isOwned: true, listings: [listing({ price: usd(5) })] }))).toEqual({ text: 'Owned' })
  expect(factOf(card({ kind: 'DEMO', listings: [listing({ price: usd(0) })] }))).toEqual({ text: 'Demo' })
  expect(factOf(card({ listings: [listing(), listing({ price: usd(5, 20) }), listing({ price: usd(9) })] }))).toEqual({ text: '$5', before: '$20' })
  expect(factOf(card({ stage: 'UPCOMING', listings: [listing({ price: usd(0) })] }))).toEqual({ text: 'Free', before: undefined })
  expect(factOf(card({ stage: 'UPCOMING' }))).toEqual({ text: 'Coming soon' })
  expect(factOf(card())).toBeUndefined()
})

test('a game to come has its day while that is ahead, and a game that is out its year', () => {
  const upcoming = (releaseDate?: string) => whenOf({ stage: 'UPCOMING', releaseDate }, '2027-01-15T10:00:00.000Z')
  expect(['2027-01-15', '2027-02-01', '2027-01', '2027', '2028'].map(upcoming))
    .toEqual(['Coming Jan 15, 2027', 'Coming Feb 1, 2027', 'Coming January 2027', 'Coming 2027', 'Coming 2028'])
  expect(['2027-01-14', '2026-12', '2026', undefined].map(upcoming)).toEqual(Array(4).fill('Coming soon'))
  expect(whenOf({ stage: 'UPCOMING', releaseDate: '2023-10-18' })).toBe('Coming soon')
  expect(whenOf({ stage: 'RELEASED', releaseDate: '2018-01-25' })).toBe('2018')
  expect(whenOf({ stage: 'EARLY', releaseDate: '2018' })).toBe('2018, Early access')
  expect(whenOf({ stage: 'RELEASED' })).toBe('')
})

test('the big button plays what plays here, before it starts a store, downloads or sells', () => {
  const player = { url: 'https://play.test' }
  const windows = file('windows', ['WINDOWS'])
  const linux = file('linux', ['LINUX'])
  const does = (listings: Listing[], stage: FullGame['stage'] = 'RELEASED') => {
    const action = actionOf({ listings, stage }, 'LINUX')
    return action && [action.label, action.does === 'open' ? action.href : action.does === 'download' ? action.file.name : action.player.url]
  }
  const steam = (more: Partial<Listing>) => listing({ url: 'https://steam.test/1', launcher: 'steam://run/1', ...more })

  expect(does([listing({ isOwned: true, files: [linux] }), listing({ webPlayer: player })])).toEqual(['Play', 'https://play.test'])
  expect(does([listing({ price: usd(1) }), steam({ isOwned: true })])).toEqual(['Play', 'steam://run/1'])
  expect(does([steam({ price: usd(0) })])).toEqual(['Play', 'steam://run/1'])
  expect(does([steam({ price: usd(5) })])).toEqual(['Buy', 'https://steam.test/1'])
  expect(does([listing({ isOwned: true, files: [windows, linux] })])).toEqual(['Download', 'linux'])
  expect(does([listing({ isOwned: true, files: [windows] })])).toEqual(['Download for Windows', 'windows'])
  expect(does([listing({ price: usd(0), files: [{ ...windows, isFree: true }] })])).toEqual(['Download for Windows', 'windows'])
  expect(does([listing({ isOwned: true, files: [file('any', [])] })])).toEqual(['Download', 'any'])
})

test('a file somebody cannot have, a patch or one without parts is never the game', () => {
  const label = (files: File[], isOwned: boolean) => actionOf({ listings: [listing({ files, isOwned, price: usd(0) })], stage: 'RELEASED' }, 'LINUX')?.label
  expect(label([file('linux', ['LINUX'])], false)).toBe('Get')
  expect(label([file('patch', ['LINUX'], { kind: 'PATCH' }), file('empty', ['LINUX'], { parts: [] })], true)).toBe('Open')
})

test('a store page is opened for what it is for, and a game nobody can have has no button', () => {
  const label = (stage: FullGame['stage'], more: Partial<Listing>) => actionOf({ listings: [listing(more)], stage }, 'LINUX')?.label
  expect(label('RELEASED', { price: usd(5) })).toBe('Buy')
  expect(label('RELEASED', { price: usd(0) })).toBe('Get')
  expect(label('RELEASED', { price: usd(5), isOwned: true })).toBe('Open')
  expect(label('RELEASED', {})).toBe('Open')
  expect(label('UPCOMING', { price: usd(5) })).toBe('Buy')
  expect(label('UPCOMING', {})).toBeUndefined()
  expect(actionOf({ listings: [], stage: 'RELEASED' }, 'LINUX')).toBeUndefined()
})

test('in a frame, which starts no program, the page of the store stands in for it', () => {
  const steam = listing({ launcher: 'steam://run/1', url: 'https://steam.test/1', isOwned: true })
  expect(actionOf({ listings: [steam], stage: 'RELEASED' }, 'LINUX')).toMatchObject({ label: 'Play', href: 'steam://run/1' })
  expect(actionOf({ listings: [steam], stage: 'RELEASED' }, 'LINUX', true)).toMatchObject({ label: 'Open', href: 'https://steam.test/1' })
})

test('the computer is told by its browser, and a phone that runs nothing of a store is none', () => {
  expect([
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mozilla/5.0 (X11; Linux x86_64)', 'Mozilla/5.0 (Linux; Android 10; K)',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)',
  ].map(userAgent => ownSystem({ userAgent }))).toEqual(['WINDOWS', 'MACOS', 'LINUX', 'ANDROID', undefined])
})

test('a library reads as people file it: no article first, numbers by their size', () => {
  const sorted = (sort: keyof typeof SORTS, games: Partial<FullGame>[]) => games.map(card).sort(SORTS[sort].compare).map(({ title }) => title)
  expect(sorted('title', ['Zork', 'The Witcher 10', 'The Witcher 2', 'A Short Hike', 'abzu', 'Anno'].map(title => ({ title }))))
    .toEqual(['abzu', 'Anno', 'A Short Hike', 'The Witcher 2', 'The Witcher 10', 'Zork'])
  expect(sorted('newest', [{ title: 'Old', releaseDate: '1998-01-01' }, { title: 'Unknown' }, { title: 'New', releaseDate: '2026-01-01' }])).toEqual(['New', 'Old', 'Unknown'])
})

test('own games are found by their words however they are written', () => {
  const games: Card[] = ['Pokémon: Red', 'Half-Life 2', 'Moon'].map(title => card({ title }))
  const found = (search: string) => matching(games, search).map(({ title }) => title)
  expect(found('pokemon red')).toEqual(['Pokémon: Red'])
  expect(found('half life')).toEqual(['Half-Life 2'])
  expect(found('2 half')).toEqual(['Half-Life 2'])
  for (const search of ['moons', 'half moon', ' ', '\ud83d\udc1f']) expect(found(search), search).toEqual([])
})

test('a description begins with what one reads first', () => {
  const long = { paragraph: 'x'.repeat(400) }
  expect(beginning([{ heading: 'Story' }, long, long, long])).toHaveLength(3)
  expect(beginning([{ image: 'https://a.test/1.png' }, long])).toHaveLength(1)
  expect(beginning([{ items: ['x'.repeat(300), 'x'.repeat(300)] }, long])).toHaveLength(1)
  expect(beginning([long])).toEqual([long])
})
