import type { Kept } from '../../../src/worker/choices.ts'
import type { Row } from '../../../src/worker/clusters.ts'

import { expect, test } from 'vite-plus/test'

import { adopt, choicesOf, join, mark, mergeKept, parseKept, readKept, serializeKept, split } from '../../../src/worker/choices.ts'

const row = (uri: string): Row => ({ uri, origin: uri.split(':')[0]!, isStore: true, title: uri })
const card = (uri: string) => ({ uri, title: uri })
const pairs = (kept: Parameters<typeof choicesOf>[0]) => ({ joined: choicesOf(kept).joined, apart: choicesOf(kept).apart })

test('a followed game keeps its entries for the library, and an end of it is remembered as one', () => {
  const kept = mark({}, 'follow', [row('gog:1'), row('itch:a.b')], true, 5)
  expect(choicesOf(kept)).toMatchObject({ follows: new Set(['gog:1', 'itch:a.b']), rows: [card('gog:1'), card('itch:a.b')] })
  const ended = mark(kept, 'follow', [row('gog:1'), row('itch:a.b')], false, 6)
  expect(choicesOf(ended)).toMatchObject({ follows: new Set(), rows: [] })
  expect(ended['follow gog:1']).toEqual({ on: false, at: 6 })
})

test('of a game it keeps the card alone, without what only its store can say of today', () => {
  const kept = mark({}, 'follow', [{
    ...row('itch:a.b'), ids: ['itch:a.b', 'itch-id:7', 'steam:9', 'gog:1'], kind: 'PACK', developers: ['Maker'], publishers: ['House'], systems: ['LINUX'], stage: 'UPCOMING', releaseDate: '2027-05-01', covers: [{ url: 'https://a.test/1.png' }],
    description: [{ paragraph: 'Long.' }], screenshots: [{ url: 'https://a.test/2.png' }],
    listing: { url: 'https://a.test', isOwned: true, price: { amount: 5, fullAmount: 20, currency: 'USD' }, files: [], webPlayer: { url: 'https://a.test/play' } },
  }], true, 5)
  expect(JSON.parse(serializeKept(kept)).choices['follow itch:a.b'].row).toEqual({
    uri: 'itch:a.b', ids: ['itch:a.b', 'itch-id:7'], title: 'itch:a.b', kind: 'PACK', developers: ['Maker'], publishers: ['House'], systems: ['LINUX'], releaseDate: '2027-05-01', covers: [{ url: 'https://a.test/1.png' }],
    listing: { url: 'https://a.test', webPlayer: { url: 'https://a.test/play' } },
  })
  const place = { ...row('gamesdb:gog.1'), isStore: false, ids: ['gog:1'] }
  expect(choicesOf(mark({}, 'follow', [place], true, 5)).rows).toMatchObject([{ ids: ['gog:1'] }])
})

test('two devices agree on the later word, whichever copy is asked', () => {
  const start = mark(mark({}, 'follow', [row('gog:1')], true, 1), 'hide', [row('gog:2')], true, 2)
  const here = mark(start, 'follow', [row('gog:1')], false, 10)
  const there = mark(mark(start, 'follow', [row('gog:3')], true, 7), 'hide', [row('gog:2')], false, 8)
  expect(mergeKept(here, there)).toEqual(mergeKept(there, here))
  expect(choicesOf(mergeKept(here, there))).toMatchObject({ follows: new Set(['gog:3']), hides: new Set() })
})

test('two devices that spoke at the same moment agree on one of the words', () => {
  const [here, there] = [true, false].map(on => mark({}, 'hide', [row('gog:1')], on, 5)) as [Kept, Kept]
  expect(mergeKept(here, there)).toEqual(mergeKept(there, here))
})

test('a new word counts even when this clock is behind the one before', () => {
  const kept = mark({}, 'hide', [row('gog:1')], true, 1_000)
  expect(choicesOf(mergeKept(kept, mark(kept, 'hide', [row('gog:1')], false, 10))).hides).toEqual(new Set())
})

test('joining and splitting undo each other', () => {
  const joined = join({}, ['itch:a.b', 'gog:1', 'epic:2'], 1)
  expect(pairs(joined)).toEqual({ joined: [['gog:1', 'itch:a.b'], ['epic:2', 'itch:a.b'], ['epic:2', 'gog:1']], apart: [] })
  const parted = split(joined, ['itch:a.b'], ['gog:1', 'epic:2'], 2)
  expect(pairs(parted)).toEqual({ joined: [['epic:2', 'gog:1']], apart: [['gog:1', 'itch:a.b'], ['epic:2', 'itch:a.b']] })
  expect(pairs(join(parted, ['gog:1', 'epic:2', 'itch:a.b'], 3)).apart).toEqual([])
  expect(pairs(split(joined, ['itch:a.b', 'epic:2'], ['gog:1'], 2))).toEqual({ joined: [['epic:2', 'itch:a.b']], apart: [['gog:1', 'itch:a.b'], ['epic:2', 'gog:1']] })
})

test('of a store the word of whoever takes nobody\'s choices over counts, but one that is connected here stays so', () => {
  const nobodys = { 'hide gog:1': { on: true, at: 5 }, 'link gog': { on: true, at: 3 }, 'link itch': { on: false, at: 9 } }
  const connected = { on: true, at: 10 }
  expect(adopt(nobodys, {}, 10)).toEqual({ 'hide gog:1': { on: true, at: 5 }, 'link gog': connected })
  const theirs = { 'hide gog:1': { on: false, at: 2 }, 'hide gog:2': { on: true, at: 1 }, 'link gog': { on: false, at: 1 }, 'link itch': { on: true, at: 2 } }
  expect(adopt({ ...nobodys, 'link steam': { on: true, at: 4 } }, theirs, 10)).toEqual({ ...theirs, 'hide gog:1': { on: true, at: 5 }, 'link steam': connected })
})

test('the file comes back as it was, with kinds of choices that only a newer version knows, and without what is none', () => {
  const kept = join(mark({}, 'follow', [row('gog:1')], true, 1), ['gog:1', 'itch:a.b'], 2)
  expect(parseKept(serializeKept(kept))).toEqual(kept)
  expect(parseKept(JSON.stringify({ version: 1, choices: { 'follow gog:1': { on: true, at: 1 }, 'follow gog:2': { on: 'yes', at: 1 }, 'follow gog:3': null, 'rate gog:1': { on: true, at: 1, stars: 5 } } })))
    .toEqual({ 'follow gog:1': { on: true, at: 1 }, 'rate gog:1': { on: true, at: 1, stars: 5 } })
  for (const text of ['', 'null', '[]', '{"version":2,"choices":{"hide gog:1":{"on":true,"at":1}}}']) expect(parseKept(text)).toEqual({})
})

test('a file that this Pipe cannot read is told from one without choices, and nobody without any has a file', () => {
  expect(['', 'null', '{"version":1', '{"version":2,"choices":{}}', '{"version":1}'].map(readKept)).toEqual([{}, undefined, undefined, undefined, {}])
  expect(serializeKept({})).toBe('')
})
