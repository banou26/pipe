import type { IResolvers } from '@graphql-tools/utils'
import type { OperationResult } from '@urql/core'

import { afterEach, expect, test, vi } from 'vite-plus/test'

import { createSource, openFanout } from '../../../fanout/index.ts'

const typeDefs = /* GraphQL */ `
  type Thing { id: ID!, name: String, slow: String }
  type Query { _empty: String }
  type Subscription { thing(id: ID!): Thing, things: [Thing!]! }
`

afterEach(() => { vi.restoreAllMocks() })

const ask = (source: ReturnType<typeof createSource>, query: string, variables = {}) =>
  new Promise<OperationResult[]>(resolve => {
    const results: OperationResult[] = []
    openFanout({ query, onResult: (_place, result) => {
      results.push(result)
      if (!result.hasNext) resolve(results)
    } }).ask(source, variables)
  })

const source = (resolvers: IResolvers, onAnswer?: (type: string, value: unknown) => void) => createSource({
  name: 'Things', typeDefs, resolvers, onAnswer, context: { shop: 'here' },
})

test('a source answers a live question as often as it has something new', async () => {
  const things = source({ Subscription: { thing: { subscribe: async function* (_root: unknown, { id }: { id: string }, { shop }: { shop: string }) {
    yield { thing: { id, name: 'loading' } }
    yield { thing: { id, name: shop } }
  } } } })
  const results = await ask(things, 'subscription ($id: ID!) { thing(id: $id) { id name } }', { id: '7' })
  expect(results.map(({ data }) => data?.thing).filter(Boolean)).toEqual(expect.arrayContaining([{ id: '7', name: 'loading' }, { id: '7', name: 'here' }]))
  expect(results.at(-1)!.data?.thing).toEqual({ id: '7', name: 'here' })
})

test('the whole answer reaches the store, whatever the page asked for', async () => {
  const kept: [string, unknown][] = []
  const things = source(
    { Subscription: { things: { subscribe: async function* () { yield { things: [{ id: '1', name: 'one', extra: true }] } } } } },
    (type, value) => { if (type === 'Thing') kept.push([type, value]) },
  )
  const results = await ask(things, 'subscription { things { id } }')
  expect(results.at(-1)!.data).toEqual({ things: [{ id: '1' }] })
  expect(kept).toEqual([['Thing', [{ id: '1', name: 'one', extra: true }]]])
})

test('a source that fails says so in its answer and in the log', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const things = source({
    Thing: { slow: () => { throw Error('the shop is closed') } },
    Subscription: { thing: { subscribe: async function* () { yield { thing: { id: '1' } } } } },
  })
  const result = (await ask(things, 'subscription { thing(id: 1) { id slow } }')).at(-1)!
  expect(result.data).toEqual({ thing: { id: '1', slow: null } })
  expect(result.error?.message).toContain('the shop is closed')
  expect(error).toHaveBeenCalledTimes(1)
})
