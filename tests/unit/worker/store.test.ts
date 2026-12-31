import { expect, test, vi } from 'vite-plus/test'

import { createStore } from '../../../src/worker/store.ts'

const origin = (id: string) => ({ origin: { id, name: id, url: '', isStore: true } })
const setup = () => {
  const choices = { joined: [] as string[][], apart: [] as [string, string][], follows: new Set<string>(), hides: new Set<string>() }
  return { choices, store: createStore(['gog', 'itch'].map(origin), () => choices) }
}

test('what a later answer leaves out stays what an earlier one said', () => {
  const { store } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', summary: 'Climb.', listing: { url: 'a', price: { amount: 5, fullAmount: 20, currency: 'USD' }, version: '1.4' } }])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', summary: undefined, tags: ['hard'], listing: { url: 'b', version: undefined } }])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste' }])
  expect(store.game('gog:1')).toMatchObject({ summary: 'Climb.', tags: ['hard'], listings: [{ url: 'b', price: { amount: 5 }, version: '1.4' }] })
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
  expect(store.games()).toMatchObject([{ uri: 'ag:(gog:1,itch:a.b)', isFollowed: true }])
})

test('the ids of a game are those of its address and those its entries know', () => {
  const { store } = setup()
  expect(store.ids('ag:(gog:1,itch:a.b)')).toEqual(['gog:1', 'itch:a.b'])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'One', ids: ['gog:1', 'steam:9'] }])
  expect(store.ids('ag:(gog:1,itch:a.b)')).toEqual(['gog:1', 'itch:a.b', 'steam:9'])
  expect(store.game('itch:a.b')).toBeUndefined()
})
