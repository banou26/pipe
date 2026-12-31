import type { GameRow, Source } from '../types.ts'

import { cardRow, dataRow } from './data.ts'
import { download } from './files.ts'
import { account, library } from './library.ts'
import { pageRow } from './page.ts'
import { addressOf } from './read.ts'
import { search } from './search.ts'
import { shelf } from './shelf.ts'

export const itch: Source = {
  origin: { id: 'itch', name: 'itch.io', url: 'https://itch.io', isStore: true },
  isDirect: ({ hostname, pathname }) =>
    hostname === 'itch.io' ? /^\/games(\/.+)?\.xml$/.test(pathname) : hostname.endsWith('.itch.io') && pathname.endsWith('/data.json'),
  asksFor: ids => {
    const id = ids.find(id => id.startsWith('itch:')) ?? ids.find(id => /^itch-id:\d+$/.test(id))
    return id ? [id] : []
  },
  game: async function* (id, context) {
    // A renamed game answers under its new name, and has to be found by the one it was asked for.
    const known = (row: GameRow) => ({ ...row, ids: [...new Set([...row.ids!, id])] })

    const card = id.startsWith('itch-id:') ? await cardRow(id.slice('itch-id:'.length), context) : undefined
    if (card) yield known(card)
    const address = addressOf(card?.uri ?? id)
    if (!address) return

    const [data, page] = [dataRow(address, context), pageRow(address, context)]
    const first = await Promise.any([data, page]).catch(() => data)
    if (!first) return
    yield known(first)
    const last = await page.catch((error: Error) => { if (error.name === 'NeedsExtension') throw error })
    if (last && last !== first) yield known({ ...last, covers: last.covers?.map(cover => ({ ...cover, preview: first.covers?.[0]?.url })) })
  },
  gamePage: async (question, context) =>
    !question.search ? shelf(question, context) : question.page === 1 ? search(question.search, context) : null,
  account,
  library,
  download,
}
