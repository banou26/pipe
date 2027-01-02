// With sessions.ts the only module that asks FKN for anything, so that a test can stand in for them (tests/fakes).
import type { Fetch } from '../../fanout/index.ts'

// The library's main entry brings its sockets along, and those want Node's streams.
import { fetch as cloudFetch } from '@fkn/lib/cloud/fetch'
import { fetch as extensionFetch, isExtensionExposed, promptInstall, setMissingExtensionHandler, waitForExtensionExposure } from '@fkn/lib/extension'

import { withBackoff } from '../../fanout/index.ts'
import { refusal } from '../sources/types.ts'
import { letIn } from './extension.ts'

/** The person's FKN account. */
export * as account from '@fkn/lib/account'
/** What they keep there. It is large, and the first page does without it. */
export const loadFiles = () => import('@fkn/lib/cloud/fs')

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
  return letIn(await patientFetch(input, init))
}
