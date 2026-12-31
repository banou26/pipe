import type { SourceContext } from '../types.ts'

import { refusal } from '../types.ts'

const failure = (address: string, { status }: Response) => Error(`${new URL(address).host} answered ${status}`)

/** A JSON answer, or undefined for the status by which this address says that it has nothing. */
export const askJson = async <Answer>(address: string, { fetch }: SourceContext, missing?: number): Promise<Answer | undefined> => {
  const response = await fetch(address)
  if (response.status === missing) return undefined
  if (!response.ok) throw failure(address, response)
  return await response.json() as Answer
}

/** What www.gog.com answers the person signed in there. */
export const askAccount = async <Answer>(path: string, { accountFetch }: SourceContext): Promise<Answer> => {
  const address = `https://www.gog.com${path}`
  // Without this header GOG sends whoever is signed out to a page of HTML, with status 200.
  const response = await accountFetch(address, { headers: { accept: 'application/json' } })
  if (response.status === 403 || (response.ok && response.headers.get('content-type')?.includes('html'))) throw refusal('SignedOut')
  if (!response.ok) throw failure(address, response)
  return await response.json() as Answer
}
