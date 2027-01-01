import { ASK_BOUND_MS } from './ask.ts'

export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** The answers that mean "ask again". Not 500, which is as often the same refusal each time. */
const RETRYABLE: ReadonlySet<number> = new Set([408, 429, 502, 503, 504, 522, 524])
const MAX_RETRIES = 3
/** A site that asks for a longer wait is not asked again here. */
const MAX_DELAY_MS = 15_000

const retryDelay = (attempt: number, retryAfter: string | null = null, now = Date.now()) => {
  const seconds = Number(retryAfter)
  const asked = !retryAfter ? NaN : Number.isFinite(seconds) ? seconds * 1_000 : new Date(retryAfter).getTime() - now
  return asked > 0 ? asked : 1_000 * 2 ** attempt
}

const urlOf = (input: RequestInfo | URL) => {
  try {
    return new URL(input instanceof Request ? input.url : input)
  } catch {
    return undefined
  }
}

/**
 * The same question with a parameter of its own, since FKN's relay repeats an error for a minute. As text, because a URL does
 * not get from a worker to its page.
 */
const anew = (input: RequestInfo | URL): RequestInfo | URL => {
  const url = urlOf(input)
  url?.searchParams.set('_', crypto.randomUUID())
  return url ? input instanceof Request ? new Request(url, input) : url.href : input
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
        const response = await fetch(attempt ? anew(input) : input, init)
        const delay = retryDelay(attempt, response.headers.get('retry-after'))
        if (last || delay > MAX_DELAY_MS || !RETRYABLE.has(response.status)) return response
        void response.body?.cancel().catch(() => {})
        await wait(delay)
      } catch (error) {
        if (last || init?.signal?.aborted) throw error
        await wait(retryDelay(attempt))
      }
    }
  }

/** Gives an answer that only means "not now", whatever its status, one that is asked again and not kept. */
export const withBusy = (fetch: Fetch, isBusy: (answer: Response) => boolean): Fetch => async (input, init) => {
  const answer = await fetch(input, init)
  return isBusy(answer) ? new Response(null, { status: 503 }) : answer
}

/**
 * The person's own browser asks what `isDirect` names, where CORS lets it, and `relay` asks the rest. A direct request
 * carries no cookie, whatever the caller asked.
 */
export const withDirectFetch = (relay: Fetch, browser: Fetch, isDirect: (url: URL) => boolean): Fetch =>
  (input, init) => {
    const url = urlOf(input)
    return url && isDirect(url) ? browser(input, { ...init, credentials: 'omit' }) : relay(input, init)
  }

/** Once all of it is here, so that an answer whose connection breaks off is a failure. */
const whole = async (answer: Response) => answer.body ? new Response(await answer.arrayBuffer(), answer) : answer

/**
 * Keeps what a GET answered for `keepMs`, and gives those who ask for the same address at once the same request. An asker
 * who leaves does not stop it for the others. A failure is not kept, nor is what was asked with `no-store`, and a request that
 * hangs no longer than an ask may.
 */
export const withMemory = (fetch: Fetch, { keepMs = 10 * 60_000, most = 300 } = {}): Fetch => {
  const kept = new Map<string, { until: number, response: Promise<Response> }>()
  return async (input, init) => {
    const { signal, ...asked } = init ?? {}
    signal?.throwIfAborted()
    if (input instanceof Request || (asked.method ?? 'GET') !== 'GET' || asked.cache === 'no-store') return fetch(input, init)

    const key = JSON.stringify([String(input), [...new Headers(asked.headers)]])
    let entry = kept.get(key)
    if (!entry || entry.until < Date.now()) {
      const response = fetch(input, asked).then(whole)
      const made = entry = { until: Date.now() + ASK_BOUND_MS, response }
      const forget = () => { if (kept.get(key) === made) kept.delete(key) }
      response.then(({ ok }) => {
        if (ok) made.until = Date.now() + keepMs
        else forget()
      }, forget)
      kept.delete(key)
      kept.set(key, made)
      if (kept.size > most) kept.delete(kept.keys().next().value!)
    }
    const left = signal && new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true })
    })
    return (await Promise.race([entry.response, ...left ? [left] : []])).clone()
  }
}
