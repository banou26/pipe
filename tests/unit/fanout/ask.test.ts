import type { OperationResult } from '@urql/core'
import type { Asked } from '../../../fanout/index.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { ASK_BOUND_MS, createSettling, openFanout } from '../../../fanout/index.ts'

const place = (name: string) => {
  let deliver: ((result: OperationResult) => void) | undefined
  const unsubscribe = vi.fn()
  const variables: unknown[] = []
  const asked: Asked = {
    name,
    client: { subscription: (_query, given) => {
      variables.push(given)
      return { subscribe: onResult => {
        deliver = onResult
        return { unsubscribe }
      } }
    } },
  }
  return {
    asked,
    unsubscribe,
    variables,
    answer: (data: unknown, hasNext = false) => deliver?.({ data, hasNext } as OperationResult),
  }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const open = () => {
  const onSettled = vi.fn()
  const settling = createSettling(onSettled)
  const results: [string, unknown][] = []
  const fanout = openFanout({ query: 'subscription { a }', settling, onResult: (from, { data }) => {
    if (data === 'unreadable') throw Error('unreadable')
    results.push([from.name, data])
  } })
  return { fanout, settling, onSettled, results }
}

test('answers arrive one by one, and the question settles with the last', () => {
  const { fanout, settling, onSettled, results } = open()
  const [first, second] = [place('first'), place('second')]
  fanout.ask(first.asked, { id: 1 })
  fanout.ask(second.asked, { id: 2 })
  second.answer('only')
  first.answer('early', true)
  expect(settling.settled()).toBe(false)
  first.answer('final')
  expect(settling.settled()).toBe(true)
  expect(onSettled).toHaveBeenCalledTimes(1)
  expect(results).toEqual([['second', 'only'], ['first', 'early'], ['first', 'final']])
  expect(second.variables).toEqual([{ id: 2 }])
})

test('a place that throws, gives nonsense or never answers holds nobody up', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { fanout, settling, results } = open()
  const [nonsense, silent, good] = [place('nonsense'), place('silent'), place('good')]
  fanout.ask({ name: 'broken', client: { subscription: () => { throw Error('broken') } } }, {})
  expect(settling.settled()).toBe(true)
  for (const one of [nonsense, silent, good]) fanout.ask(one.asked, {})
  nonsense.answer('unreadable')
  good.answer('fine')
  expect(results).toEqual([['good', 'fine']])
  expect(error).toHaveBeenCalledTimes(2)
  expect(settling.settled()).toBe(false)
  vi.advanceTimersByTime(ASK_BOUND_MS)
  expect(settling.settled()).toBe(true)
})

test('a place asked again is asked in the stead of the first time', () => {
  const { fanout, results } = open()
  const store = place('store')
  fanout.ask(store.asked, { page: 1 })
  fanout.ask(store.asked, { page: 2 })
  expect(store.unsubscribe).toHaveBeenCalledTimes(1)
  store.answer('second')
  expect(results).toEqual([['store', 'second']])
})

test('closing ends every ask, and what still arrives is ignored', () => {
  const { fanout, settling, onSettled, results } = open()
  const store = place('store')
  fanout.ask(store.asked, {})
  settling.close()
  fanout.close()
  store.answer('late')
  expect(store.unsubscribe).toHaveBeenCalledTimes(1)
  expect(fanout.asked(store.asked)).toBe(false)
  expect(results).toEqual([])
  expect(onSettled).not.toHaveBeenCalled()
})
