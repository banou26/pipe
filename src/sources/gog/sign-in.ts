// GOG's ways in with an account of another site, as GOG made them for its own program: the person goes through one in any window of
// their browser, and whoever began it asks GOG how that went. The same ways on GOG's page need two windows that talk to each other.
import type { SignInProcess } from '../../generated/schema/types.generated.ts'
import type { SourceContext } from '../types.ts'

import { askJson } from './ask.ts'

const LOGIN = 'https://login.gog.com'
const ASKED_EVERY = 2_000

/** FKN's relay gives one answer to all who ask the same, and with it one person's sign-in to another. So no two requests are the same. */
const ask = <Answer>(path: string, context: SourceContext, method = 'GET') =>
  askJson<Answer>(`${LOGIN}/login_process/${path}?_=${crypto.randomUUID()}`, { ...context, fetch: address => context.fetch(address, { method, cache: 'no-store' }) }, 404)

export async function* signInWith(provider: string, context: SourceContext): AsyncGenerator<SignInProcess> {
  const { process_id: id, process_init_url: url } = (await ask<{ process_id: string, process_init_url: string }>(provider.toLowerCase(), context, 'POST'))!
  const { protocol, hostname } = new URL(url)
  if (protocol !== 'https:' || !hostname.endsWith('.gog.com')) throw Error(`GOG wants to sign in at ${hostname}`)
  yield { url }
  for (;;) {
    await new Promise(resolve => { setTimeout(resolve, ASKED_EVERY) })
    const answer = await ask<{ status: string, login_token?: string }>(id, context)
    // GOG forgets a sign-in after three minutes.
    if (!answer) return yield {}
    if (answer.status === 'finished' && answer.login_token) return yield { url, endUrl: `${LOGIN}/on_login_success_external?login_token=${encodeURIComponent(answer.login_token)}` }
  }
}
