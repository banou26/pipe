/**
 * The answers of a live question. `open` starts it and tells how to read its answer: once now and again after every `wake`,
 * `batchMs()` after the first of many, and each is given on only when it differs from the one before. Undefined is no answer
 * yet. `close` runs once, when the asker leaves.
 */
export async function* liveAnswers<Answer>(
  open: (wake: () => void) => { read: () => Answer | undefined | Promise<Answer | undefined>, close: () => void },
  { signal, batchMs = () => 0 }: { signal: AbortSignal, batchMs?: () => number },
): AsyncGenerator<Answer> {
  let woken = Promise.withResolvers<void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const { read, close } = open(() => { timer ??= setTimeout(() => { timer = undefined; woken.resolve() }, batchMs()) })
  // A `return()` alone stays queued behind the wait.
  const leave = () => woken.resolve()
  signal.addEventListener('abort', leave)
  try {
    let last: string | undefined
    while (!signal.aborted) {
      const answer = await read()
      const text = JSON.stringify(answer)
      if (answer !== undefined && text !== last) {
        last = text
        yield answer
      }
      await woken.promise
      woken = Promise.withResolvers()
    }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', leave)
    close()
  }
}
