import type { Fetch } from './fetch.ts'

import { Client, fetchExchange } from '@urql/core'

/** The page's client of the worker's GraphQL server, behind `handleRequest`. */
export const createLiveClient = (handleRequest: Fetch) =>
  new Client({ url: 'http://worker/graphql', exchanges: [fetchExchange], fetchSubscriptions: true, fetch: handleRequest })
