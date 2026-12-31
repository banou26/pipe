// With sessions.ts the only module that asks FKN for anything, so that a test can stand in for them (tests/fakes).
import type { Fetch } from '../../fanout/index.ts'

// The library's main entry brings its sockets along, and those want Node's streams.
import { fetch as cloudFetch } from '@fkn/lib/cloud/fetch'
import { fetch as extensionFetch, isExtensionExposed, promptInstall, setMissingExtensionHandler, waitForExtensionExposure } from '@fkn/lib/extension'

import { withBackoff } from '../../fanout/index.ts'
import { refusal } from '../sources/types.ts'

// FKN's card for its extension comes with a press of our own button, and never by itself.
setMissingExtensionHandler(null)
/** Settles once the extension has shown itself, or after two seconds without one. */
const looked = waitForExtensionExposure().catch(() => {})

/** The same as `hasExtension` for a press that cannot wait. */
export const isExtensionHere = isExtensionExposed

/** Whether requests can leave from the person's own connection: with FKN's extension, or in FKN Desktop, which answers as one. */
export const hasExtension = async () => {
  if (!isExtensionExposed()) await looked
  return isExtensionExposed()
}

export const addExtension = (reason: string) => promptInstall(reason)

export const relayFetch: Fetch = (input, init) => cloudFetch(input, init)

const patientFetch = withBackoff((input, init) => extensionFetch(input, init))
export const ownFetch: Fetch = async (input, init) => {
  if (!await hasExtension()) throw refusal('NeedsExtension')
  const response = await patientFetch(input, init)
  if (response.headers.get('cf-mitigated') === 'challenge') throw Error('The store wants to check its visitor first')
  return response
}
