export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** The answers that mean "ask again". Not 500, which is as often the same refusal each time. */
const RETRYABLE: ReadonlySet<number> = new Set([408, 429, 502, 503, 504, 522, 524])
const MAX_RETRIES = 3
const MAX_DELAY_MS = 15_000

const retryDelay = (attempt: number, retryAfter: string | null = null, now = Date.now()) => {
  const seconds = Number(retryAfter)
  const asked = !retryAfter ? NaN : Number.isFinite(seconds) ? seconds * 1_000 : new Date(retryAfter).getTime() - now
  return Math.min(asked > 0 ? asked : 1_000 * 2 ** attempt, MAX_DELAY_MS)
}

/** Asks again, up to three times, after a dropped connection or an answer that only means "not now". */
export const withBackoff = (
  fetch: Fetch,
  wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) }),
): Fetch =>
  async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      init?.signal?.throwIfAborted()
      const last = attempt >= MAX_RETRIES
      try {
        const response = await fetch(input, init)
        if (last || !RETRYABLE.has(response.status)) return response
        void response.body?.cancel().catch(() => {})
        await wait(retryDelay(attempt, response.headers.get('retry-after')))
      } catch (error) {
        if (last || init?.signal?.aborted) throw error
        await wait(retryDelay(attempt))
      }
    }
  }

const originOf = (input: RequestInfo | URL) => {
  try {
    return new URL(input instanceof Request ? input.url : input).origin
  } catch {
    return undefined
  }
}

/**
 * The person's own browser asks the origins of `direct`, whose CORS lets it, and `relay` asks every other. Whole origins, no
 * suffixes. A direct request carries no cookie, whatever the caller asked.
 */
export const withDirectFetch = (relay: Fetch, browser: Fetch, direct: ReadonlySet<string>): Fetch =>
  (input, init) => direct.has(originOf(input) ?? '')
    ? browser(input, { ...init, credentials: 'omit' })
    : relay(input, init)
