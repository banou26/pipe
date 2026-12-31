import type { Exchange, OperationResult, OperationResultSource } from '@urql/core'

import { Client, fetchExchange } from '@urql/core'
import { filter, fromValue, lazy, merge, pipe, subscribe, take, tap, toPromise } from 'wonka'

import type { Fetch } from './fetch.ts'

/**
 * The page's client of the worker's GraphQL server, behind `handleRequest`.
 *
 * A subscription mounted while an identical one runs starts from that one's last answer. urql does so for queries only
 * (`executeRequestOperation`, @urql/core 5.2.0), and a settled page never sends another.
 */
export const createLiveClient = (handleRequest: Fetch, exchanges: Exchange[] = []) => {
  const latest = new Map<number, OperationResult>()

  const remember: Exchange = ({ forward }) => operations$ => pipe(
    operations$,
    tap(operation => { if (operation.kind === 'teardown') latest.delete(operation.key) }),
    forward,
    tap(result => { if (result.operation.kind === 'subscription') latest.set(result.operation.key, result) }),
  )

  const client = new Client({
    url: 'http://worker/graphql',
    exchanges: [remember, ...exchanges, fetchExchange],
    fetchSubscriptions: true,
    fetch: handleRequest,
  })

  const execute = client.executeRequestOperation.bind(client)
  client.executeRequestOperation = (operation => {
    const results = execute(operation)
    if (operation.kind !== 'subscription') return results
    const source = lazy(() => {
      const last = latest.get(operation.key)
      return last ? merge([fromValue(last), results]) : results
    })
    const settled = () => toPromise(pipe(source, filter(result => !result.stale && !result.hasNext), take(1)))
    return Object.assign(source, {
      toPromise: settled,
      // oxlint-disable-next-line unicorn/no-thenable
      then: ((onFulfilled, onRejected) => settled().then(onFulfilled, onRejected)) as OperationResultSource<OperationResult>['then'],
      subscribe: (onResult: (result: OperationResult) => void) => pipe(source, subscribe(onResult)),
    })
  }) as Client['executeRequestOperation']

  return client
}
