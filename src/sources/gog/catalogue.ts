import type { System } from '../../generated/schema/types.generated.ts'
import type { GamePageQuestion, GameRow, SourceContext } from '../types.ts'
import type { Named } from './words.ts'

import { hasWords } from '../../worker/identity.ts'
import { fieldsOf } from '../fields.ts'
import { askJson } from './ask.ts'
import { soldAs } from './packs.ts'
import { marketOf } from './prices.ts'
import {
  coversOf, dayOf, entryOf, kindOf, namesOf, ratingOf, rowsOf, screenshotsOf, stageOf, storeUrl, systemsOf,
} from './words.ts'

type Money = { amount: string, currency: string }
type Product = {
  id: string
  slug: string
  title: string
  productType: string
  productState: string
  releaseDate: string | null
  storeReleaseDate: string | null
  coverVertical: string
  coverHorizontal: string
  screenshots: string[]
  developers: string[]
  publishers: string[]
  operatingSystems: string[]
  price: { finalMoney: Money, baseMoney: Money } | null
  genres: Named[]
  tags: Named[]
  reviewsRating: number
  reviewsCount: number
}
type Catalogue = { pages: number, searchAlgo: string, products: Product[] }

const PAGE_SIZE = 36

const askCatalogue = async (question: Record<string, string>, context: SourceContext): Promise<Catalogue> => {
  const words = new URLSearchParams({
    productType: 'in:game,pack',
    limit: String(PAGE_SIZE),
    ...await marketOf(context),
    locale: 'en-US',
    ...question,
  })
  // Some words it refuses each time, such as `Half-Life 2 Demo`.
  return await askJson<Catalogue>(`https://catalog.gog.com/v1/catalog?${words}`, context, question['query'] ? 400 : undefined) ?? { pages: 0, searchAlgo: '', products: [] }
}

const priceIn = ({ price }: Product) => price
  ? { amount: Number(price.finalMoney.amount), fullAmount: Number(price.baseMoney.amount), currency: price.finalMoney.currency }
  : undefined

const rowOf = (product: Product): GameRow => ({
  ...entryOf(product.id, product.slug, product.title),
  ...fieldsOf({
    kind: () => kindOf({ id: product.id, type: product.productType, title: product.title, tags: product.tags, price: priceIn(product) }),
    stage: () => stageOf(product.productState),
    developers: () => namesOf(product.developers),
    publishers: () => namesOf(product.publishers),
    releaseDate: () => dayOf(product.releaseDate),
    systems: () => systemsOf(product.operatingSystems),
    genres: () => namesOf(product.genres),
    tags: () => namesOf(product.tags),
    covers: () => coversOf(product.coverVertical, product.coverHorizontal),
    screenshots: () => screenshotsOf(product.screenshots),
  }),
  listing: {
    url: storeUrl(product.slug),
    ...fieldsOf({
      addedAt: () => dayOf(product.storeReleaseDate),
      price: () => priceIn(product),
      rating: () => ratingOf(product.reviewsRating * 2, product.reviewsCount),
    }),
  },
})

const AT_ONCE = 100
/** What the shop says of these games. One that it no longer sells, or sells only inside a pack, is left out. */
export async function* cards(uris: readonly string[], context: SourceContext) {
  for (let start = 0; start < uris.length; start += AT_ONCE) {
    const ids = uris.slice(start, start + AT_ONCE).map(uri => soldAs(uri.slice('gog:'.length)))
    const { products } = await askCatalogue({ offerIds: `in:${ids.join(',')}`, limit: String(AT_ONCE) }, context)
    yield rowsOf(products, rowOf)
  }
}

/** Every free game, the best known first. GOG's own orders begin with those nobody knows, and its tag misses one demo in ten. */
const freeGames = async (filters: Record<string, string>, context: SourceContext) => {
  const question = { ...filters, price: 'between:0,0', excludeTags: 'in:demo,nsfw', order: 'desc:bestselling', limit: '100' }
  const ask = (page: number) => askCatalogue({ ...question, page: String(page) }, context)
  const first = await ask(1)
  const others = await Promise.all(Array.from({ length: first.pages - 1 }, (_, index) => ask(index + 2)))
  const ratings = ({ listing }: GameRow) => listing?.rating?.count ?? 0
  return rowsOf([first, ...others].flatMap(({ products }) => products), rowOf)
    .filter(({ kind }) => kind !== 'DEMO')
    .sort((one, other) => ratings(other) - ratings(one))
}

/**
 * The words of a search that GOG can find. It wants each of them in the title, and never sees one there that is a sign alone,
 * such as `&` or a dash, two that such a sign joins, or one in another script than Latin. `and` goes, since the title may
 * write it `&`. A long question it refuses, and twelve words tell any title.
 */
const findable = (search: string) =>
  search.split(/ |(?<=[a-z])[&+:/](?=[a-z])/i).filter(word => /[a-z\d]/i.test(word) && word.toLowerCase() !== 'and').slice(0, 12).join(' ')

const isLoved = ({ listing }: GameRow) => (listing?.rating?.count ?? 0) >= 500 && listing!.rating!.score >= 92

const SYSTEMS: Partial<Record<System, string>> = { WINDOWS: 'windows', MACOS: 'osx', LINUX: 'linux' }
const NOTHING = { games: [], hasMore: false }

export const gamePage = async ({ search, sort, price, system, genre, page }: GamePageQuestion, context: SourceContext) => {
  const ask = async (question: Record<string, string>) => {
    const { products, pages, searchAlgo } = await askCatalogue({ ...question, page: String(page) }, context)
    // Where no title fits the words, GOG answers with games that have nothing to do with them.
    return searchAlgo === 'similarity' ? NOTHING : { games: rowsOf(products, rowOf), hasMore: page < pages }
  }
  if (search) {
    const words = findable(search)
    if (!words) return NOTHING
    const { games, hasMore } = await ask({ query: `like:${words}`, order: 'desc:score', scoring: 'tiered' })
    // Hundreds that share a few letters with the words come behind the titles that have them. Only a slip in typing needs those, and the first few do.
    const fitting = games.filter(({ title }) => hasWords(title, search))
    return { games: fitting.length || page > 1 ? fitting : games.slice(0, 6), hasMore: hasMore && fitting.length === games.length }
  }
  if (system && !SYSTEMS[system]) return null

  const year = new Date().getFullYear()
  const filters = {
    // As on the other stores' own shelves. A search still finds them.
    excludeTags: 'in:nsfw',
    // To GOG a game of 2004 is new as well, when it began to sell it this month.
    ...sort === 'NEW' && { releaseStatuses: 'in:new-arrival', releaseDate: `between:${year - 1},${year}` },
    ...system && { systems: `in:${SYSTEMS[system]}` },
    ...genre && { genres: `in:${genre}` },
  }
  if (price === 'FREE') {
    const games = await freeGames(filters, context)
    const end = page * PAGE_SIZE
    return { games: games.slice(end - PAGE_SIZE, end), hasMore: games.length > end }
  }
  const { games, hasMore } = await ask({
    ...filters,
    ...price === 'ON_SALE' && { discounted: 'eq:true' },
    // An order that GOG does not know is answered as this one is, without a word.
    order: !sort || sort === 'POPULAR' ? 'desc:trending' : 'desc:bestselling',
  })
  // Its own order by rating begins with games that nine people rated.
  return { games: sort === 'TOP_RATED' ? games.filter(isLoved) : games, hasMore }
}
