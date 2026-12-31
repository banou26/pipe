import type { Corrections, Row } from '../../../src/worker/clusters.ts'

import { expect, test } from 'vite-plus/test'

import { clusterRows } from '../../../src/worker/clusters.ts'

const row = (uri: string, title: string, more: Partial<Row> = {}): Row =>
  ({ uri, title, origin: uri.split(':')[0]!, isStore: true, developers: ['Maddy Makes Games'], ...more })

const uris = (rows: Row[], corrections?: Corrections) => clusterRows(rows, corrections).map(cluster => cluster.map(({ uri }) => uri))

const gog = row('gog:1', 'Celeste')
const itch = row('itch:maddy.celeste', 'Celeste')

test('entries that share an id are one game, over a third place that knows both', () => {
  const [one, other] = [row('gog:1', 'Celeste', { developers: ['A'] }), row('itch:maddy.celeste', 'CELESTE (PC)', { ids: ['itch:maddy.celeste', 'itch-id:216996'], developers: ['B'] })]
  expect(uris([one, other])).toEqual([['gog:1'], ['itch:maddy.celeste']])
  expect(uris([one, other, row('gamesdb:7', 'Celeste', { isStore: false, ids: ['gamesdb:7', 'gog:1', 'itch-id:216996'] })]))
    .toEqual([['gog:1', 'itch:maddy.celeste', 'gamesdb:7']])
})

test('the same title by the same maker in two stores is one game, by another maker it is not', () => {
  expect(uris([gog, itch])).toEqual([['gog:1', 'itch:maddy.celeste']])
  expect(uris([gog, row('itch:else.celeste', 'Celeste', { developers: ['Someone Else'] })])).toHaveLength(2)
  expect(uris([gog, row('itch:else.celeste', 'Celeste', { developers: [] })])).toHaveLength(2)
  expect(uris([gog, row('gog:2', 'Celeste', { developers: ['Someone Else'] }), itch])).toEqual([['gog:1', 'itch:maddy.celeste'], ['gog:2']])
})

test('a name alone never gives a game two entries in one store', () => {
  expect(uris([gog, row('gog:2', 'Celeste')])).toHaveLength(2)
  expect(uris([gog, itch, row('itch:maddy.celeste-2', 'Celeste')])).toEqual([['gog:1', 'itch:maddy.celeste'], ['itch:maddy.celeste-2']])
  expect(uris([gog, row('gog:2', 'Celeste', { ids: ['gog:2', 'steam:5'] }), row('gamesdb:7', 'Celeste', { isStore: false, ids: ['gog:1', 'steam:5'] })])).toHaveLength(1)
})

test('what the person joined stays joined, whatever the names say', () => {
  const other = row('itch:someone.mountain', 'Mountain', { developers: ['Someone'] })
  expect(uris([gog, other], { joined: [['gog:1', 'itch:gone.game', 'itch:someone.mountain']], apart: [] })).toHaveLength(1)
})

test('what the person parted stays apart, also over a third entry', () => {
  const known = row('gamesdb:7', 'Celeste', { isStore: false, ids: ['gamesdb:7', 'gog:1', 'itch:maddy.celeste'] })
  const apart = [['itch:maddy.celeste', 'gog:1']] as const
  const clusters = uris([gog, itch, known], { joined: [], apart })
  expect(clusters).toHaveLength(2)
  expect(clusters.find(cluster => cluster.includes('gog:1'))).not.toContain('itch:maddy.celeste')
})
