import type { Row } from '../../../src/worker/clusters.ts'

import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { clusterRows } from '../../../src/worker/clusters.ts'
import { isOwn, sameById, sameByName, titleKey } from '../../../src/worker/identity.ts'
import { readKnownIds, withKnownIds } from '../../../src/worker/known-ids.ts'

type Side = { uri: string, title: string, makers: string[], free: boolean | null, ids: string[], year?: number, kind?: Row['kind'], stage?: Row['stage'] }
type Label = 'same' | 'different' | 'page-only'

const file = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const knownIds = readKnownIds(file('../../../src/worker/known-ids.tsv'))
const rowOf = ({ makers, free, year, ...side }: Side): Row => withKnownIds({
  ...side,
  origin: side.uri.split(':')[0]!,
  isStore: true,
  developers: makers,
  ...year && { releaseDate: `${year}-06-01` },
  listing: { url: '', ...free !== null && { price: { amount: free ? 0 : 5, fullAmount: free ? 0 : 5, currency: 'USD' } } },
}, knownIds)
const isOneGame = (rows: Row[]) => clusterRows(rows).length === 1
/**
 * Entries labelled by hand, by outside witnesses and by their pages, `page-only` being a page without the game: first those of
 * itch.io and GOG, then those of Steam with either, most of them different games of one title.
 */
const [among, withSteam] = ['identity-pairs', 'identity-pairs-steam'].map(name => (JSON.parse(file(`../../fixtures/${name}.json`)) as [string, Label, Side, Side][])
  .map(([, label, ...sides]) => ({ isOne: label === 'same', title: sides[0].title, sides, isMerged: isOneGame(sides.map(rowOf)) }))) as [Pair[], Pair[]]
type Pair = { isOne: boolean, title: string, sides: [Side, Side], isMerged: boolean }

test.each([['itch.io and GOG', among, 384], ['Steam and either', withSteam, 376]] as const)('no two games of %s are merged', (_, pairs, count) => {
  const different = pairs.filter(({ isOne }) => !isOne)
  expect(different).toHaveLength(count)
  expect(different.filter(({ isMerged }) => isMerged)).toEqual([])
})

test.each([['itch.io and GOG', among, 228, 211], ['Steam and either', withSteam, 360, 358]] as const)('of the games that %s both have nearly all are found', (_, pairs, count, found) => {
  const same = pairs.filter(({ isOne }) => isOne)
  expect(same).toHaveLength(count)
  expect(same.filter(({ isMerged }) => isMerged).length).toBeGreaterThanOrEqual(found)
})

test('a search at itch.io tells no price of a free page, and merges it with no paid game either', () => {
  const inSearch = (side: Side): Row => ({ ...rowOf(side), ...side.free && side.uri.startsWith('itch:') && { listing: { url: '' } } })
  expect(among.filter(({ isOne, sides }) => !isOne && isOneGame(sides.map(inSearch))).map(({ title }) => title)).toEqual([])
})

test('of the games somebody bought at two stores nearly all are found, though a list of purchases tells no price', () => {
  const inLibrary = (side: Side): Row => ({ ...rowOf(side), listing: { url: '', isOwned: true } })
  const bought = [...among, ...withSteam].filter(({ isOne, sides }) => isOne && sides.every(({ free }) => free === false))
  expect(bought).toHaveLength(437)
  expect(bought.filter(({ sides }) => isOneGame(sides.map(inLibrary))).length).toBeGreaterThanOrEqual(421)
})

test('an id is a store\'s own by the whole name before its number', () => {
  expect(['itch:a.moon', 'itch-id:7', 'itchy:7', 'steam:7'].map(id => isOwn({ origin: 'itch' }, id))).toEqual([true, true, false, false])
})

test('titles agree over case, signs, accents, numerals and a leading article, and over nothing else', () => {
  const same = [
    ['Celeste', 'CELESTE'], ['Caesar™ 3', 'Caesar III'], ['Pokémon', 'POKEMON'], ['The Witness', 'Witness'], ['Alphadia I & II', 'Alphadia I and 2'],
    ['Half-Life', 'Half Life'], ['Moon Light', 'Moonlight'], ['\u200bOur Life', 'Our Life'],
  ]
  for (const [one, other] of same) expect(titleKey(one!), `${one} and ${other}`).toBe(titleKey(other!))
  const different = [
    ['Freedom Planet', 'Freedom Planet 2'], ['Moon Deluxe', 'Moon Deluxe+'], ['Riven', 'Riven (1997)'], ['???', '!!!'], ['数独', '全卡'], ['Sudoku 数独', 'Sudoku 全卡'], ['ガ', 'カ'], ['Mega Man X', 'Mega Man 10'], ['The', ''],
  ]
  for (const [one, other] of different) expect(titleKey(one!), `${one} and ${other}`).not.toBe(titleKey(other!))
})

const row = (title: string, more: Partial<Row> = {}): Row =>
  ({ uri: 'gog:1', origin: 'gog', isStore: true, title, developers: ['Maker'], listing: { url: '', price: { amount: 5, fullAmount: 5, currency: 'USD' } }, ...more })
const priced = (amount: number, fullAmount = amount) => ({ listing: { url: '', price: { amount, fullAmount, currency: 'USD' } } })

// Of the 5,694 games that Wikidata knows at GOG and Steam, 218 had titles that no longer form explains. All but a few of the
// strangest 130 were one game: an edition or a year on one side alone, another numbering, or a name that one store never changed.
test('an id known of both joins whatever the titles are, but no other product of the game', () => {
  const same = [
    ['Night in the Woods', 'Night in the Woods: Weird Autumn Edition'], ['Riven', 'Riven (1997)'], ['Moon Light', 'Moonlight'],
    ['Thief 3: Deadly Shadows', 'Thief: Deadly Shadows'], ['Tomb Raider GOTY', 'Tomb Raider Game of the Year'], ['Backbone', 'Tails Noir'],
  ]
  for (const [one, other] of same) expect(sameById(row(one!), row(other!), 'gog:1'), other).toBe(true)
  for (const word of ['Demo', 'Prologue', 'Prototype', 'Alpha', 'Beta', 'Jam', 'Original Soundtrack', 'OST', 'Artbook', 'DLC', 'Mod', 'Patch', 'Fleet Pack', 'Bundle']) {
    expect(sameById(row('Moon'), row(`Moon (${word})`), 'gog:1'), word).toBe(false)
  }
  expect(sameById(row('Moon Demo'), row('Moon - Demo'), 'gog:1')).toBe(true)
  expect(sameById(row('Moon'), row('Sun', { origin: 'gamesdb', isStore: false }), 'gog:1')).toBe(true)
})

// Of 108 pages at itch.io that call themselves by another title than Steam does, the rule above would have joined 10 that this
// one leaves apart, and half of them were another game: Room 64 went under the name of The Room 4: Old Sins.
test('a page at itch.io needs a title that begins with the other as well', () => {
  const joins = (one: string, other: string) => sameById(row(one, { uri: 'itch:a.page', origin: 'itch', known: new Set(['gog:1']) }), row(other), 'gog:1')
  const same = [['Rota', 'ROTA: Bend Gravity'], ['Dead Finger Dice: A Billionaire Killing Game', 'Dead Finger Dice'], ['Cosmi-Cave', 'CosmiCave'], ['Riven', 'Riven (1997)']]
  for (const [one, other] of same) expect(joins(one!, other!), other).toBe(true)
  const different = [['Room 64', 'The Room 4: Old Sins'], ['The Curse of Eclipse', 'Eclipse Edge of Light'], ['Stacks:Village!', 'Stacks:Space!'], ['Moon', 'Moon 2'], ['Moon', 'Moon Demo']]
  for (const [one, other] of different) expect(joins(one!, other!), other).toBe(false)
})

// The four wrong merges of 38 on games the rules had never seen, all by the link to Steam on the page at itch.io.
test('an id that only one of them tells joins equal titles alone', () => {
  const table = readKnownIds('1\ta.known\tdonut-dodo\t7')
  const shop = (origin: string, id: string, title: string, ids: string[]) => withKnownIds(row(title, { uri: `${origin}:${id}`, origin, ids, developers: [] }), table)
  const games = (...rows: Row[]) => clusterRows(rows).length
  const gog = shop('gog', '1', 'Donut Dodo', ['gog-slug:donut-dodo'])
  const steam = shop('steam', '7', 'Donut Dodo', [])
  const linked = (title: string) => shop('itch', 'a.linked', title, ['steam:7'])
  expect(games(gog, steam)).toBe(1)
  expect(games(gog, steam, linked('Donut Dodo'))).toBe(1)
  expect(games(gog, steam, linked('Donut Dodo - RetroPie Edition'))).toBe(2)
  expect(games(gog, steam, shop('itch', 'a.known', 'Donut Dodo - Anniversary Edition', []))).toBe(1)
})

test('a place that only knows games joins no two entries, whatever else the table says', () => {
  const table = readKnownIds('1\ta.moon\tmoon\t7')
  const itch = withKnownIds(row('Moon', { uri: 'itch:a.moon', origin: 'itch', ids: ['itch-id:1'], ...priced(0) }), table)
  const gog = withKnownIds(row('Moon', { ids: ['gog-slug:moon'] }), table)
  const about = withKnownIds(row('Moon', { uri: 'gamesdb:itch.1', origin: 'gamesdb', isStore: false, ids: ['itch-id:1'], listing: undefined }), table)
  expect(clusterRows([itch, gog, about]).map(rows => rows.map(({ uri }) => uri))).toEqual([['itch:a.moon', 'gamesdb:itch.1'], ['gog:1']])
})

test('a free page and a paid product are never one, and a game on sale for nothing is still paid', () => {
  for (const same of [(...pair: [Row, Row]) => sameById(...pair, 'gog:1'), sameByName]) {
    expect(same(row('Moon'), row('Moon', priced(0)))).toBe(false)
    expect(same(row('Moon'), row('Moon', priced(0, 5)))).toBe(true)
    expect(same(row('Moon', priced(0)), row('Moon', priced(0)))).toBe(true)
  }
})

test('an entry without a price, such as of a game sold no more, needs an id that is sure of both, and is not joined to a free one', () => {
  const unknown = row('Moon', { listing: { url: '' } })
  const byId = (one: Row, other: Row) => sameById(one, other, 'gog:1')
  expect([row('Moon'), unknown, row('Moon', { listing: undefined })].map(other => [byId(unknown, other), sameByName(unknown, other)]))
    .toEqual([[true, false], [true, false], [true, false]])
  expect(byId(unknown, row('Moon', priced(0)))).toBe(false)
  expect(byId(unknown, row('Moon', { uri: 'steam:7', origin: 'steam', ids: ['gog:1'] }))).toBe(false)
})

test('a game to come has no price at either store, and once one of them sells it the other has to as well', () => {
  const coming = (more: Partial<Row> = {}) => row('Moon', { stage: 'UPCOMING', listing: { url: '' }, ...more })
  expect(sameByName(coming(), coming())).toBe(true)
  expect(sameByName(coming(), coming(priced(5)))).toBe(false)
  expect(sameByName(coming(), coming({ stage: 'RELEASED' }))).toBe(false)
})

test('what is no game is never merged', () => {
  for (const same of [(...pair: [Row, Row]) => sameById(...pair, 'gog:1'), sameByName]) {
    expect(same(row('Moon'), row('Moon', { kind: 'ADDON' }))).toBe(false)
    expect(same(row('Moon', { kind: 'OTHER' }), row('Moon', { kind: 'OTHER' }))).toBe(false)
    expect(same(row('Moon'), row('Moon', { kind: 'PACK' }))).toBe(true)
  }
})

test('a name needs a maker in common, whichever way each store names them, and years that can be one release', () => {
  const by = (...developers: string[]) => row('Moon', { developers })
  expect(sameByName(by('Slug Disco'), row('Moon', { developers: ['Someone'], publishers: ['Slug Disco Studios'] }))).toBe(true)
  expect(sameByName(by('maddymakesgames'), by('Maddy Makes Games'))).toBe(true)
  expect(sameByName(by('NLT'), by('NLT Media'))).toBe(false)
  expect(sameByName(by(), by())).toBe(false)
  expect(sameByName(by('?'), by('!'))).toBe(false)
  const from = (releaseDate: string) => row('Moon', { releaseDate })
  expect(sameByName(from('2010-01-01'), from('2015-12-31'))).toBe(true)
  expect(sameByName(from('2010-01-01'), from('2016-01-01'))).toBe(false)
})
