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

test('the last day of a sale stays when a list tells the same price without it', () => {
  const { store } = setup()
  const told = (price: { amount: number, saleEnds?: string }) => {
    store.put(origin('gog'), [{ uri: 'gog:1', title: 'Celeste', listing: { url: 'https://a', price: { fullAmount: 20, currency: 'USD', ...price } } }])
    return store.game('gog:1')!.listings[0]!.price
  }
  told({ amount: 5, saleEnds: '2027-01-09' })
  expect(told({ amount: 5 })).toEqual({ amount: 5, fullAmount: 20, currency: 'USD', saleEnds: '2027-01-09' })
  expect(told({ amount: 8 })).toEqual({ amount: 8, fullAmount: 20, currency: 'USD' })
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

test('a game that got another address at its store stays one entry, under the uri it was chosen by', () => {
  for (const ids of [['itch:a.moon', 'itch-id:5'], ['itch:a.moon']]) {
    const { store, choices } = setup()
    choices.follows.add('itch:a.moon')
    store.put(origin('itch'), [{ uri: 'itch:a.moon', ids, title: 'Moon', listing: { url: 'https://a.test/moon' } }])
    // A shelf knows no number. The game's own page does, and names the address it was asked by.
    store.put(origin('itch'), [{ uri: 'itch:a.new-moon', title: 'New Moon', listing: { url: 'https://a.test/new-moon' } }])
    store.put(origin('itch'), [{ uri: 'itch:a.new-moon', ids: ['itch:a.new-moon', 'itch-id:5', ...ids[1] ? [] : ['itch:a.moon']], title: 'New Moon', listing: { url: 'https://a.test/new-moon', isOwned: true } }])
    store.disown('itch', new Set(['itch:a.new-moon']))
    expect(store.games()).toMatchObject([{ uri: 'itch:a.moon', title: 'New Moon', isFollowed: true, isOwned: true, listings: [{ url: 'https://a.test/new-moon' }] }])
    expect(store.game('itch:a.new-moon')).toBe(store.game('itch:a.moon'))
  }
})

test('a maker that a page named still counts when a shelf names another, so the same answers make the same games in any order', () => {
  const { store } = setup()
  const price = { amount: 5, fullAmount: 5, currency: 'USD' }
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Moon', developers: ['Maker'], listing: { url: 'https://a', price } }])
  const [page, shelf] = ['Maker', 'account77'].map(maker => ({ uri: 'itch:a.moon', title: 'Moon', developers: [maker], listing: { url: 'https://b', price } }))
  store.put(origin('itch'), [page!])
  store.put(origin('itch'), [shelf!])
  expect(store.games()).toHaveLength(1)
})

test('an id and a publisher that an answer named hold when a later one leaves them out', () => {
  const { store } = setup()
  const listing = { url: 'https://a', price: { amount: 5, fullAmount: 5, currency: 'USD' } }
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Moon', ids: ['gog:1', 'steam:7'], developers: ['Maker'], publishers: ['House'], listing }])
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'Moon', publishers: ['Another'] }])
  expect(store.game('steam:7')!.uri).toBe('gog:1')
  store.put(origin('itch'), [{ uri: 'itch:house.moon', title: 'Moon', developers: ['house'], listing }])
  expect(store.games()).toHaveLength(1)
})

test('what one store no longer has in a library stays owned at the others', () => {
  const { store } = setup()
  store.put(origin('gog'), [{ uri: 'gog:1', title: 'One', listing: { url: 'https://a', isOwned: true } }])
  store.put(origin('itch'), [{ uri: 'itch:a.b', title: 'Other', listing: { url: 'https://b', isOwned: true } }])
  store.disown('gog')
  expect(store.games().map(({ uri, isOwned }) => [uri, isOwned])).toEqual([['gog:1', false], ['itch:a.b', true]])
})

test('an answer that says nothing new wakes nobody', () => {
  const { store } = setup()
  const [page, card] = [{ uri: 'gog:1', title: 'One', summary: 'Climb.', listing: { url: 'https://a', isOwned: true } }, { uri: 'gog:1', title: 'One', listing: { url: 'https://a' } }]
  store.put(origin('gog'), [page])
  const heard = vi.fn()
  store.onChange(heard)
  store.put(origin('gog'), [card])
  store.put(origin('gog'), [page])
  store.disown('gog', new Set(['gog:1']))
  expect(heard).not.toHaveBeenCalled()
  store.disown('gog')
  expect(heard).toHaveBeenCalledTimes(1)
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
