import type { GameRow } from '../../../src/sources/types.ts'

import { expect, test, vi } from 'vite-plus/test'

import { checkRow } from '../../../src/worker/check.ts'

const gog = { origin: { id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true } }
const check = (given: Record<string, unknown>) => {
  const report = vi.fn<(fault: string) => void>()
  const row = checkRow({ uri: 'gog:1', title: 'Celeste', ...given } as GameRow, gog, report)
  return { row, faults: report.mock.calls.map(([fault]) => fault) }
}
/** What is left of the fields, and what was said about the rest. */
const left = (given: Record<string, unknown>) => {
  const { row, faults } = check(given)
  const { uri: _uri, title: _title, ...rest } = row!
  return { ...rest, faults }
}

test('a row that fits comes back as it was, without what the schema does not know', () => {
  const row = {
    uri: 'gog:1', title: 'Celeste', kind: 'GAME', releaseDate: '2018-01-25', isUnfinished: false, systems: ['WINDOWS', 'WEB'],
    description: [{ heading: 'Story' }, { items: ['One', 'Two'] }, { image: 'http://images.test/1.png' }],
    covers: [{ url: 'https://images.test/1.png', width: 342, height: 482 }],
    listing: {
      url: 'https://www.gog.com/en/game/celeste', price: { amount: 4.99, fullAmount: 19.99, currency: 'USD' }, isOwned: true,
      files: [{ uri: 'gog:1/en1', name: 'Celeste', kind: 'GAME', systems: ['WINDOWS'], parts: [{ id: 'en1installer0', size: 1_073_741_824 }], isFree: false }],
    },
  }
  expect(check(row)).toEqual({ row, faults: [] })
  expect(check({ ...row, price: 5, listing: { ...row.listing, sku: 1 } })).toEqual({ row, faults: [] })
})

test('a field that does not fit is left out alone and said', () => {
  expect(left({ kind: 'PUZZLE', summary: 7, tags: 'hard', developers: ['Maddy'] })).toEqual({
    developers: ['Maddy'], faults: ['gog:1.kind is no GameKind', 'gog:1.summary is no String', 'gog:1.tags is no list'],
  })
  expect(left({ listing: { url: 'https://a.test', price: { amount: NaN, fullAmount: 5, currency: 'USD' }, version: '1' } })).toEqual({
    listing: { url: 'https://a.test', version: '1' }, faults: ['gog:1.listing.price.amount is no Float'],
  })
})

test('an unknown field is no fault, and one thing of a list that does not fit leaves the others', () => {
  expect(left({ summary: null, releaseDate: undefined })).toEqual({ faults: [] })
  expect(left({ covers: [{ url: 'https://a.test' }, { width: 5 }, null], systems: ['WINDOWS', 'DOS'] })).toEqual({
    covers: [{ url: 'https://a.test' }], systems: ['WINDOWS'],
    faults: ['gog:1.covers[1].url is missing', 'gog:1.covers[2] is missing', 'gog:1.systems[1] is no System'],
  })
})

test('only a web address passes as one, and only a day as a day', () => {
  const links = ['https://a.test', 'http://b.test', 'javascript:alert(1)', 'data:text/html,x', '//c.test', 'https://', 'ftp://d.test'].map(url => ({ name: 'Home', url }))
  expect(left({ links }).links).toEqual(links.slice(0, 2))
  const kept = (releaseDate: string) => left({ releaseDate }).releaseDate
  expect(['2018-01-25', '2018-13-01', '2018-1-25', '1516838400', '2018-01-25T00:00:00Z'].map(kept)).toEqual(['2018-01-25', undefined, undefined, undefined, undefined])
})

test('a row without a title, or under the name of another source, is no row, and a listing needs an address', () => {
  expect(check({ title: '' })).toEqual({ row: undefined, faults: ['gog:1 has no title'] })
  expect(check({ uri: 'itch:a.b' })).toEqual({ row: undefined, faults: ['itch:a.b is no uri of gog'] })
  expect(left({ listing: { version: '1' } })).toEqual({ faults: ['gog:1.listing has no url'] })
})
