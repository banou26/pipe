import { readFileSync } from 'node:fs'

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

test('the table has every correction, and no other line about its ids', () => {
  const [lines, corrections] = ['src/worker/known-ids.tsv', 'scripts/known-ids-fixes.tsv'].map(path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').trimEnd().split('\n')) as [string[], string[]]
  const idsOf = (line: string) => line.split('\t').flatMap((id, column) => id ? [`${column} ${id}`] : [])
  const linesOf = Map.groupBy(lines.flatMap(line => idsOf(line).map(id => ({ id, line }))), ({ id }) => id)
  for (const correction of corrections) {
    const ids = idsOf(correction)
    for (const id of ids) expect(linesOf.get(id)?.map(({ line }) => line) ?? [], id).toEqual(ids.length > 1 ? [correction] : [])
  }
})
