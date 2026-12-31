import type { GameSort, PriceFilter, System } from '../../generated/schema/types.generated.ts'
import type { Element } from '../html.ts'
import type { GamePageQuestion, GameRow, SourceContext } from '../types.ts'

import { textContent } from 'domutils'
import { parseDocument } from 'htmlparser2'

import { all, one, parseHtml, textOf, tidy } from '../html.ts'
import { coverOf, dayOf, isDemo, priceOf, SYSTEMS, textAt, uriOf } from './read.ts'

const PAGE_SIZE = 36
/** However long a shelf is, a further page is a 404, and one that a browser may not even read. */
const LAST_PAGE = 200

const SORTS: Record<GameSort, string> = { POPULAR: '', TOP_SELLERS: 'top-sellers', NEW: 'new-and-popular', TOP_RATED: 'top-rated' }
const PRICES: Record<PriceFilter, string> = { FREE: 'free', ON_SALE: 'on-sale' }
const PLATFORMS: Record<System, string> = { WINDOWS: 'windows', MACOS: 'osx', LINUX: 'linux', ANDROID: 'android', WEB: 'web' }
/** Of Pipe's genres, those that itch.io only has as tags: `genre-survival` is a 404. */
const TAGS = new Set(['card-game', 'educational', 'fighting', 'horror', 'racing', 'survival'])

const rowOf = (item: Element): GameRow[] => {
  const text = (tag: string) => textOf(one(tag, item))
  const [url, title, now, cover] = [text('link'), text('plainTitle'), text('price'), text('imageurl')]
  const uri = uriOf(url ?? '')
  if (!url || !uri || !title) return []
  // Behind the title stand sale, price, genre and systems, each in brackets. Of a game that plays in the browser,
  // <platforms> says that alone, and the systems it can be downloaded for stand only here.
  const brackets = [...(text('title') ?? '').slice(title.length).matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!)
  const genre = brackets.find(name => !SYSTEMS[name] && !/\d|^(Free|Other)$/.test(name))
  const price = now ? priceOf(now, text('fullPrice'), text('currency'), dayOf(text('saleends'))) : undefined
  return [{
    uri,
    title,
    kind: price?.fullAmount === 0 && isDemo(title) ? 'DEMO' : 'GAME',
    developers: [new URL(url).hostname.split('.')[0]!],
    // Markup written as text, with the cover behind the words.
    summary: tidy(textContent(parseHtml(text('description') ?? ''))),
    covers: cover ? [coverOf(cover)] : undefined,
    systems: [...brackets.flatMap(name => SYSTEMS[name] ?? []), ...one('html', item) ? ['WEB' as const] : []],
    genres: genre ? [genre] : undefined,
    listing: { url, addedAt: dayOf(text('pubDate')), price },
  }]
}

/** Some games in a sale cost nothing without it either, and something added to them is on sale. */
const isReduced = ({ listing }: GameRow) => !!listing?.price && listing.price.amount < listing.price.fullAmount

/** A shelf as its feed, the one form that everybody's browser may read. */
export const shelf = async ({ sort, price, system, genre, page }: GamePageQuestion, { fetch }: SourceContext) => {
  if (page > LAST_PAGE) return { games: [], hasMore: false }
  const filters = [price && PRICES[price], system && `platform-${PLATFORMS[system]}`, genre && `${TAGS.has(genre) ? 'tag' : 'genre'}-${genre}`]
  // In any order but the alphabet's itch.io redirects them, and a browser may not follow that.
  const parts = ['games', SORTS[sort ?? 'POPULAR'], ...filters.filter(part => typeof part === 'string').sort()].filter(Boolean)
  const feed = await textAt(fetch, `https://itch.io/${parts.join('/')}.xml?page=${page}`)
  const items = all('item', parseDocument(feed ?? '', { xmlMode: true, lowerCaseTags: true }))
  const games = items.flatMap(rowOf)
  return { games: price === 'ON_SALE' ? games.filter(isReduced) : games, hasMore: items.length === PAGE_SIZE && page < LAST_PAGE }
}
