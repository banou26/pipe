import type { SourceContext } from '../types.ts'
import type { Item } from './entry.ts'

/**
 * A question that Steam refuses gets status 200 too, and only a header tells: 1 is an answer, and 8 is for a question that
 * makes no sense. Any other reason may pass, such as 16, too late.
 */
export const isBusy = ({ headers }: Response) => !/^[18]$/.test(headers.get('x-eresult') ?? '1')

/** What one of Steam's services answers. To a question that makes no sense `refused` is the answer. */
export const ask = async <Answer extends object>(service: string, question: object, { fetch }: SourceContext, refused?: Answer) => {
  const response = await fetch(`https://api.steampowered.com/${service}/v1?input_json=${encodeURIComponent(JSON.stringify(question))}`)
  if (!response.ok) throw Error(`api.steampowered.com answered ${response.status}`)
  const reason = response.headers.get('x-eresult')
  if (refused && reason === '8') return refused
  if (reason !== '1') throw Error(`api.steampowered.com refused a question with ${reason}`)
  return (await response.json() as { response: Answer }).response
}

export const placeOf = (country: string) => ({ language: 'english', country_code: country })

/** What to tell of each game in a list. */
export const CARD = {
  include_assets: true,
  include_release: true,
  include_platforms: true,
  include_reviews: true,
  include_basic_info: true,
  include_tag_count: 20,
  include_all_purchase_options: true,
}

/** Of how many numbers `askItems` is asked at once, in an address that still passes. */
export const MOST_ITEMS = 200

/** An entry for each of the numbers, also for those that Steam has nothing to tell of. */
export const askItems = async (numbers: readonly number[], wanted: object, country: string, context: SourceContext) =>
  (await ask<{ store_items: Item[] }>('IStoreBrowseService/GetItems', {
    ids: numbers.map(appid => ({ appid })),
    context: placeOf(country),
    data_request: wanted,
  }, context)).store_items

/** What entries leave to other answers: the currency of their prices and the names of their tags. */
export type Tables = { currency?: string | undefined, tagNames?: ReadonlyMap<number, string> | undefined }

/** Null where Steam knows no such country. */
const askCurrency = async (context: SourceContext) => {
  const refused: { currency_code: string | null } = { currency_code: null }
  return (await ask('IStoreBrowseService/GetPriceStops', { country_code: context.country }, context, refused)).currency_code
}

const askTagNames = async (context: SourceContext) => {
  const { tags } = await ask<{ tags: { tagid: number, name: string }[] }>('IStoreService/GetTagList', { language: 'english' }, context)
  return new Map(tags.map(({ tagid, name }) => [tagid, name]))
}

/**
 * The tables, without one that could not be had, and the country they are for. In one that Steam does not know, such as
 * Curaçao, every price would be missing without a word: those see what the United States do.
 */
export const askTables = async (context: SourceContext): Promise<Tables & { country: string }> => {
  const [currency, tagNames] = await Promise.all([askCurrency(context).catch(() => undefined), askTagNames(context).catch(() => undefined)])
  return currency === null ? { country: 'US', currency: 'USD', tagNames } : { country: context.country, currency, tagNames }
}
