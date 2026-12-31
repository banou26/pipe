import type { IResolvers, TypeSource } from '@graphql-tools/utils'
import type { Plugin } from 'graphql-yoga'

import { useOnResolve } from '@envelop/on-resolve'
import { Client, fetchExchange } from '@urql/core'
import { getNamedType, GraphQLError } from 'graphql'
import { createSchema, createYoga } from 'graphql-yoga'

/**
 * One source as a GraphQL server of its own in this realm, and a client that asks it.
 *
 * `resolvers` has to answer every subscription of `typeDefs`, if only by yielding a refusal: a generator that ends without a
 * yield makes Yoga answer 204, and whoever asked waits until its bound.
 */
export const createSource = <Context extends Record<string, unknown>>({ name, typeDefs, resolvers, context, onAnswer }: {
  name: string
  typeDefs: TypeSource
  resolvers: IResolvers<unknown, Context> | IResolvers<unknown, Context>[]
  /** What every resolver gets beside the request. */
  context: Context
  /** Each value a resolver gave and the name of its GraphQL type, before the asker sees it. */
  onAnswer?: (type: string, value: unknown) => void
}) => {
  const answers: Plugin = {
    onPluginInit: ({ addPlugin }) => {
      addPlugin(useOnResolve(({ info }) => ({ result }) => onAnswer?.(getNamedType(info.returnType).name, result)))
    },
  }
  const server = createYoga<Context>({
    schema: createSchema<Context>({ typeDefs, resolvers: resolvers as never }),
    plugins: onAnswer ? [answers] : [],
    logging: false,
    maskedErrors: {
      maskError: error => {
        console.error(new Error(`${name} failed`, { cause: error }))
        return new GraphQLError(error instanceof Error ? error.message : String(error))
      },
    },
  })
  const client = new Client({
    url: 'http://source/graphql',
    exchanges: [fetchExchange],
    fetchSubscriptions: true,
    fetch: async (input, init) => server.handleRequest(new Request(input, init), context),
  })
  return { name, client }
}
