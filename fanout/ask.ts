export type AskState = { state: 'pending' | 'answered' } | { state: 'failed', error: unknown }

/** How long one ask may stay out before it counts as failed, so that one that never ends cannot hold a page. */
export const ASK_BOUND_MS = 30_000

/**
 * One question to many places, each in its own time. A place that throws or never ends takes nothing from the others, and
 * what it still does after its bound counts. `onState` runs each time an ask starts, ends or fails.
 */
export const openFanout = (onState: () => void) => {
  const asks = new Map<string, AskState>()
  const closed = new AbortController()
  const { signal } = closed

  /** Asks under `key`, once for all. `work` takes in the answers itself, and should end with the signal. */
  const ask = async (key: string, work: (signal: AbortSignal) => Promise<unknown>) => {
    if (asks.has(key)) return
    const become = (state: AskState) => {
      if (signal.aborted) return
      asks.set(key, state)
      onState()
    }
    become({ state: 'pending' })
    const timer = setTimeout(become, ASK_BOUND_MS, { state: 'failed', error: new DOMException('No answer in time', 'TimeoutError') })
    const end = await work(signal).then((): AskState => ({ state: 'answered' }), (error: unknown): AskState => ({ state: 'failed', error }))
    clearTimeout(timer)
    become(end)
  }

  return {
    ask,
    states: asks as ReadonlyMap<string, AskState>,
    settled: () => [...asks.values()].every(({ state }) => state !== 'pending'),
    /** Leaves every place. */
    close: () => closed.abort(),
  }
}

export type Fanout = ReturnType<typeof openFanout>
