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

test('a game at GOG goes by its number, and by its name where GOG sells it no more', () => {
  const knownIds = readKnownIds('\t\t1207659102\t212680\n\t\t9_monkeys\t7\n')
  expect(knownIds('steam:212680')).toEqual(['gog:1207659102', 'steam:212680'])
  expect(knownIds('gog:1207659102')).toEqual(['gog:1207659102', 'steam:212680'])
  expect(knownIds('gog-slug:9_monkeys')).toEqual(['gog-slug:9_monkeys', 'steam:7'])
})

test('the table has a game whose enhanced edition Wikidata lists beside it', () => {
  const knownIds = readKnownIds(readFileSync(new URL('../../../src/worker/known-ids.tsv', import.meta.url), 'utf8'))
  expect(knownIds('steam:20900')).toEqual(['gog:1207658924', 'steam:20900'])
})

test('the table has every correction, and no other line about its ids', () => {
  const [table, corrections] = ['src/worker/known-ids.tsv', 'scripts/known-ids-fixes.tsv']
    .map(path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').trimEnd().split('\n').map(line => line.split('\t'))) as [string[][], string[][]]
  // The corrections call a game at GOG by its name, and the table by its number.
  const GOG = 2
  for (const correction of corrections) {
    const about = table.filter(line => correction.some((id, column) => id && column !== GOG && line[column] === id))
    const isWhole = correction.filter(Boolean).length > 1
    expect(about.map(line => line.map((id, column) => column === GOG ? Boolean(id) : id)), correction.join(' '))
      .toEqual(isWhole ? [correction.map((id, column) => column === GOG ? Boolean(id) : id)] : [])
  }
})
