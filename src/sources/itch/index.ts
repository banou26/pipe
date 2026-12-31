import type { GameRow, Source } from '../types.ts'

import { cardRow, dataRow } from './data.ts'
import { download } from './files.ts'
import { account, library } from './library.ts'
import { pageRow } from './page.ts'
import { addressOf } from './read.ts'
import { search } from './search.ts'
import { shelf } from './shelf.ts'

/** A renamed game answers under its new name, and has to be found by the one it was asked for. */
const askedAs = (id: string, row: GameRow) => ({ ...row, ids: [...new Set([...row.ids!, id])] })

const AT_ONCE = 6

export const itch: Source = {
  origin: { id: 'itch', name: 'itch.io', url: 'https://itch.io', isStore: true },
  isDirect: ({ hostname, pathname }) =>
    hostname === 'itch.io' ? /^\/games(\/.+)?\.xml$/.test(pathname) : hostname.endsWith('.itch.io') && pathname.endsWith('/data.json'),
  asksFor: ids => {
    const id = ids.find(id => id.startsWith('itch:')) ?? ids.find(id => /^itch-id:\d+$/.test(id))
    return id ? [id] : []
  },
  game: async function* (id, context) {
    const card = id.startsWith('itch-id:') ? await cardRow(id.slice('itch-id:'.length), context) : undefined
    if (card) yield askedAs(id, card)
    const address = addressOf(card?.uri ?? id)
    if (!address) return

    const [data, page] = [dataRow(address, context), pageRow(address, context)]
    const first = await Promise.any([data, page]).catch(() => data)
    if (!first) return
    yield askedAs(id, first)
    const last = await page.catch((error: Error) => { if (error.name === 'NeedsExtension') throw error })
    if (last && last !== first) yield askedAs(id, { ...last, covers: last.covers?.map(cover => ({ ...cover, preview: first.covers?.[0]?.url })) })
  },
  gamePage: async (question, context) =>
    !question.search ? shelf(question, context) : question.page === 1 ? search(question.search, context) : null,
  cards: async function* (uris, context) {
    for (let start = 0; start < uris.length; start += AT_ONCE) {
      yield (await Promise.all(uris.slice(start, start + AT_ONCE).map(async uri => {
        const row = await dataRow(addressOf(uri)!, context)
        return row ? [askedAs(uri, row)] : []
      }))).flat()
    }
  },
  account,
  library,
  download,
}
