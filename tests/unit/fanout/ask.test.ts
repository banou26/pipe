import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { ASK_BOUND_MS, openFanout } from '../../../fanout/index.ts'

const open = () => {
  const onState = vi.fn()
  const fanout = openFanout(onState)
  /** Asks a place that ends when the test says so. */
  const ask = (key: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const work = vi.fn((_signal: AbortSignal) => promise)
    void fanout.ask(key, work)
    return { end: resolve, fail: reject, work }
  }
  return { fanout, onState, ask, state: (key: string) => fanout.states.get(key) }
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('the question settles with the last place, and one that throws takes nothing from the others', async () => {
  const { fanout, ask, state } = open()
  const [first, second] = [ask('first'), ask('second')]
  void fanout.ask('broken', async () => { throw Error('broken') })
  second.end()
  await flush()
  expect([state('first'), state('second'), state('broken')]).toMatchObject([{ state: 'pending' }, { state: 'answered' }, { state: 'failed', error: { message: 'broken' } }])
  expect(fanout.settled()).toBe(false)
  first.fail(Error('gone'))
  await flush()
  expect(state('first')).toMatchObject({ state: 'failed', error: { message: 'gone' } })
  expect(fanout.settled()).toBe(true)
})

test('a place that never ends holds nobody longer than its bound, and may still answer', async () => {
  const { fanout, ask, state } = open()
  const silent = ask('silent')
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS - 1)
  expect(fanout.settled()).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(state('silent')).toMatchObject({ state: 'failed', error: { name: 'TimeoutError' } })
  silent.end()
  await flush()
  expect(state('silent')).toMatchObject({ state: 'answered' })
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS)
  expect(state('silent')).toMatchObject({ state: 'answered' })
})

test('a place that ended in time has not failed once its bound is over', async () => {
  const { ask, state } = open()
  ask('quick').end()
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS)
  expect(state('quick')).toMatchObject({ state: 'answered' })
})

test('a place is asked once, every start and end is told, and nothing after closing', async () => {
  const { fanout, onState, ask } = open()
  const [store, again] = [ask('store'), ask('store')]
  expect(again.work).not.toHaveBeenCalled()
  expect(onState).toHaveBeenCalledTimes(1)
  store.end()
  await flush()
  expect(onState).toHaveBeenCalledTimes(2)
  const other = ask('other')
  fanout.close()
  onState.mockClear()
  expect(other.work.mock.calls[0]![0].aborted).toBe(true)
  other.fail(Error('late'))
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS)
  expect(onState).not.toHaveBeenCalled()
})
