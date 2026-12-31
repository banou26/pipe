import type { Row } from '../../../src/worker/clusters.ts'

import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { clusterRows } from '../../../src/worker/clusters.ts'
import { sameById, sameByName, titleKey } from '../../../src/worker/identity.ts'
import { readKnownIds } from '../../../src/worker/known-ids.ts'

type Side = { uri: string, title: string, makers: string[], free: boolean | null, ids: string[], year?: number, kind?: Row['kind'] }
type Label = 'same' | 'different' | 'page-only'

const file = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const knownIds = readKnownIds(file('../../../src/worker/known-ids.tsv'))
const rowOf = ({ makers, free, year, ...side }: Side): Row => ({
  ...side,
  origin: side.uri.split(':')[0]!,
  isStore: true,
  developers: makers,
  ids: [side.uri, ...side.ids].flatMap(id => [id, ...knownIds(id)]),
  ...year && { releaseDate: `${year}-06-01` },
  listing: { url: '', ...free !== null && { price: { amount: free ? 0 : 5, fullAmount: free ? 0 : 5, currency: 'USD' } } },
})
/** itch.io and GOG entries labelled by hand, by outside witnesses and by their pages: `page-only` is a page without the game. */
const pairs = (JSON.parse(file('../../fixtures/identity-pairs.json')) as [string, Label, Side, Side][])
  .map(([, label, itch, gog]) => ({ label, title: itch.title, isMerged: clusterRows([rowOf(itch), rowOf(gog)]).length === 1 }))
const merged = (label: Label) => pairs.filter(pair => pair.label === label && pair.isMerged).map(({ title }) => title)

test('of 385 pairs that are not one game none is merged', () => {
  expect(pairs.filter(({ label }) => label !== 'same')).toHaveLength(385)
  expect(merged('different')).toEqual([])
  expect(merged('page-only')).toEqual([])
})

test('of 227 pairs that are one game 211 are found', () => {
  expect(pairs.filter(({ label }) => label === 'same')).toHaveLength(227)
  expect(merged('same').length).toBeGreaterThanOrEqual(211)
})

test('titles agree over case, signs, accents, numerals and a leading article, and over nothing else', () => {
  const same = [
    ['Celeste', 'CELESTE'], ['Caesar™ 3', 'Caesar III'], ['Pokémon', 'POKEMON'], ['The Witness', 'Witness'], ['Alphadia I & II', 'Alphadia I and 2'],
    ['Half-Life', 'Half Life'], ['Moon Light', 'Moonlight'], ['\u200bOur Life', 'Our Life'],
  ]
  for (const [one, other] of same) expect(titleKey(one!), `${one} and ${other}`).toBe(titleKey(other!))
  const different = [
    ['Freedom Planet', 'Freedom Planet 2'], ['Riven', 'Riven (1997)'], ['???', '!!!'], ['数独', '全卡'], ['Sudoku 数独', 'Sudoku 全卡'], ['ガ', 'カ'], ['Mega Man X', 'Mega Man 10'], ['The', ''],
  ]
  for (const [one, other] of different) expect(titleKey(one!), `${one} and ${other}`).not.toBe(titleKey(other!))
})

const row = (title: string, more: Partial<Row> = {}): Row =>
  ({ uri: 'gog:1', origin: 'gog', isStore: true, title, developers: ['Maker'], listing: { url: '', price: { amount: 5, fullAmount: 5, currency: 'USD' } }, ...more })
const priced = (amount: number, fullAmount = amount) => ({ listing: { url: '', price: { amount, fullAmount, currency: 'USD' } } })

test('an id joins a title and its longer form, but no other product of the title', () => {
  for (const [one, other] of [['Night in the Woods', 'Night in the Woods: Weird Autumn Edition'], ['Riven', 'Riven (1997)'], ['Moon Light', 'Moonlight']]) {
    expect(sameById(row(one!), row(other!)), other).toBe(true)
  }
  for (const title of ['Moon 2', 'Moon Demo', 'Moon (Original Soundtrack)', 'Sun', 'Moon DLC']) expect(sameById(row('Moon'), row(title)), title).toBe(false)
  expect(sameById(row('Moon'), row('Sun', { isStore: false }))).toBe(true)
})

test('a free page and a paid product are never one, a game on sale for nothing is still paid, and an unknown price waits', () => {
  for (const same of [sameById, sameByName]) {
    expect(same(row('Moon'), row('Moon', priced(0)))).toBe(false)
    expect(same(row('Moon'), row('Moon', priced(0, 5)))).toBe(true)
    expect(same(row('Moon', priced(0)), row('Moon', priced(0)))).toBe(true)
    expect(same(row('Moon'), row('Moon', { listing: { url: '' } }))).toBe(false)
    expect(same(row('Moon', { listing: undefined }), row('Moon', { listing: undefined }))).toBe(false)
  }
})

test('what is no game is never merged', () => {
  for (const same of [sameById, sameByName]) {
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
