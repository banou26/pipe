import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { ASK_BOUND_MS, openFanout } from '../../../fanout/index.ts'

/** A place whose answers the test gives by hand. */
const place = () => {
  const queue: (IteratorResult<string> | Error)[] = []
  let wake = () => {}
  const push = (next: IteratorResult<string> | Error) => { queue.push(next); wake() }
  let signal: AbortSignal | undefined
  const answers = async function* (given: AbortSignal) {
    signal = given
    for (;;) {
      while (!queue.length) await new Promise<void>(resolve => { wake = resolve })
      const next = queue.shift()!
      if (next instanceof Error) throw next
      if (next.done) return
      yield next.value
    }
  }
  return {
    answers,
    answer: (value: string) => push({ value, done: false }),
    end: () => push({ value: undefined, done: true }),
    fail: (error: Error) => push(error),
    left: () => signal?.aborted,
  }
}

const open = () => {
  const answers: [string, string][] = []
  const onState = vi.fn()
  const fanout = openFanout<string>({ onAnswer: (key, answer) => { answers.push([key, answer]) }, onState })
  return { fanout, answers, onState, state: (key: string) => fanout.states().find(([asked]) => asked === key)?.[1] }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('answers arrive one by one, and the question settles with the last place', async () => {
  const { fanout, answers, state } = open()
  const [first, second] = [place(), place()]
  fanout.ask('first', first.answers)
  fanout.ask('second', second.answers)
  second.answer('only')
  second.end()
  first.answer('early')
  await flush()
  expect(answers).toEqual([['second', 'only'], ['first', 'early']])
  expect(state('second')).toMatchObject({ state: 'answered' })
  expect(fanout.settled()).toBe(false)
  first.answer('final')
  first.end()
  await flush()
  expect(answers.at(-1)).toEqual(['first', 'final'])
  expect(fanout.settled()).toBe(true)
})

test('a place that throws, at once or later, takes nothing from the others', async () => {
  const { fanout, answers, state } = open()
  const [late, good] = [place(), place()]
  fanout.ask('broken', () => { throw Error('broken') })
  fanout.ask('late', late.answers)
  fanout.ask('good', good.answers)
  late.answer('something')
  late.fail(Error('gone'))
  good.answer('fine')
  good.end()
  await flush()
  expect(answers).toEqual([['late', 'something'], ['good', 'fine']])
  expect(state('broken')).toMatchObject({ state: 'failed', error: { message: 'broken' } })
  expect(state('late')).toMatchObject({ state: 'failed', error: { message: 'gone' } })
  expect(state('good')).toMatchObject({ state: 'answered' })
})

test('a place that never ends holds nobody longer than its bound, and may still answer', async () => {
  const { fanout, answers, state } = open()
  const silent = place()
  fanout.ask('silent', silent.answers)
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS - 1)
  expect(fanout.settled()).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(state('silent')).toMatchObject({ state: 'failed', error: { name: 'TimeoutError' } })
  silent.answer('at last')
  silent.end()
  await flush()
  expect(answers).toEqual([['silent', 'at last']])
  expect(state('silent')).toMatchObject({ state: 'answered' })
})

test('a place asked again is asked in the stead of the first time', async () => {
  const { fanout, answers, state } = open()
  const [first, second, last] = [place(), place(), place()]
  for (const { answers } of [first, second, last]) {
    fanout.ask('store', answers)
    await flush()
  }
  expect([first.left(), second.left(), last.left()]).toEqual([true, true, false])
  first.answer('old')
  second.fail(Error('old'))
  last.answer('new')
  await flush()
  expect(answers).toEqual([['store', 'new']])
  expect(state('store')).toMatchObject({ state: 'pending' })
})

test('every start, end and failure is told, and nothing after closing', async () => {
  const { fanout, answers, onState } = open()
  const store = place()
  fanout.ask('store', store.answers)
  expect(onState).toHaveBeenCalledTimes(1)
  store.end()
  await flush()
  expect(onState).toHaveBeenCalledTimes(2)
  const other = place()
  fanout.ask('other', other.answers)
  await flush()
  fanout.close()
  onState.mockClear()
  other.answer('late')
  other.fail(Error('late'))
  await vi.advanceTimersByTimeAsync(ASK_BOUND_MS)
  expect(other.left()).toBe(true)
  expect(fanout.asked('other')).toBe(false)
  expect(answers).toEqual([])
  expect(onState).not.toHaveBeenCalled()
})
