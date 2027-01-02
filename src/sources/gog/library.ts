import type { GameRow, Source, SourceContext } from '../types.ts'

import { fieldsOf } from '../fields.ts'
import { askAccount } from './ask.ts'
import { cards } from './catalogue.ts'
import { askFiles } from './files.ts'
import { coversOf, entryOf, rowsOf, storeUrl, systemsOf } from './words.ts'

export const account: Source['account'] = {
  signInUrl: 'https://auth.gog.com/auth?client_id=46755278331571209&response_type=code&redirect_uri=https%3A%2F%2Fwww.gog.com%2Fon_login_success%3FreturnTo%3D%2Fen%2Fgames',
  domains: [
    'gog.com', 'www.gog.com', 'auth.gog.com', 'login.gog.com',
    // The ways in with Google, Steam, Discord and Xbox.
    'accounts.google.com', 'www.youtube.com', 'steamcommunity.com', 'store.steampowered.com', 'steam.tv', 'discord.com', 'login.live.com',
  ],
  // The form holds its button back until its captcha has passed.
  captcha: '#login_login:disabled',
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
    const sold = (await Array.fromAsync(cards(rows.map(({ uri }) => uri), context)).catch(() => [])).flat()
    yield rows.map(own => {
      const row = { ...own, ...sold.find(({ uri }) => uri === own.uri) }
      return { ...row, listing: { ...row.listing!, isOwned: true } }
    })
  }
}

/** A browser that is signed in at GOG gets the file there, and any other GOG's sign-in. */
export const download = async (file: string, part: string, context: SourceContext) => {
  const [id] = file.slice('gog:'.length).split('/') as [string]
  const files = await askFiles(id, context)
  return files ? { url: `https://www.gog.com/downloads/${files.slug}/${part}`, isPage: true } : null
}
