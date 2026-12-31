export type Wakes = AsyncIterableIterator<void> & { wake: () => void }

/**
 * Yields once for everything that called `wake` since the last yield, `batchMs()` after the first of it. It ends with `signal`, which
 * a generator waiting on it needs: a `return()` alone stays queued behind the wait.
 */
export const createWakes = (
  subscribe: (wake: () => void) => () => void,
  { signal, batchMs = () => 0 }: { signal?: AbortSignal, batchMs?: () => number } = {},
): Wakes => {
  let woken = false
  let ended = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let deliver: ((result: IteratorResult<void>) => void) | undefined

  const settle = (done: boolean) => {
    deliver?.({ value: undefined, done })
    deliver = undefined
  }
  const fire = () => {
    timer = undefined
    if (deliver) settle(false)
    else woken = true
  }
  const wake = () => {
    if (!ended) timer ??= setTimeout(fire, batchMs())
  }
  const unsubscribe = subscribe(wake)
  const end = () => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    unsubscribe()
    signal?.removeEventListener('abort', end)
    settle(true)
  }
  signal?.addEventListener('abort', end)
  if (signal?.aborted) end()

  return {
    next: () => {
      if (ended) return Promise.resolve({ value: undefined, done: true })
      if (!woken) return new Promise(resolve => { deliver = resolve })
      woken = false
      return Promise.resolve({ value: undefined, done: false })
    },
    return: () => {
      end()
      return Promise.resolve({ value: undefined, done: true })
    },
    [Symbol.asyncIterator]() { return this },
    wake,
  }
}

/**
 * The answers of a live question: `read()` now and after every wake, each only when it differs from the one before.
 * Undefined is no answer yet. `close` runs once, when the asker leaves or `wakes` ends.
 */
export async function* liveAnswers<Answer>(wakes: Wakes, read: () => Answer | undefined, close: () => void): AsyncGenerator<Answer> {
  try {
    let last: string | undefined
    do {
      const answer = read()
      const text = JSON.stringify(answer)
      if (answer === undefined || text === last) continue
      last = text
      yield answer
    } while (!(await wakes.next()).done)
  } finally {
    void wakes.return?.()
    close()
  }
}
