import type { SourceContext } from '../../../src/sources/types.ts'
import type { Answers } from './context.ts'

import { readFileSync } from 'node:fs'

import { steam } from '../../../src/sources/steam/index.ts'
import { fakeContext } from './context.ts'

/** A saved answer to a question for Japan, each time as a new copy. */
export const saved = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/steam/${name}.json`, import.meta.url), 'utf8'))
/** What Steam says of one number in a list, or of Stardew Valley on its own page. */
export const entry = (number: number) =>
  [...saved('entries').response.store_items, ...saved('list').response.store_items].find(({ id }) => id === number)
export const stardew = () => saved('game').response.store_items[0]

export const LIST = 'api.steampowered.com/IStoreQueryService/Query/v1'
export const SEARCH = 'api.steampowered.com/IStoreQueryService/SearchSuggestions/v1'
export const ITEMS = 'api.steampowered.com/IStoreBrowseService/GetItems/v1'
export const STOPS = 'api.steampowered.com/IStoreBrowseService/GetPriceStops/v1'
export const TAGS = 'api.steampowered.com/IStoreService/GetTagList/v1'

/** How Steam refuses a question, always with status 200: `setup` puts the reason into a header, as Steam does. */
export const refusing = (reason: number, response = {}) => ({ response, reason })
/** For a question that makes no sense to it. */
export const REFUSED = refusing(8)
export const listOf = (items: readonly unknown[], total = items.length) =>
  ({ response: { metadata: { total_matching_records: total }, store_items: items } })
export const questionOf = (url: URL) => JSON.parse(url.searchParams.get('input_json')!)

/** Japan, unless told otherwise, with its currency and the tags. */
export const setup = (answers: Answers, country = 'JP') => {
  const tables = { [STOPS]: { response: { currency_code: 'JPY' } }, [TAGS]: saved('tags') }
  const { asked, context, ...rest } = fakeContext({ ...tables, ...answers }, country)
  const fetch: SourceContext['fetch'] = async (...question) => {
    const response = await context.fetch(...question)
    const { reason = 1 } = await response.clone().json().catch(() => ({})) as { reason?: number }
    response.headers.set('x-eresult', String(reason))
    return response
  }
  const questionsAt = (address: string) => asked.filter(url => url.host + url.pathname === address).map(questionOf)
  return { ...rest, context: { ...context, fetch }, asked, questionsAt }
}

/** The rows of a list that holds these entries. */
export const rowsOf = async (items: readonly unknown[], answers: Answers = {}) =>
  (await steam.gamePage!({ page: 1 }, setup({ [LIST]: listOf(items), ...answers }).context))!.games

/** All that a card shows of a game. */
export const CARD = {
  include_assets: true,
  include_release: true,
  include_platforms: true,
  include_reviews: true,
  include_basic_info: true,
  include_tag_count: 20,
  include_all_purchase_options: true,
}
export const JAPAN = { language: 'english', country_code: 'JP' }
