import type { Price, Rating, Requirements } from '../../generated/schema/types.generated.ts'
import type { GameRow, SourceContext } from '../types.ts'
import type { Files } from './files.ts'
import type { Named } from './words.ts'

import { textContent } from 'domutils'

import { fieldsOf } from '../fields.ts'
import { parseHtml, textBlocks, tidy } from '../html.ts'
import { videoOf } from '../video.ts'
import { askJson } from './ask.ts'
import { askFiles, filesOf } from './files.ts'
import { gameIn, soldAs } from './packs.ts'
import { priceOf } from './prices.ts'
import {
  coversOf, dayOf, entryOf, kindOf, languageOf, namesOf, ratingOf, screenshotsOf, stageOf, storeUrl, systemsOf,
} from './words.ts'

type Linked = { _links: { self: { href: string } } }

/** What the shop says about a product. */
type Description = {
  releaseStatus: string
  description: string
  _links: { store: { href: string }, boxArtImage?: { href: string } }
  _embedded: {
    productType: string
    product: {
      title: string
      isInstallable: boolean
      globalReleaseDate?: string
      gogReleaseDate?: string
      _links: { image?: { href: string } }
    }
    developers: { name: string }[]
    publishers: { name: string }[]
    // The names are crossed: genres stand in `tags`, and tags in `properties`.
    tags: Named[]
    properties: Named[]
    localizations: { _embedded: { language: { code: string } } }[]
    supportedOperatingSystems: {
      operatingSystem: { name: string }
      systemRequirements: { type: string, requirements: { name: string, description: string }[] }[]
    }[]
    screenshots: Linked[]
    videos: Linked[]
  }
}

const requirementsOf = ({ supportedOperatingSystems }: Description['_embedded']) =>
  supportedOperatingSystems.flatMap(({ operatingSystem, systemRequirements }): Requirements[] => {
    const lines = (asked: string) => systemRequirements.filter(({ type }) => type === asked).flatMap(({ requirements }) =>
      requirements.flatMap(({ name, description }) => {
        const text = tidy(textContent(parseHtml(description)))
        return text ? [`${name} ${text}`] : []
      }))
    const [minimum, recommended] = [lines('minimum'), lines('recommended')]
    const [system] = systemsOf([operatingSystem.name])
    return system && (minimum.length || recommended.length) ? [{ system, minimum, recommended }] : []
  })

const detailsOf = (id: string, { releaseStatus, description, _links, _embedded: shown }: Description, price: Price | undefined) => fieldsOf({
  kind: () => kindOf({
    id: soldAs(id),
    type: shown.productType.toLowerCase(),
    title: shown.product.title,
    tags: shown.properties,
    price,
    stage: stageOf(releaseStatus),
    isInstallable: shown.product.isInstallable,
  }),
  stage: () => stageOf(releaseStatus),
  developers: () => namesOf(shown.developers),
  publishers: () => namesOf(shown.publishers),
  releaseDate: () => dayOf(shown.product.globalReleaseDate),
  // A picture that is a link advertises another game.
  description: () => textBlocks(description.replace(/<a\b[^>]*>(?:\s|&nbsp;)*<img\b[^>]*>(?:\s|&nbsp;)*<\/a>/g, ''), _links.store.href),
  covers: () => coversOf(_links.boxArtImage?.href, shown.product._links.image?.href),
  screenshots: () => screenshotsOf(shown.screenshots.map(({ _links }) => _links.self.href)),
  videos: () => shown.videos.flatMap(({ _links }) => videoOf(_links.self.href) ?? []),
  systems: () => systemsOf(shown.supportedOperatingSystems.map(({ operatingSystem }) => operatingSystem.name)),
  genres: () => namesOf(shown.tags),
  tags: () => namesOf(shown.properties),
  // Each once for the text and once for the voices.
  languages: () => [...new Set(shown.localizations.map(({ _embedded: { language } }) => languageOf(language.code)))],
  requirements: () => requirementsOf(shown),
})

type Known = {
  shown?: Description | undefined
  files?: Files | undefined
  price?: Price | undefined
  rating?: Rating | undefined
  saleEnds?: string | undefined
}

const rowOf = (id: string, { shown, files, price, rating, saleEnds }: Known): GameRow | undefined => {
  // The installers of a game inside a pack go by another name, which the shop has no page for.
  const slug = /\/game\/(\w+)/.exec(shown?._links?.store?.href ?? '')?.[1] ?? files?.slug
  const title = files?.title || shown?._embedded?.product?.title
  if (!slug || !title) return undefined
  const all = () => files && filesOf(id, files.downloads)
  return {
    ...entryOf(id, slug, title),
    ...shown && detailsOf(id, shown, price),
    listing: {
      url: storeUrl(slug),
      price: price && { ...price, saleEnds },
      rating,
      ...fieldsOf({
        addedAt: () => dayOf(shown?._embedded.product.gogReleaseDate),
        version: () => all()?.[0]?.version,
        files: all,
      }),
    },
  }
}

const askRating = async (id: string, context: SourceContext) => {
  const { value, count } = (await askJson<{ value: number, count: number }>(`https://reviews.gog.com/v1/products/${id}/averageRating`, context))!
  return ratingOf(value * 20, count)
}

/** Only the store page tells the last day of a sale. It is a megabyte, so nothing else is read there, and only during a sale. */
const askSaleEnd = async (shown: Description | undefined, price: Price | undefined, { fetch }: SourceContext) => {
  if (!shown || price?.amount === price?.fullAmount) return undefined
  const page = await (await fetch(shown._links.store.href)).text()
  return /"priceValidUntil":"(\d{4}-\d\d-\d\d)"/.exec(page)?.[1]
}

export async function* game(uri: string, context: SourceContext): AsyncGenerator<GameRow> {
  const id = gameIn(uri.slice('gog:'.length))
  const product = soldAs(id)
  const known: Known = {}
  const asks = new Map<keyof Known, Promise<keyof Known>>()
  const learn = <Part extends keyof Known>(part: Part, answer: Promise<Known[Part]>) =>
    asks.set(part, answer.then(given => { known[part] = given }, () => {}).then(() => part))

  const shown = askJson<Description>(`https://api.gog.com/v2/games/${product}?locale=en-US`, context, 404)
  const files = askFiles(id, context)
  const price = priceOf(product, context)
  learn('shown', shown)
  learn('files', files)
  learn('price', price)
  learn('rating', askRating(product, context))
  learn('saleEnds', Promise.all([shown, price]).then(([shown, price]) => askSaleEnd(shown, price, context)))

  let row: GameRow | undefined
  while (asks.size) {
    asks.delete(await Promise.race(asks.values()))
    row = rowOf(id, known)
    if (row) yield row
  }
  // Only these two name a game. That both know of none is no failure, but that one could not say is.
  if (!row) await Promise.all([shown, files])
}
