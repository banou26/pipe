// Stands in for src/page/fkn.ts in the browser tests (vite.config.ts, mode `fake`). A request becomes one to this page's own
// server, `/relay?<address>` or `/own?<address>`, and the test answers it.
import type { Fetch } from '../../fanout/index.ts'

import { letIn } from '../../src/page/extension.ts'
import { refusal } from '../../src/sources/types.ts'

const EXTENSION = 'fake.extension'
const asked = (way: 'relay' | 'own'): Fetch => (input, init) => fetch(`/${way}?${encodeURIComponent(String(input))}`, init)

export const isExtensionHere = () => localStorage.getItem(EXTENSION) !== null
export const hasExtension = async () => isExtensionHere()
export const addExtension = async (_reason: string) => {
  localStorage.setItem(EXTENSION, 'yes')
  return true
}

export const relayFetch = asked('relay')
export const ownFetch: Fetch = async (...request) => {
  if (!await hasExtension()) throw refusal('NeedsExtension')
  return letIn(await asked('own')(...request))
}
