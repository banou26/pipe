// The only module that asks FKN for anything, so that a test can stand in for it (tests/fakes/fkn.ts).
import type { Fetch } from '../../fanout/index.ts'

import { cloud, extension, isExtensionExposed, promptInstall } from '@fkn/lib'

import { withBackoff } from '../../fanout/index.ts'
import { refusal } from '../sources/types.ts'

/** FKN's extension shows itself up to a moment after the page has loaded. */
const looked = (async () => {
  if (document.readyState !== 'complete') await new Promise(resolve => window.addEventListener('load', resolve, { once: true }))
  if (!isExtensionExposed()) await new Promise(resolve => setTimeout(resolve, 300))
})()

/** Whether requests can leave from the person's own connection: with FKN's extension, or in FKN Desktop, which answers as one. */
export const hasExtension = async () => {
  if (!isExtensionExposed()) await looked
  return isExtensionExposed()
}

export const addExtension = (reason: string) => promptInstall(reason)

export const relayFetch: Fetch = (input, init) => cloud.fetch(input, init)

const extensionFetch = withBackoff((input, init) => extension.fetch(input, init))
export const ownFetch: Fetch = async (input, init) => {
  if (!await hasExtension()) throw refusal('NeedsExtension')
  const response = await extensionFetch(input, init)
  if (response.headers.get('cf-mitigated') === 'challenge') throw Error('The store wants to check its visitor first')
  return response
}
