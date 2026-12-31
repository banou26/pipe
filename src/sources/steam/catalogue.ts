import type { GameSort, System } from '../../generated/schema/types.generated.ts'
import type { GamePageQuestion, SourceContext } from '../types.ts'
import type { Item } from './entry.ts'

import { ask, askItems, askTables, CARD, MOST_ITEMS, placeOf } from './ask.ts'
import { rowOf, shown } from './entry.ts'
import { GENRE_TAGS, HIDDEN } from './words.ts'

const PAGE_SIZE = 36
const DAY = 24 * 60 * 60

const GAMES = { type_filters: { include_games: true }, content_descriptors_excluded: HIDDEN }

const askList = async (service: string, question: object, context: SourceContext, from = 0) => {
  // Behind the last page, and for words that no title has, there is no list.
  const askAs = (country: string) => ask<{ metadata?: { total_matching_records: number }, store_items?: Item[] }>(
    `IStoreQueryService/${service}`, { query_name: 'q', ...question, context: placeOf(country), data_request: CARD }, context)
  const [asked, { country, ...tables }] = await Promise.all([askAs(context.country), askTables(context)])
  const { metadata, store_items = [] } = country === context.country ? asked : await askAs(country)
  return {
    games: shown(store_items.slice(from)).map(item => rowOf(item, tables)),
    count: store_items.length,
    total: metadata?.total_matching_records ?? 0,
  }
}

export async function* cards(uris: readonly string[], context: SourceContext) {
  const { country, ...tables } = await askTables(context)
  const numbers = uris.map(uri => Number(uri.slice('steam:'.length)))
  for (let start = 0; start < numbers.length; start += MOST_ITEMS) {
    yield shown(await askItems(numbers.slice(start, start + MOST_ITEMS), CARD, country, context)).map(item => rowOf(item, tables))
  }
}

const search = async (words: string, page: number, context: SourceContext) => {
  // It has no pages, so each is the end of a longer list.
  const most = page * PAGE_SIZE
  const find = (use_spellcheck?: boolean) => askList('SearchSuggestions', {
    // Steam refuses a longer text, and the first hundred letters find any game.
    search_term: words.slice(0, 100),
    max_results: most,
    filters: GAMES,
    use_spellcheck,
  }, context, most - PAGE_SIZE)
  const exact = await find()
  // It forgives a typo only when told to, and then finds much else for words without one.
  const { games, count, total } = exact.count ? exact : await find(true)
  // The total counts a game twice that is found both as `3` and as `III`.
  return { games, hasMore: count === most && total > most }
}

/** Steam's number for an order, 30 for the most played and 10 for the best sellers, and what else makes the list. */
const sorted = (sort: GameSort) => ({
  POPULAR: { sort: 30 },
  TOP_SELLERS: { sort: 10 },
  // Since midnight, so that the address stays the same all day. From 70 percent on Steam calls reviews mostly positive.
  NEW: {
    sort: 10,
    release_date_filter: { release_date_type: 1, start_date: (Math.floor(Date.now() / 1000 / DAY) - 60) * DAY },
    review_score_filter: { min_score: 6 },
  },
  // 95 percent of 500 reviews or more.
  TOP_RATED: { sort: 30, review_score_filter: { min_score: 9 } },
})[sort]

const SYSTEMS: Partial<Record<System, string>> = { WINDOWS: 'include_windows', MACOS: 'include_mac', LINUX: 'include_linux' }

export const gamePage = async ({ search: words, sort, price, system, genre, page }: GamePageQuestion, context: SourceContext) => {
  if (words) return search(words, page, context)
  if (system && !SYSTEMS[system]) return null
  const { sort: order, ...within } = sorted(sort ?? 'POPULAR')
  const { games, total } = await askList('Query', {
    query: {
      start: (page - 1) * PAGE_SIZE,
      count: PAGE_SIZE,
      sort: order,
      filters: {
        ...GAMES,
        released_only: true,
        ...within,
        ...price && { price_filters: price === 'FREE' ? { only_free_items: true } : { min_discount_percent: 1 } },
        ...system && { platform_filter: { [SYSTEMS[system]!]: true } },
        ...genre && { tagids_must_match: [{ tagids: [String(GENRE_TAGS[genre])] }] },
      },
    },
  }, context)
  return {
    // Among the free ones are some that cost something, such as Battlefield 6.
    games: price === 'FREE' ? games.filter(({ kind, listing }) => kind !== 'DEMO' && listing!.price?.fullAmount === 0) : games,
    hasMore: page * PAGE_SIZE < total,
  }
}
