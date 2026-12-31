// Stands in for src/page/sessions.ts in the browser tests. A request becomes one to this page's own server,
// `/account?<address>`, which the test answers, once somebody has signed in here.
import type { createSessions as real } from '../../src/page/sessions.ts'

import { refusal } from '../../src/sources/types.ts'

const session = (origin: string) => `fake.session.${origin}`

export const createSessions: typeof real = () => ({
  accountFetch: async (origin, input, init) => {
    if (!localStorage.getItem(session(origin))) throw refusal('SignedOut')
    return fetch(`/account?${encodeURIComponent(String(input))}`, init)
  },
  signIn: async origin => {
    localStorage.setItem(session(origin), 'yes')
    return 'authed'
  },
  keepSession: async () => {},
  signOut: async origin => { localStorage.removeItem(session(origin)) },
})
