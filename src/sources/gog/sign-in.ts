// GOG's ways in with an account of another site, as GOG made them for its own program: the person goes through one in any window of
// their browser, and whoever began it asks GOG how that went. The same ways on GOG's page need two windows that talk to each other.
import type { SignInProcess } from '../../generated/schema/types.generated.ts'
import type { SourceContext } from '../types.ts'

import { askJson } from './ask.ts'

const LOGIN = 'https://login.gog.com'
const ASKED_EVERY = 2_000
/** After three minutes GOG has forgotten a sign-in. */
const KEPT_FOR = 180_000

/** While the person is at the other site their browser may put Pipe to sleep, and then a request can end without a word. */
const ANSWERED_WITHIN = 15_000

/** FKN's relay gives one answer to all who ask the same, and with it one person's sign-in to another. So no two requests are the same. */
const ask = async <Answer>(path: string, context: SourceContext, method = 'GET') => (await Promise.race([
  askJson<Answer>(`${LOGIN}/login_process/${path}?_=${crypto.randomUUID()}`, { ...context, fetch: address => context.fetch(address, { method, cache: 'no-store' }) }),
  new Promise<never>((_resolve, reject) => { setTimeout(() => reject(Error('GOG did not answer')), ANSWERED_WITHIN) }),
]))!

export async function* signInWith(provider: string, context: SourceContext): AsyncGenerator<SignInProcess> {
  const { process_id: id, process_init_url: url } = await ask<{ process_id: string, process_init_url: string }>(provider.toLowerCase(), context, 'POST')
  const { protocol, hostname } = new URL(url)
  if (protocol !== 'https:' || !hostname.endsWith('.gog.com')) throw Error(`GOG wants to sign in at ${hostname}`)
  yield { url }
  for (const until = Date.now() + KEPT_FOR; Date.now() < until;) {
    await new Promise(resolve => { setTimeout(resolve, ASKED_EVERY) })
    // One answer that does not come says nothing of the person, and is asked for again.
    const token = await ask<{ login_token?: string }>(id, context).then(answer => answer.login_token, (error: Error) => {
      if (error.name === 'AbortError') throw error
    })
    if (token) return yield { url, endUrl: `${LOGIN}/on_login_success_external?login_token=${encodeURIComponent(token)}` }
  }
  yield {}
}
