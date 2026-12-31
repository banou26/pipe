import { expect, test } from 'vite-plus/test'

import { readKnownIds } from '../../../src/worker/known-ids.ts'

test('any id of a line names all of its game', () => {
  const knownIds = readKnownIds('5\tmaddy.celeste\tceleste\t504230\n\t\tdiablo\t9\n\ta.b\t\t7\n')
  const celeste = ['itch-id:5', 'itch:maddy.celeste', 'gog-slug:celeste', 'steam:504230']
  for (const id of celeste) expect(knownIds(id)).toEqual(celeste)
  expect(knownIds('steam:9')).toEqual(['gog-slug:diablo', 'steam:9'])
  expect(knownIds('itch:a.b')).toEqual(['itch:a.b', 'steam:7'])
  expect(knownIds('steam:1')).toEqual([])
})
