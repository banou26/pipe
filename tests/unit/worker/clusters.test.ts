import type { Corrections, Row } from '../../../src/worker/clusters.ts'

import { expect, test } from 'vite-plus/test'

import { clusterRows } from '../../../src/worker/clusters.ts'

const price = { amount: 5, fullAmount: 5, currency: 'USD' }
const row = (uri: string, title: string, more: Partial<Row> = {}): Row =>
  ({ uri, title, origin: uri.split(':')[0]!, isStore: !uri.startsWith('gamesdb:'), developers: ['Maddy Makes Games'], listing: { url: '', price }, ...more })

const uris = (rows: Row[], corrections?: Corrections) => clusterRows(rows, corrections).map(cluster => cluster.map(({ uri }) => uri))

const gog = row('gog:1', 'Celeste')
const itch = row('itch:5', 'Celeste')

test('entries are one game over a third place that names both, and not over what one of them links to', () => {
  const [one, other] = [row('gog:1', 'Celeste', { developers: ['A'] }), row('itch:5', 'CELESTE (PC)', { ids: ['itch:5', 'steam:9'], developers: ['B'] })]
  expect(uris([one, other])).toEqual([['gog:1'], ['itch:5']])
  const about = (...ids: string[]) => row('gamesdb:7', 'Celeste', { ids, developers: [] })
  expect(uris([one, other, about('gog:1', 'itch:5')])).toEqual([['gog:1', 'itch:5', 'gamesdb:7']])
  expect(uris([one, other, about('gog:1', 'steam:9')])).toEqual([['gog:1', 'gamesdb:7'], ['itch:5']])
})

test('two entries of a place that sells nothing keep no game apart', () => {
  const [about, more] = [row('gamesdb:gog.1', 'Celeste', { ids: ['gog:1'] }), row('gamesdb:itch.5', 'Celeste', { ids: ['itch:5'] })]
  expect(uris([gog, itch, about, more])).toEqual([['gog:1', 'itch:5', 'gamesdb:gog.1', 'gamesdb:itch.5']])
})

test('the same title by the same maker in two stores is one game, by another maker it is not', () => {
  expect(uris([gog, itch])).toEqual([['gog:1', 'itch:5']])
  expect(uris([gog, row('itch:6', 'Celeste', { developers: ['Someone Else'] })])).toHaveLength(2)
  expect(uris([gog, row('itch:6', 'Celeste', { developers: [] })])).toHaveLength(2)
  expect(uris([gog, row('gog:2', 'Celeste', { developers: ['Someone Else'] }), itch])).toEqual([['gog:1', 'itch:5'], ['gog:2']])
})

test('a demo sold as a product of its own never shares the game a catalogue files both under', () => {
  const game = row('gog:1', 'Ghost on the Shore')
  const demo = row('gog:2', 'Ghost on the Shore Demo')
  const known = row('gamesdb:7', 'Ghost on the Shore', { ids: ['gamesdb:7', 'gog:1', 'gog:2', 'itch:5'] })
  const other = row('itch:5', 'Ghost on the Shore')
  expect(uris([demo, game, known, other])).toEqual([['gog:2'], ['gog:1', 'gamesdb:7', 'itch:5']])
})

test('a name that fits two entries of one store settles nothing', () => {
  expect(uris([gog, row('gog:2', 'Celeste')])).toHaveLength(2)
  expect(uris([gog, itch, row('itch:6', 'Celeste')])).toHaveLength(3)
})

test('what the person joined stays joined, whatever the names and stores say, and ids still add to it', () => {
  const other = row('gog:2', 'Mountain', { developers: ['Someone'] })
  const joined = [['gog:1', 'gog:2'], ['gog:1', 'itch:gone']]
  expect(uris([gog, other], { joined, apart: [] })).toHaveLength(1)
  expect(uris([gog, other, row('itch:5', 'Mountain', { ids: ['itch:5', 'gog:2'], developers: ['Else'] })], { joined, apart: [] })).toHaveLength(1)
})

test('what the person parted stays apart, also over a third entry', () => {
  const known = row('gamesdb:7', 'Celeste', { ids: ['gamesdb:7', 'gog:1', 'itch:5'] })
  for (const cluster of uris([gog, itch, known], { joined: [], apart: [['itch:5', 'gog:1']] })) expect(cluster).not.toEqual(expect.arrayContaining(['gog:1', 'itch:5']))
})

test('an entry the person parted from the others leaves them together', () => {
  const all = ['gog:1', 'epic:2', 'itch:5'].map(uri => row(uri, 'Celeste', { ids: [uri, 'steam:9'] }))
  expect(uris(all)).toHaveLength(1)
  expect(uris(all, { joined: [], apart: [['itch:5', 'gog:1'], ['itch:5', 'epic:2']] })).toEqual([['gog:1', 'epic:2'], ['itch:5']])
})

test('the order entries arrive in never decides who belongs together', () => {
  // A small generator with a fixed seed, so that a failure can be had again.
  let seed = 7
  const pick = (below: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below }
  const some = <Item>(items: Item[], chance: number) => items.filter(() => pick(100) < chance)
  let merged = 0
  for (let round = 0; round < 250; round++) {
    const all = ['gog:1', 'gog:2', 'itch:1', 'itch:2', 'epic:1', 'gamesdb:1', 'gamesdb:2']
    const rows = all.map(uri => row(uri, ['One', 'Two'][pick(2)]!, { ids: some([...all, 'steam:1'], 14), developers: some(['A', 'B'], 60) }))
    const corrections = { joined: some([['gog:1', 'gog:2'], ['itch:1', 'epic:1']], 15), apart: some([['gog:1', 'itch:1'], ['gog:2', 'epic:1']], 15) }
    const together = (given: Row[]) => uris(given, corrections).map(cluster => cluster.sort().join()).sort()
    const expected = together(rows)
    merged += all.length - expected.length
    for (let order = 0; order < 6; order++) {
      expect(together(rows.map(one => [pick(1_000), one] as const).sort(([one], [other]) => one - other).map(([, one]) => one)), `round ${round}`).toEqual(expected)
    }
  }
  expect(merged).toBeGreaterThan(300)
})
