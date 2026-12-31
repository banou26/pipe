import { expect, test } from 'vite-plus/test'

import { placesOf } from '../../../src/page/places.ts'

test('a store has no name until the worker has told it, and never its id', () => {
  expect(placesOf({ origins: [], genres: [] }).nameOf('gog')).toBe('')
  expect(placesOf({ origins: [{ id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true }], genres: [] }).nameOf('gog')).toBe('GOG')
})
