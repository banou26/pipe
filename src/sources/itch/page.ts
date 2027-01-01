import type { Document } from 'domhandler'
import type { GameKind, Stage } from '../../generated/schema/types.generated.ts'
import type { GameRow, SourceContext } from '../types.ts'

import { fieldsOf } from '../fields.ts'
import { all, attribute, one, parseHtml, textBlocks, textOf, tidy } from '../html.ts'
import { videoOf } from '../video.ts'
import { filesOf, playerOf } from './files.ts'
import { dayOf, FREE, idsOf, isDemo, priceOf, ratingOf, SYSTEMS, textAt, uriOf } from './read.ts'

const STAGES: Record<string, Stage> = { Released: 'RELEASED', 'In development': 'EARLY', Prototype: 'EARLY' }
/** Only what is no game has a row `Category`: `Tool`, `Assets`, `Book` and so on. */
const kindOf = (category: string | undefined, isOnlyDemo: boolean): GameKind =>
  category ? category === 'Game mod' ? 'ADDON' : 'OTHER' : isOnlyDemo ? 'DEMO' : 'GAME'

type Product = { offers?: { price: string, priceCurrency: string, priceValidUntil: string | false } }
const priceIn = (page: Document) => {
  const products = all('script[type="application/ld+json"]', page).map(script => JSON.parse(textOf(script)!) as Product)
  const offer = products.find(({ offers }) => offers)?.offers
  if (offer) return priceOf(offer.price, textOf(one('.buy_row .original_price', page)), offer.priceCurrency, offer.priceValidUntil || undefined)
  // Without an offer a game is free, or the buyer names the price, or for now it is not to be had.
  const button = textOf(one('.buy_row', page))
  if (button && !button.includes('Name your own price')) return null
  // A game without files asks under another button, which leads to `/donate`. There `/purchase` is a 404.
  return { ...FREE, payUrl: attribute(one('.buy_btn, .donate_btn', page), 'href') }
}

/** Everything the page at `address` tells. Undefined for a page of another kind, as itch.io shows for a game it has taken down. */
export const readPage = (html: string, address: string): GameRow | undefined => {
  const page = parseHtml(html)
  const rows = new Map(all('.game_info_panel_widget tr', page).map(row => [textOf(one('td', row)), all('td', row)[1]]))
  const inRow = (label: string, query: string) => { const cell = rows.get(label); return cell && all(query, cell) }
  const names = (label: string) => inRow(label, 'a')?.flatMap(link => textOf(link) ?? [])
  const day = (label: string) => dayOf(attribute(inRow(label, 'abbr')?.[0], 'title'))
  const meta = (name: string) => tidy(attribute(one(`[name="${name}"], [property="${name}"]`, page), 'content') ?? '')

  // A renamed game tells its new address.
  const url = meta('twitter:url') ?? address
  const [uri, title] = [uriOf(url), textOf(one('.game_title', page))]
  if (!rows.size || !uri || !title) return undefined

  const { price } = fieldsOf({ price: () => priceIn(page) })
  const isFree = price?.fullAmount === 0
  const [files, webPlayer] = [filesOf(page, uri, isFree), playerOf(page)]
  // Who sells a game elsewhere often has a page here for its demo alone.
  const isOnlyDemo = isFree && (isDemo(title) || files.length > 0 && files.every(({ name }) => isDemo(name)) && !webPlayer)
  const [newest] = files.filter(({ name, version }) => version && !isDemo(name))
    .toSorted((one, other) => (other.updatedAt ?? '').localeCompare(one.updatedAt ?? ''))
  // Their makers write them by hand, and some lead nowhere: `http:// https://...`.
  const links = (inRow('Links', 'a') ?? [])
    .map(link => ({ name: textOf(link) ?? '', url: attribute(link, 'href')! }))
    .filter(({ url }) => URL.canParse(url))
  const steam = links.flatMap(link => /steam(?:powered|community)\.com\/app\/(\d+)/.exec(link.url)?.[1] ?? [])[0]
  const [cover, publisher, description] = [meta('og:image'), textOf(rows.get('Publisher')), one('.formatted_description', page)]

  return {
    uri,
    ids: [...idsOf(uri, meta('itch:path')?.split('/')[1]), ...steam ? [`steam:${steam}`] : []],
    title,
    kind: kindOf(textOf(rows.get('Category')), isOnlyDemo),
    developers: names('Author') ?? names('Authors'),
    publishers: publisher ? [publisher] : undefined,
    releaseDate: day('Release date'),
    stage: STAGES[textOf(rows.get('Status')) ?? ''],
    summary: meta('description'),
    description: description && textBlocks(description, url),
    covers: cover ? [{ url: cover }] : undefined,
    screenshots: all('.screenshot_list a', page).map(link => ({ url: attribute(link, 'href')!, preview: attribute(one('img', link), 'src') })),
    videos: all('.video_embed iframe', page).flatMap(frame => videoOf(attribute(frame, 'src') ?? '') ?? []),
    systems: names('Platforms')?.flatMap(name => SYSTEMS[name] ?? []),
    genres: names('Genre'),
    // Its data name the genres as tags too, which must not stay for a game without any.
    tags: names('Tags') ?? [],
    // `/games/lang-pt-BR`, but also `/games/lang-zh_Hans`.
    languages: inRow('Languages', 'a')?.flatMap(link => /\/lang-([\w-]+)$/.exec(attribute(link, 'href') ?? '')?.[1]?.replace('_', '-') ?? []),
    links,
    listing: {
      url,
      price,
      rating: ratingOf(attribute(one('.aggregate_rating', page), 'data-tooltip')),
      version: newest?.version,
      files,
      webPlayer,
    },
  }
}

export const pageRow = async (address: string, { ownFetch }: SourceContext) => {
  const row = readPage(await textAt(ownFetch, address) ?? '', address)
  if (!row) throw Error('itch.io shows no such game')
  return row
}
