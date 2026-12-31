import type { Account } from '../generated/schema/types.generated.ts'
import type { Source, SourceContext } from '../sources/types.ts'

import { createBus } from '../../fanout/index.ts'

/** Who is signed in at each source that has accounts. A source is asked only when `check` is called for it. */
export const createAccounts = (sources: readonly Source[], contextOf: (source: Source, signal: AbortSignal) => SourceContext) => {
  const bus = createBus<{ changed: Account }>()
  const accounts = new Map<string, Account>(sources.filter(source => source.account)
    .map(({ origin }) => [origin.id, { origin: origin.id, state: 'SIGNED_OUT' }]))
  const checks = new Map<string, AbortController>()

  const become = (account: Account) => {
    accounts.set(account.origin, account)
    bus.emit('changed', account)
    return account
  }

  return {
    all: () => [...accounts.values()],
    of: (origin: string) => accounts.get(origin),
    check: async (origin: string) => {
      const source = sources.find(source => source.origin.id === origin)
      if (!source?.account) return null
      checks.get(origin)?.abort()
      const check = new AbortController()
      checks.set(origin, check)
      become({ origin, state: 'CHECKING' })
      const found = await source.account.check(contextOf(source, check.signal)).then(
        (person): Account => person ? { origin, state: 'SIGNED_IN', name: person.name ?? null } : { origin, state: 'SIGNED_OUT' },
        (error: Error): Account => ({ origin, state: error.name === 'SignedOut' ? 'SIGNED_OUT' : 'FAILED' }),
      )
      return check.signal.aborted ? accounts.get(origin)! : become(found)
    },
    onChange: (listener: (account: Account) => void) => bus.listen('changed', listener),
  }
}

export type Accounts = ReturnType<typeof createAccounts>
