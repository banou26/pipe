import { expect, test, vi } from 'vite-plus/test'

import { createBus, liveAnswers } from '../../../fanout/index.ts'

const setup = (read: () => unknown, batchMs = 0) => {
  const bus = createBus<{ changed: undefined }>()
  const abort = new AbortController()
  const close = vi.fn()
  const answers = liveAnswers(wake => {
    const stop = bus.listen('changed', wake)
    return { read, close: () => { stop(); close() } }
  }, { signal: abort.signal, batchMs: () => batchMs })
  return { answers, abort, close, change: () => bus.emit('changed', undefined) }
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

test('a live question answers at once, and again only when its answer changed', async () => {
  let count = 1
  const read = vi.fn(() => ({ count }))
  const { answers, abort, close, change } = setup(read)
  expect((await answers.next()).value).toEqual({ count: 1 })
  const second = answers.next()
  change()
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  count = 2
  change()
  expect((await second).value).toEqual({ count: 2 })

  const last = answers.next()
  abort.abort()
  expect((await last).done).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
})

test('an answer that takes time to read is waited for, each time', async () => {
  let count = 1
  const { answers, abort, change } = setup(async () => { await wait(1); return count })
  expect((await answers.next()).value).toBe(1)
  count = 2
  change()
  expect((await answers.next()).value).toBe(2)
  abort.abort()
})

test('a change while nobody waits is not lost, and many of them are one more look', async () => {
  let count = 1
  const read = vi.fn(() => count)
  const { answers, abort, change } = setup(read)
  await answers.next()
  for (count = 2; count < 7; count++) change()
  await wait(5)
  expect((await answers.next()).value).toBe(7)
  void answers.next()
  await wait(20)
  expect(read).toHaveBeenCalledTimes(2)
  abort.abort()
})

test('a stream of changes cannot hold an answer back', async () => {
  vi.useFakeTimers()
  try {
    let count = 0
    const { answers, abort, change } = setup(() => count, 100)
    await answers.next()
    const given = vi.fn()
    void answers.next().then(given)
    for (let elapsed = 0; elapsed < 200; elapsed += 20) {
      count++
      change()
      await vi.advanceTimersByTimeAsync(20)
    }
    expect(given).toHaveBeenCalledTimes(1)
    abort.abort()
  } finally {
    vi.useRealTimers()
  }
})

test('nothing is read any more once the asker left, and one who leaves before the first answer starts nothing', async () => {
  const read = vi.fn(() => 1)
  const { answers, close, change } = setup(read)
  await answers.next()
  await answers.return(undefined)
  change()
  await wait(5)
  expect([close, read].map(({ mock }) => mock.calls.length)).toEqual([1, 1])
  const open = vi.fn()
  await liveAnswers(open, { signal: new AbortController().signal }).return(undefined)
  expect(open).not.toHaveBeenCalled()
})
