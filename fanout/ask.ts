export type AskState = { state: 'pending' | 'answered' } | { state: 'failed', error: unknown }

/** How long one ask may stay out before it counts as failed, so that one that never ends cannot hold a page. */
export const ASK_BOUND_MS = 30_000

/**
 * One question to many places, whose answers arrive one by one. A place that throws or never ends takes nothing from the
 * others. An answer that comes after its place's bound still counts.
 */
export const openFanout = <Answer>({ onAnswer, onState, boundMs = ASK_BOUND_MS }: {
  onAnswer: (key: string, answer: Answer) => void
  /** Runs each time an ask starts, ends or fails. */
  onState: () => void
  boundMs?: number
}) => {
  const asks = new Map<string, AskState & { leave: () => void }>()

  /** Asks under `key`, in the stead of what was asked under it before. `answers` should end its work with the signal. */
  const ask = (key: string, answers: (signal: AbortSignal) => AsyncIterable<Answer>) => {
    asks.get(key)?.leave()
    const controller = new AbortController()
    const leave = () => {
      clearTimeout(timer)
      controller.abort()
    }
    const become = (next: AskState) => {
      if (controller.signal.aborted) return
      clearTimeout(timer)
      asks.set(key, { ...next, leave })
      onState()
    }
    const timer = setTimeout(() => become({ state: 'failed', error: new DOMException('No answer in time', 'TimeoutError') }), boundMs)
    asks.set(key, { state: 'pending', leave })
    onState()
    void (async () => {
      try {
        for await (const answer of answers(controller.signal)) {
          if (controller.signal.aborted) return
          onAnswer(key, answer)
        }
        become({ state: 'answered' })
      } catch (error) {
        become({ state: 'failed', error })
      }
    })()
  }

  return {
    ask,
    asked: (key: string) => asks.has(key),
    states: (): [string, AskState][] => [...asks],
    settled: () => [...asks.values()].every(({ state }) => state !== 'pending'),
    /** Leaves every place. Nothing is called after it. */
    close: () => {
      for (const { leave } of asks.values()) leave()
      asks.clear()
    },
  }
}

export type Fanout<Answer> = ReturnType<typeof openFanout<Answer>>
