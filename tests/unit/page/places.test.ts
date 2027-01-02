import { expect, test } from 'vite-plus/test'

import { placesOf } from '../../../src/page/places.ts'

test('a store has no name and no address until the worker has told them, and never its id', () => {
  const said = ({ nameOf, urlOf }: ReturnType<typeof placesOf>) => [nameOf('gog'), urlOf('gog')]
  expect(said(placesOf({ origins: [], genres: [] }))).toEqual(['', ''])
  expect(said(placesOf({ origins: [{ id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true }], genres: [] }))).toEqual(['GOG', 'https://www.gog.com'])
})
