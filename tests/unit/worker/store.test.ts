import { expect, test, vi } from 'vite-plus/test'

import { createStore } from '../../../src/worker/store.ts'

const origin = (id: string) => ({ origin: { id, name: id, url: '', isStore: true } })
const setup = () => {
  const choices = { joined: [] as string[][], apart: [] as [string, string][], follows: new Set<string>(), hides: new Set<string>() }
  return { choices, store: createStore(['gog', 'itch'].map(origin), () => choices) }
}

test('what a later answer leaves out stays what an earlier one said, and a null takes it back', () => {
  const { store } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', summary: 'Climb.', listing: { url: 'https://a', price: { amount: 5, fullAmount: 20, currency: 'USD' }, version: '1.4' } }])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', summary: undefined, tags: ['hard'], listing: { url: 'https://b', version: undefined } }])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste' }])
  expect(store.game('gog:1')).toMatchObject({ summary: 'Climb.', tags: ['hard'], listings: [{ url: 'https://b', price: { amount: 5 }, version: '1.4' }] })
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', listing: { url: 'https://b', price: null } }])
  expect(store.game('gog:1')).toMatchObject({ summary: 'Climb.', listings: [{ price: null, version: '1.4' }] })
})

test('a choice counts from the moment the store is told', () => {
  const { store, choices } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'One' }])
  store.put(origin('itch'), [{ uri: 'itch:a.b', title: 'Other' }])
  expect(store.games()).toHaveLength(2)
  const heard = vi.fn()
  store.onChange(heard)
  choices.joined.push(['gog:1', 'itch:a.b'])
  choices.follows.add('itch:a.b')
  store.changed()
  expect(heard).toHaveBeenCalledTimes(1)
  expect(store.games()).toMatchObject([{ uri: 'gog:1', isFollowed: true }])
  expect(store.game('itch:a.b')).toBe(store.game('gog:1'))
})

test('an entry leads to those it was joined with, also before they are known', () => {
  const { store, choices } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'One' }, { uri: 'gog:2', title: 'Two' }])
  choices.joined.push(['gog:1', 'itch:a.b'], ['epic:3', 'gog:1'])
  store.changed()
  expect(store.game('gog:1')!.ids).toEqual(['gog:1', 'itch:a.b', 'epic:3'])
  expect(store.game('gog:2')!.ids).toEqual(['gog:2'])
})

test('a game is found by any id an entry of it knows, and an entry by its own first', () => {
  const { store } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'One', ids: ['gog:1', 'gog:2', 'steam:9'] }, { uri: 'gog:2', title: 'One: Demo' }])
  expect(store.game('steam:9')!.title).toBe('One')
  expect(store.game('gog:2')!.title).toBe('One: Demo')
  expect(store.game('gog:3')).toBeUndefined()
})

test('a row that is none of its source changes nothing and wakes nobody', () => {
  const { store } = setup()
  const heard = vi.fn()
  store.onChange(heard)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  store.put(origin('gog'), [{ uri: 'itch:a.b', title: 'Other' }])
  expect(store.games()).toEqual([])
  expect(heard).not.toHaveBeenCalled()
})
