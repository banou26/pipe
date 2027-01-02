import type { GameRow, Source, SourceContext } from '../types.ts'

import { refusal } from '../types.ts'
import { cellsOf } from './search.ts'

/** Undefined for somebody who is not signed in. */
const purchases = async (page: number, { accountFetch }: SourceContext) => {
  // To somebody signed out the answer names the sign-in page, and without this header it is that page.
  const response = await accountFetch(`https://itch.io/my-purchases?page=${page}&format=json`, { headers: { accept: 'application/json' } })
  const answer = await response.json().catch(() => ({})) as { num_items?: number, content: string, login_url?: string }
  if (answer.login_url) return undefined
  if (answer.num_items === undefined) throw Error(`itch.io answered ${response.status}`)
  return answer
}

export const account: Source['account'] = {
  signInUrl: 'https://itch.io/login',
  // The sign-in page has a check of Cloudflare and a way in with GitHub. It has one of Google too, whose cookies may be those of a sign-in to GOG.
  domains: ['itch.io', 'challenges.cloudflare.com', 'github.com'],
  marker: '.user_panel_widget:not(:has([data-label="log_in"]))',
  // On a page of its own before the form.
  captcha: 'html:not(:has([type=password])) [name="cf-turnstile-response"]',
  check: async context => await purchases(1, context) ? {} : null,
}

export const library = async function* (context: SourceContext): AsyncGenerator<GameRow[]> {
  for (let page = 1; ; page++) {
    const answer = await purchases(page, context)
    if (!answer) throw refusal('SignedOut')
    if (!answer.num_items) return
    const games = cellsOf(answer.content)
    // An empty library takes the games of the last one away, so cards that nobody can read must not look like one.
    if (page === 1 && !games.length) throw Error('itch.io shows purchases of another form')
    yield games.map(row => ({ ...row, listing: { ...row.listing!, isOwned: true } }))
  }
}
