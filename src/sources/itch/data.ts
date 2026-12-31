import type { GameRow, SourceContext } from '../types.ts'

import { attribute, one, parseHtml, textOf, tidy } from '../html.ts'
import { addressOf, attempt, coverOf, currencyOf, FREE, idsOf, priceOf, systemsOf, textAt, uriOf } from './read.ts'

type Data = {
  id: number
  title: string
  authors: { name: string }[]
  cover_image: string
  screenshots?: string[]
  tags: string[]
  links?: { self?: string }
  price?: string
  original_price?: string
  sale?: { end_date: string }
}

const priceIn = ({ price: now, original_price: full, sale }: Data) => {
  if (!now) return FREE
  const price = priceOf(now, full, currencyOf(now), sale?.end_date)
  // A price of nothing is one the buyer names. With a sale on it, the full price is told as nothing too.
  return price && { ...price, ...!price.fullAmount && { isOpen: true } }
}

/** What `data.json` beside a game's page says, undefined for a game that itch.io does not have. */
export const dataRow = async (address: string, { fetch }: SourceContext): Promise<GameRow | undefined> => {
  const text = await textAt(fetch, `${address}/data.json`)
  if (!text) return undefined
  const data = JSON.parse(text) as Data
  // A renamed game answers with its new address.
  const url = data.links?.self ?? address
  const uri = uriOf(url)!
  return {
    uri,
    ids: idsOf(uri, data.id),
    title: tidy(data.title) ?? '',
    // itch.io writes an empty list as `{}` in places, so far only that of `rewards`.
    developers: attempt(() => data.authors.flatMap(({ name }) => tidy(name) ?? [])),
    covers: attempt(() => data.cover_image ? [coverOf(data.cover_image)] : undefined),
    screenshots: attempt(() => data.screenshots?.map(url => ({ url }))),
    tags: attempt(() => data.tags.map(tag => tag.replaceAll('-', ' '))),
    listing: { url, price: attempt(() => priceIn(data)) },
  }
}

/** The game with a number, from the card that itch.io draws for other sites. */
export const cardRow = async (number: string, { fetch }: SourceContext): Promise<GameRow | undefined> => {
  const card = one('.game_widget_page', parseHtml(await textAt(fetch, `https://itch.io/embed/${number}`) ?? ''))
  if (!card) return undefined
  const link = one('.game_title a', card)
  const [uri, title, maker] = [uriOf(attribute(link, 'href') ?? ''), textOf(link), textOf(one('.author_row a', card))]
  if (!uri || !title) return undefined
  // No mark says that a game plays in the browser, only the data of the card do.
  const isWeb = attribute(card, 'data-game')?.includes('"type_name":"html"')
  return {
    uri,
    ids: idsOf(uri, number),
    title,
    developers: maker ? [maker] : undefined,
    summary: textOf(one('h3', card)),
    systems: [...systemsOf(card), ...isWeb ? ['WEB' as const] : []],
    listing: { url: addressOf(uri)! },
  }
}
