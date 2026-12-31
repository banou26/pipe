import type { Element } from '../html.ts'
import type { GameRow, SourceContext } from '../types.ts'

import { all, attribute, one, parseHtml, textOf } from '../html.ts'
import { addressOf, amountOf, coverOf, currencyOf, idsOf, isDemo, priceOf, ratingOf, systemsOf, textAt, uriOf } from './read.ts'

const priceIn = (cell: Element) => {
  const now = textOf(one('.price_value', cell))
  // For a game in a bundle it says `In bundle`, also while a sale runs.
  const percent = Number(/\d+/.exec(textOf(one('.sale_tag', cell)) ?? '')?.[0] ?? 0)
  // Without a price a game need not be free, some have one on their page. At 100 percent off any full price would do.
  if (!now || percent === 100) return undefined
  // The full price is not told, and as itch.io rounds down, several give the price of a sale. The highest of them that ends
  // in 0, 5 or 9 was right for 130 of 131 games.
  const fullOf = (cents: number) => Math.ceil(cents * 100 / (100 - percent))
  const cents = Math.round(amountOf(now) * 100)
  const [lowest, highest] = [fullOf(cents), fullOf(cents + 1) - 1]
  const likely = [0, 1, 2, 3, 4].map(less => highest - less).find(price => price >= lowest && /[059]$/.test(`${price}`))
  return priceOf(now, `${(likely ?? highest) / 100}`, currencyOf(now))
}

/** The games of a grid, as a search and the purchases show them. */
export const cellsOf = (html: string): GameRow[] => all('.game_cell', parseHtml(html)).flatMap(cell => {
  const link = one('a.title', cell)
  const [uri, title] = [uriOf(attribute(link, 'href') ?? ''), textOf(link)]
  if (!uri || !title) return []
  const [maker, genre] = [textOf(one('.game_author a', cell)), textOf(one('.game_genre', cell))]
  const [cover, systems] = [attribute(one('[data-lazy_src]', cell), 'data-lazy_src'), systemsOf(cell)]
  return [{
    uri,
    ids: idsOf(uri, attribute(cell, 'data-game_id')),
    title,
    developers: maker ? [maker] : undefined,
    summary: textOf(one('.game_text', cell)),
    covers: cover ? [coverOf(cover)] : undefined,
    systems: systems.length ? systems : undefined,
    genres: genre ? [genre] : undefined,
    listing: { url: addressOf(uri)!, price: priceIn(cell), rating: ratingOf(attribute(one('.game_rating', cell), 'data-tooltip')) },
  }]
})

/** All that itch.io finds: a second page would give the same games again. */
export const search = async (words: string, { ownFetch }: SourceContext) => {
  const html = await textAt(ownFetch, `https://itch.io/search?${new URLSearchParams({ q: words, facets: 'c.1' })}`)
  const games = cellsOf(html ?? '').map((row): GameRow => ({ ...row, kind: !row.listing!.price && isDemo(row.title) ? 'DEMO' : 'GAME' }))
  return { games, hasMore: false }
}
