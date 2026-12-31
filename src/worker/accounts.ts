import type { Account } from '../generated/schema/types.generated.ts'
import type { Source, SourceContext } from '../sources/types.ts'

import { createBus } from '../../fanout/index.ts'

const REFUSALS = { NeedsExtension: 'NEEDS_EXTENSION', NeedsVisit: 'NEEDS_VISIT', SignedOut: 'SIGNED_OUT' } as const

/** What the page is told of an ask that threw. */
export const failureOf = (error: unknown) => REFUSALS[(error as Error | undefined)?.name as keyof typeof REFUSALS] ?? 'FAILED'

/**
 * Who is signed in at each source that has accounts. A source is asked only when `check` or `link` is called for it, and
 * `keepSession` hears of everybody found there.
 */
export const createAccounts = (
  sources: readonly Source[],
  contextOf: (source: Source, signal: AbortSignal) => SourceContext,
  keepSession: (origin: string) => Promise<void> = async () => {},
) => {
  const bus = createBus<{ changed: Account }>()
  const accounts = new Map<string, Account>(sources.filter(source => source.account)
    .map(({ origin }) => [origin.id, { origin: origin.id, state: 'SIGNED_OUT', isLinked: false }]))
  const checks = new Map<string, AbortController>()

  const become = (origin: string, change: Partial<Account>) => {
    const account = { ...accounts.get(origin)!, ...change }
    accounts.set(origin, account)
    bus.emit('changed', account)
    return account
  }
  /** Who is signed in now, asked without a word to anyone. */
  const look = (origin: string, signal: AbortSignal): Promise<Pick<Account, 'state' | 'name'>> => {
    const source = sources.find(source => source.origin.id === origin)!
    return source.account!.check(contextOf(source, signal)).then(
      person => person ? { state: 'SIGNED_IN', name: person.name ?? null } : { state: 'SIGNED_OUT', name: null },
      error => ({ state: failureOf(error), name: null }),
    )
  }
  const check = async (origin: string) => {
    if (!accounts.has(origin)) return null
    checks.get(origin)?.abort()
    const { signal } = checks.set(origin, new AbortController()).get(origin)!
    become(origin, { state: 'CHECKING' })
    const found = await look(origin, signal)
    if (signal.aborted) return accounts.get(origin)!
    if (found.state === 'SIGNED_IN') keepSession(origin).catch(console.error)
    return become(origin, found)
  }

  return {
    all: () => [...accounts.values()],
    of: (origin: string) => accounts.get(origin),
    check,
    look,
    /** Whether the person wants this account in Pipe, as they chose here, in another tab or on another device. */
    link: (origin: string, isLinked: boolean) => {
      const account = accounts.get(origin)
      if (!account || account.isLinked === isLinked) return
      if (isLinked) {
        become(origin, { isLinked })
        if (account.state === 'SIGNED_OUT') void check(origin)
      } else {
        checks.get(origin)?.abort()
        become(origin, { isLinked, state: 'SIGNED_OUT', name: null })
      }
    },
    onChange: (listener: (account: Account) => void) => bus.listen('changed', listener),
  }
}

export type Accounts = ReturnType<typeof createAccounts>
