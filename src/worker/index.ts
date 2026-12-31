import type { PageFunctions } from './server.ts'

import { expose } from 'osra'

import { gamesdb } from '../sources/gamesdb.ts'
import { gog } from '../sources/gog/index.ts'
import { itch } from '../sources/itch/index.ts'
import knownIds from './known-ids.tsv?url'
import { createServer } from './server.ts'

const server = createServer({
  sources: [gog, itch, gamesdb],
  page: {
    relayFetch: async (...request) => (await page).relayFetch(...request),
    ownFetch: async (...request) => (await page).ownFetch(...request),
    accountFetch: async (...request) => (await page).accountFetch(...request),
    keepSession: async origin => (await page).keepSession(origin),
    keepChoices: async text => (await page).keepChoices(text),
  },
})

const functions = {
  handleRequest: server.handleRequest,
  learnChoices: server.learnChoices,
  isSignedIn: server.isSignedIn,
  places: server.places,
}
export type WorkerFunctions = typeof functions

const page = expose<PageFunctions>(functions, { transport: globalThis, key: 'pipe' })

void fetch(knownIds).then(response => response.text()).then(server.learnIds)
