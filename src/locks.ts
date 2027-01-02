/**
 * Runs `work` once it has the lock. A browser that keeps nothing for a site has no locks for it either, and a tab that a phone has put
 * to sleep keeps its own for ever. So then, or where the time is over, it runs without one.
 */
export const holding = async <Value>(name: string, options: LockOptions, work: (lock?: Lock | null) => Promise<Value>) => {
  let working: Promise<Value> | undefined
  const start = (lock?: Lock | null) => working ??= work(lock)
  try { return await navigator.locks.request(name, options, start) } catch { return start() }
}

/** A sign-out waits while a store renews somebody's session, or what comes of that would let them in again. */
export const renewing = <Value>(origin: string, work: (lock?: Lock | null) => Promise<Value>) => holding(`pipe.renew ${origin}`, { signal: AbortSignal.timeout(10_000) }, work)
