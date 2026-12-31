import type { PageFunctions } from '../worker.ts'

import { createSchema, createYoga } from 'graphql-yoga'
import { expose } from 'osra'

import { typeDefs } from '../generated/schema/typeDefs.generated.ts'

const yoga = createYoga({
  schema: createSchema({ typeDefs, resolvers: { Query: { origins: () => [{ id: 'itch', name: 'itch.io', url: 'https://itch.io' }] } } }),
  maskedErrors: false,
})

const functions = {
  handleRequest: async (input: RequestInfo | URL, init?: RequestInit) => yoga.handleRequest(new Request(input, init), {}),
}

export type WorkerFunctions = typeof functions

void expose<PageFunctions>(functions, { transport: globalThis, key: 'pipe' })
