import { expect, test } from 'vite-plus/test'

import { placesOf } from '../../../src/page/places.ts'

test('a store has no name and no address until the worker has told them, and never its id', () => {
  const said = ({ nameOf, urlOf, providersOf, providersUrlOf }: ReturnType<typeof placesOf>) => [nameOf('gog'), urlOf('gog'), providersOf('gog'), providersUrlOf('gog')]
  const gog = { id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true }
  expect(said(placesOf({ origins: [], genres: [] }))).toEqual(['', '', [], ''])
  expect(said(placesOf({ origins: [gog], genres: [] }))).toEqual(['GOG', 'https://www.gog.com', [], ''])
  expect(said(placesOf({ origins: [{ ...gog, providers: ['Google'], providersUrl: 'https://www.gog.com/linked' }], genres: [] }))).toEqual(['GOG', 'https://www.gog.com', ['Google'], 'https://www.gog.com/linked'])
})
