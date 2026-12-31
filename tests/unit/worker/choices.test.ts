import { expect, test } from 'vite-plus/test'

import { choicesOf, join, mark, mergeKept, parseKept, serializeKept, split } from '../../../src/worker/choices.ts'

const row = (uri: string) => ({ uri, title: uri })
const pairs = (kept: Parameters<typeof choicesOf>[0]) => ({ joined: choicesOf(kept).joined, apart: choicesOf(kept).apart })

test('a followed game keeps its entries for the library, and an end of it is remembered as one', () => {
  const kept = mark({}, 'follow', [row('gog:1'), row('itch:a.b')], true, 5)
  expect(choicesOf(kept)).toMatchObject({ follows: new Set(['gog:1', 'itch:a.b']), rows: [row('gog:1'), row('itch:a.b')] })
  const ended = mark(kept, 'follow', [row('gog:1'), row('itch:a.b')], false, 6)
  expect(choicesOf(ended)).toMatchObject({ follows: new Set(), rows: [] })
  expect(ended['follow gog:1']).toEqual({ on: false, at: 6 })
})

test('two devices agree on the later word, whichever copy is asked', () => {
  const start = mark(mark({}, 'follow', [row('gog:1')], true, 1), 'hide', [row('gog:2')], true, 2)
  const here = mark(start, 'follow', [row('gog:1')], false, 10)
  const there = mark(mark(start, 'follow', [row('gog:3')], true, 7), 'hide', [row('gog:2')], false, 8)
  expect(mergeKept(here, there)).toEqual(mergeKept(there, here))
  expect(choicesOf(mergeKept(here, there))).toMatchObject({ follows: new Set(['gog:3']), hides: new Set() })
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

test('the file comes back as it was, and what is not ours is left out', () => {
  const kept = join(mark({}, 'follow', [row('gog:1')], true, 1), ['gog:1', 'itch:a.b'], 2)
  expect(parseKept(serializeKept(kept))).toEqual(kept)
  expect(parseKept(JSON.stringify({ version: 1, choices: { 'follow gog:1': { on: true, at: 1 }, 'follow gog:2': { on: 'yes', at: 1 }, 'follow gog:3': null, 'other thing': { on: true, at: 1 }, 'same gog:1': { on: true, at: 1 } } })))
    .toEqual({ 'follow gog:1': { on: true, at: 1 } })
  for (const text of ['', 'null', '[]', '{"version":2,"choices":{"hide gog:1":{"on":true,"at":1}}}']) expect(parseKept(text)).toEqual({})
})
