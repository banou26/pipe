import type { GameRow, Source, SourceContext } from '../types.ts'

import { askAccount } from './ask.ts'
import { soldProducts } from './catalogue.ts'
import { askFiles } from './files.ts'
import { soldAs } from './packs.ts'
import { coversOf, entryOf, fieldsOf, rowsOf, storeUrl, systemsOf } from './words.ts'

export const account: Source['account'] = {
  signInUrl: 'https://auth.gog.com/auth?client_id=46755278331571209&response_type=code&redirect_uri=https%3A%2F%2Fwww.gog.com%2Fon_login_success%3FreturnTo%3D%2Fen%2Fgames',
  // 150 bytes, and GOG sends it as HTML.
  sessionUrl: 'https://www.gog.com/robots.txt',
  domains: [
    'gog.com', 'www.gog.com', 'auth.gog.com', 'login.gog.com', 'external-accounts.gog.com',
    'accounts.google.com', 'steamcommunity.com', 'discord.com', 'login.live.com',
  ],
  check: async context => {
    const { isLoggedIn, username } = await askAccount<{ isLoggedIn: boolean, username?: string }>('/userData.json', context)
    return isLoggedIn ? { name: username } : null
  },
}

type Owned = { id: number, slug: string, title: string, image: string, worksOn: Record<string, boolean> }

const rowOf = ({ id, slug, title, image, worksOn }: Owned) => ({
  ...entryOf(id, slug, title),
  ...fieldsOf({
    covers: () => coversOf(undefined, image),
    systems: () => systemsOf(Object.keys(worksOn).filter(system => worksOn[system]).map(system => system.toLowerCase())),
  }),
  listing: { url: storeUrl(slug) },
}) satisfies GameRow

export async function* library(context: SourceContext): AsyncGenerator<GameRow[]> {
  for (let page = 1, pages = 1; page <= pages; page++) {
    const path = `/account/getFilteredProducts?hiddenFlag=0&mediaType=1&sortBy=title&page=${page}`
    const { products, totalPages } = await askAccount<{ products: Owned[], totalPages: number }>(path, context)
    pages = totalPages
    // This list tells neither price nor makers, and without them no entry of another store is found to be the same game.
    const rows = rowsOf(products, rowOf)
    const sold = await soldProducts(rows.map(({ uri }) => soldAs(uri.slice('gog:'.length))), context).catch(() => new Map<string, GameRow>())
    yield rows.map(own => {
      const row = { ...own, ...sold.get(own.uri) }
      return { ...row, listing: { ...row.listing!, isOwned: true } }
    })
  }
}

/** A browser that is signed in to GOG follows this address to the file. */
export const download = async (file: string, part: string, context: SourceContext) => {
  const [id] = file.slice('gog:'.length).split('/') as [string]
  const files = await askFiles(id, context)
  return files ? { url: `https://www.gog.com/downloads/${files.slug}/${part}` } : null
}
