import type { GameKind, Image, Price, Stage } from '../../generated/schema/types.generated.ts'
import type { GameRow } from '../types.ts'
import type { Tables } from './ask.ts'
import type { Platforms } from './words.ts'

import { textContent } from 'domutils'

import { fieldsOf } from '../fields.ts'
import { parseHtml, tidy } from '../html.ts'
import { genresOf, systemsOf } from './words.ts'

type Offer = {
  /** Only a bundle has none. */
  packageid?: number
  final_price_in_cents: string
  /** Only during a sale. */
  original_price_in_cents?: string
  active_discounts?: { discount_end_date: number }[]
  included_game_count?: number
  recurrence_info?: object
}
/** Days are in seconds, and 0 is one that is not told. */
type Release = {
  /** Of a game to come the last day of the month, quarter or year it is told for. */
  steam_release_date?: number
  original_release_date?: number
  original_steam_release_date?: number
  is_coming_soon?: boolean
  is_early_access?: boolean
  coming_soon_display?: string
}
/** Where `success` is not 1, Steam hides the product or does not offer it in this country, and tells its name at most. */
export type Item = {
  appid: number
  success: number
  name: string
  type: number
  is_free?: boolean
  /** The heaviest first. */
  tagids?: number[]
  content_descriptorids?: number[]
  basic_info: { short_description?: string, developers?: { name: string }[], publishers?: { name: string }[] }
  assets: {
    asset_url_format: string
    header?: string
    main_capsule?: string
    main_capsule_2x?: string
    library_capsule?: string
    library_capsule_2x?: string
  }
  release: Release
  platforms: Platforms
  reviews: { summary_filtered: { review_count: number, percent_positive: number } }
  best_purchase_option?: Offer
  purchase_options?: Offer[]
}

/** By Steam's own type: 2 is a mod with a page of its own, 12 a playtest, and 14 has some old games, such as Rayman 2. */
const KINDS: Readonly<Record<number, GameKind>> = { 0: 'GAME', 1: 'DEMO', 2: 'GAME', 4: 'ADDON', 12: 'DEMO', 14: 'GAME' }
const kindOf = ({ type, name, is_free, best_purchase_option: best }: Item): GameKind => {
  // EA Play, whose offer counts no game. One that is only had by the month, such as iRacing, counts itself.
  if (best?.recurrence_info && !best.included_game_count) return 'OTHER'
  const kind = KINDS[type] ?? 'OTHER'
  return kind === 'GAME' && is_free && /\b(demo|prologue)\b/i.test(name) ? 'DEMO' : kind
}

const stageOf = ({ is_coming_soon, is_early_access }: Release): Stage => is_coming_soon ? 'UPCOMING' : is_early_access ? 'EARLY' : 'RELEASED'

export const dayOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)

/** How many letters of the day are told of a game to come. */
const TOLD: Readonly<Record<string, number>> = { date_full: 10, date_month: 7, date_quarter: 4, date_year: 4 }

const releaseOf = ({ steam_release_date: here, original_release_date: first, is_coming_soon, coming_soon_display = '' }: Release) => {
  const told = TOLD[coming_soon_display]
  if (is_coming_soon) return here && told ? dayOf(here).slice(0, told) : null
  // January 1 stands for a year of which no more is known: 13 of 132 games from before 2005 have it.
  if (first) return dayOf(first).replace('-01-01', '')
  return here ? dayOf(here) : null
}

const addedOf = ({ steam_release_date: here, original_steam_release_date: first, is_coming_soon }: Release) => {
  const day = first || here
  return day && !is_coming_soon ? dayOf(day) : null
}

/** The only names in which Steam writes `&amp;` for a sign. A few games have the same one twice. */
const makersOf = (makers: { name: string }[] = []) => [...new Set(makers.flatMap(({ name }) => tidy(textContent(parseHtml(name))) ?? []))]

/** The address of a picture, whose name stands in for a word of the pattern. */
export const pictureUrl = (pattern: string, name = '') =>
  `https://shared.fastly.steamstatic.com/store_item_assets/${pattern.replace('${FILENAME}', name)}`

const coversOf = ({ asset_url_format, header, main_capsule, main_capsule_2x, library_capsule, library_capsule_2x }: Item['assets']) => {
  const cover = (name: string | undefined, width: number, height: number, small?: string): Image | undefined =>
    name ? { url: pictureUrl(asset_url_format, name), width, height, preview: small && pictureUrl(asset_url_format, small) } : undefined
  return [
    // Without the large one the small one is no cover, but the wide picture on a blur of itself.
    cover(library_capsule_2x, 600, 900, library_capsule),
    cover(main_capsule_2x, 1232, 706, main_capsule) ?? cover(main_capsule, 616, 353) ?? cover(header, 460, 215),
  ].filter(image => image !== undefined)
}

/** In hundredths, also of yen and won. */
const fullPriceOf = ({ final_price_in_cents, original_price_in_cents }: Offer) => Number(original_price_in_cents ?? final_price_in_cents)

/** Null for a game that is not for sale by itself, undefined while its currency is unknown. */
const priceOf = ({ is_free, release, best_purchase_option: best, purchase_options = [] }: Item, currency?: string): Price | null | undefined => {
  if (is_free) return release.is_coming_soon ? null : { amount: 0, fullAmount: 0, currency: currency ?? 'USD' }
  if (!best) return null
  if (!currency) return undefined
  // The best offer can be a bundle that costs less than the game. One that never costs anything is that of a subscription.
  const offer = purchase_options.find(offer => offer.packageid && fullPriceOf(offer)) ?? best
  const [discount] = offer.active_discounts ?? []
  return {
    amount: Number(offer.final_price_in_cents) / 100,
    fullAmount: fullPriceOf(offer) / 100,
    currency,
    saleEnds: discount && dayOf(discount.discount_end_date),
  }
}

/** Also installs the game. */
export const launcherOf = ({ appid }: Item) => `steam://run/${appid}`

/** What is told of every entry with a name. */
export const entryOf = ({ appid, name }: Item) => ({
  uri: `steam:${appid}`,
  ids: [`steam:${appid}`],
  ...fieldsOf({ title: () => tidy(name)! }),
  listing: { url: `https://store.steampowered.com/app/${appid}` },
}) satisfies GameRow

export const rowOf = (item: Item, { currency, tagNames }: Tables = {}): GameRow => {
  const { release, basic_info, assets, platforms, reviews, tagids = [] } = item
  const entry = entryOf(item)
  return {
    ...entry,
    ...fieldsOf({
      kind: () => kindOf(item),
      stage: () => stageOf(release),
      developers: () => makersOf(basic_info.developers),
      publishers: () => makersOf(basic_info.publishers),
      releaseDate: () => releaseOf(release),
      summary: () => tidy(basic_info.short_description ?? ''),
      covers: () => coversOf(assets),
      systems: () => systemsOf(platforms),
      genres: () => genresOf(tagids),
      tags: () => tagNames && tagids.flatMap(tag => tagNames.get(tag) ?? []),
    }),
    listing: {
      ...entry.listing,
      ...fieldsOf({
        addedAt: () => addedOf(release),
        price: () => priceOf(item, currency),
        rating: () => {
          const { percent_positive: score, review_count: count } = reviews.summary_filtered
          return count ? { score, count } : undefined
        },
        launcher: () => !release.is_coming_soon && ['GAME', 'DEMO'].includes(kindOf(item)) ? launcherOf(item) : undefined,
      }),
    },
  }
}

/** The products of an answer that Steam shows. */
export const shown = (items: readonly Item[]) => items.filter(item => item?.success === 1 && item.name)
