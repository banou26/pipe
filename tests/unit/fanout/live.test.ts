import { expect, test, vi } from 'vite-plus/test'

import { createBus, createWakes, liveAnswers } from '../../../fanout/index.ts'

type Events = { changed: { uris: string[] } }

const setup = ({ batchMs }: { batchMs?: () => number } = {}) => {
  const bus = createBus<Events>()
  const abort = new AbortController()
  const close = vi.fn()
  const wakes = createWakes(wake => bus.listen('changed', wake), { signal: abort.signal, batchMs })
  return { bus, abort, close, wakes }
}

test('a live question answers at once, and again only when its answer changed', async () => {
  const { bus, abort, close, wakes } = setup()
  let count = 1
  const read = vi.fn(() => ({ count }))
  const answers = liveAnswers(wakes, read, close)

  expect((await answers.next()).value).toEqual({ count: 1 })
  const second = answers.next()
  bus.emit('changed', { uris: [] })
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  count = 2
  bus.emit('changed', { uris: [] })
  expect((await second).value).toEqual({ count: 2 })

  const last = answers.next()
  abort.abort()
  expect((await last).done).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
})

test('a change while nobody waits is not lost, and many of them are one wake', async () => {
  const { bus, wakes, abort } = setup()
  for (let change = 0; change < 5; change++) bus.emit('changed', { uris: [] })
  await new Promise(resolve => setTimeout(resolve, 5))
  expect((await wakes.next()).done).toBe(false)
  const next = vi.fn()
  void wakes.next().then(next)
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(next).not.toHaveBeenCalled()
  abort.abort()
})

test('a stream of changes cannot hold a wake back', async () => {
  vi.useFakeTimers()
  try {
    const { bus, wakes, abort } = setup({ batchMs: () => 100 })
    const woken = vi.fn()
    void wakes.next().then(woken)
    for (let elapsed = 0; elapsed < 200; elapsed += 20) {
      bus.emit('changed', { uris: [] })
      await vi.advanceTimersByTimeAsync(20)
    }
    expect(woken).toHaveBeenCalledTimes(1)
    abort.abort()
  } finally {
    vi.useRealTimers()
  }
})

test('nothing listens any more once the asker left', async () => {
  const { bus, wakes, close } = setup()
  const answers = liveAnswers(wakes, () => 1, close)
  await answers.next()
  await answers.return(undefined)
  expect(close).toHaveBeenCalledTimes(1)
  expect(await wakes.next()).toEqual({ value: undefined, done: true })
  bus.emit('changed', { uris: [] })
  expect(await wakes.next()).toEqual({ value: undefined, done: true })
})

test('an asker already gone is never waited for, and leaves no listener', async () => {
  const unsubscribe = vi.fn()
  const wakes = createWakes(() => unsubscribe, { signal: AbortSignal.abort() })
  expect((await wakes.next()).done).toBe(true)
  await wakes.return!()
  expect(unsubscribe).toHaveBeenCalledTimes(1)
})
