import type { AnyVariables, DocumentInput, OperationResult } from '@urql/core'

/** One place that can be asked. `createSource` makes one, and so does a test. */
export type Asked = {
  name: string
  client: {
    subscription: (query: DocumentInput, variables: AnyVariables) => {
      subscribe: (onResult: (result: OperationResult) => void) => { unsubscribe: () => void }
    }
  }
}

/** How long one ask may stay out before it counts as settled, so that one that never ends cannot hold a page. */
export const ASK_BOUND_MS = 30_000

/** Counts the asks still out. `onSettled` runs each time the last one ends or has been out for `boundMs`. */
export const createSettling = (onSettled: () => void, boundMs = ASK_BOUND_MS) => {
  const out = new Map<() => void, ReturnType<typeof setTimeout>>()
  return {
    settled: () => !out.size,
    /** Returns what ends the ask. */
    ask: () => {
      const end = () => {
        const timer = out.get(end)
        if (timer === undefined) return
        clearTimeout(timer)
        out.delete(end)
        if (!out.size) onSettled()
      }
      out.set(end, setTimeout(end, boundMs))
      return end
    },
    /** Forgets every ask without calling `onSettled`. */
    close: () => {
      for (const timer of out.values()) clearTimeout(timer)
      out.clear()
    },
  }
}

export type Settling = ReturnType<typeof createSettling>

/**
 * One question to many places, whose answers arrive one by one. A place that throws, fails or never answers takes nothing
 * from the others.
 */
export const openFanout = <Place extends Asked>({ query, onResult, settling }: {
  query: DocumentInput
  onResult?: (place: Place, result: OperationResult) => void
  settling?: Settling
}) => {
  const joined = new Map<Place, () => void>()

  const leave = (place: Place) => {
    joined.get(place)?.()
    joined.delete(place)
  }

  /** Asks `place`, in the stead of what it was asked before. */
  const ask = (place: Place, variables: AnyVariables) => {
    leave(place)
    const settle = settling?.ask()
    let left = false
    try {
      const subscription = place.client.subscription(query, variables).subscribe(result => {
        if (left) return
        try {
          onResult?.(place, result)
        } catch (error) {
          console.error(new Error(`${place.name} gave an answer that cannot be read`, { cause: error }))
        } finally {
          if (!result.hasNext) settle?.()
        }
      })
      joined.set(place, () => {
        left = true
        subscription.unsubscribe()
        settle?.()
      })
    } catch (error) {
      console.error(new Error(`${place.name} cannot be asked`, { cause: error }))
      settle?.()
    }
  }

  return {
    ask,
    leave,
    asked: (place: Place) => joined.has(place),
    close: () => { for (const place of joined.keys()) leave(place) },
  }
}

export type Fanout<Place extends Asked> = ReturnType<typeof openFanout<Place>>
