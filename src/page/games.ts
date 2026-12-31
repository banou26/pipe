import type { CardFragment, GameSubscription, System } from '../generated/graphql.ts'

import { titleKey } from '../worker/identity.ts'
import { dayText, moneyText, SYSTEM_NAMES } from './formats.ts'

export type Card = CardFragment
export type FullGame = NonNullable<GameSubscription['game']['game']>
type Listing = FullGame['listings'][number]

export const pathOf = (uri: string) => `/game/${uri}`

type Cover = Card['covers'][number]
/** Between itch.io's 5 to 4, Steam's 7 to 4 and GOG's 2 to 1: at 4 to 3 eight of Steam's first 18 covers lost a part of their title. */
const SHAPE = 3 / 2
const cut = ({ width, height }: Cover) => width && height ? Math.abs(Math.log(width / height / SHAPE)) : 1

/** The cover that loses least in a cell, of those at least `width` wide where there are any. */
export const wideCover = (covers: readonly Cover[], width = 0) => {
  const sharp = covers.filter(cover => (cover.width ?? 0) >= width)
  return [...sharp.length ? sharp : covers].sort((one, other) => cut(one) - cut(other))[0]
}

/** The one thing a card says beside its stores. `before` is the price without the sale. */
export const factOf = ({ isOwned, kind, stage, listings }: Card): { text: string, before?: string | undefined } | undefined => {
  if (isOwned) return { text: 'Owned' }
  if (kind === 'DEMO') return { text: 'Demo' }
  // The best offer comes first.
  const price = listings.find(listing => listing.price)?.price
  if (price) return { text: moneyText(price.amount, price.currency), before: price.amount < price.fullAmount ? moneyText(price.fullAmount, price.currency) : undefined }
  return stage === 'UPCOMING' ? { text: 'Coming soon' } : undefined
}

/** When a game came out, or will. Stores leave many a day standing that went by without the game. */
export const whenOf = ({ stage, releaseDate }: Pick<Card, 'stage' | 'releaseDate'>, today = new Date().toISOString()) => {
  if (stage === 'UPCOMING') return releaseDate && releaseDate >= today.slice(0, releaseDate.length) ? `Coming ${dayText(releaseDate)}` : 'Coming soon'
  return [releaseDate?.slice(0, 4), stage === 'EARLY' && 'Early access'].filter(Boolean).join(', ')
}

/** What this computer runs, as far as a browser tells. An iPhone runs nothing that a store has, and says `like Mac OS X`. */
export const ownSystem = ({ userAgent }: Pick<Navigator, 'userAgent'> = navigator): System | undefined =>
  /iPhone|iPad/.test(userAgent) ? undefined : /Android/.test(userAgent) ? 'ANDROID' : /Windows/.test(userAgent) ? 'WINDOWS' : /Mac/.test(userAgent) ? 'MACOS' : 'LINUX'

const runsOn = ({ systems }: Pick<Listing, 'systems'>, system: System | undefined) => systems.some(own => own === system)
const mayHave = (listing: Listing) => listing.isOwned || listing.price?.amount === 0

/** The file of the game itself that this person can have here, for their system where there is one. */
export const fileFor = ({ files, isOwned }: Pick<Listing, 'files' | 'isOwned'>, system: System | undefined) => {
  const games = files.filter(({ kind, isFree, parts }) => kind === 'GAME' && parts.length && (isFree || isOwned))
  return games.find(file => runsOn(file, system)) ?? games[0]
}

/** What the big button of a game does, and at which of its stores. Nothing for a game nobody can have yet. A page in a frame starts no program. */
export const actionOf = ({ listings, stage }: Pick<FullGame, 'listings' | 'stage'>, system: System | undefined, isFramed = false) => {
  const played = listings.find(({ webPlayer }) => webPlayer)
  if (played) return { does: 'play', label: 'Play', listing: played, player: played.webPlayer! } as const
  const launched = !isFramed && listings.find(listing => listing.launcher && mayHave(listing))
  if (launched) return { does: 'open', label: 'Play', listing: launched, href: launched.launcher! } as const
  for (const listing of listings) {
    const file = fileFor(listing, system)
    if (!file) continue
    const label = file.systems.length && !runsOn(file, system) ? `Download for ${SYSTEM_NAMES[file.systems[0]!]}` : 'Download'
    return { does: 'download', label, listing, file } as const
  }
  const [best] = listings
  if (!best || (stage === 'UPCOMING' && !best.price)) return undefined
  return { does: 'open', label: best.isOwned || !best.price ? 'Open' : best.price.amount ? 'Buy' : 'Get', listing: best, href: best.url } as const
}

const LETTERS = 600
/** The first parts of a description, as much as one reads before deciding on more. A picture fills the place alone. */
export const beginning = (blocks: FullGame['description']) => {
  let letters = 0
  return blocks.filter(({ heading, paragraph, items, image }) => {
    if (letters >= LETTERS) return false
    letters += image ? LETTERS : (heading ?? paragraph ?? items?.join('') ?? '').length
    return true
  })
}

const titles = new Intl.Collator('en', { numeric: true, sensitivity: 'base', ignorePunctuation: true })
const sortable = (title: string) => title.replace(/^(the|an?) /i, '')

export const SORTS = {
  title: { name: 'Title', compare: (one: Card, other: Card) => titles.compare(sortable(one.title), sortable(other.title)) },
  newest: { name: 'Newest', compare: (one: Card, other: Card) => (other.releaseDate ?? '').localeCompare(one.releaseDate ?? '') },
}
export type Sort = keyof typeof SORTS

/** The games whose title has these words, however they are written. */
export const matching = (games: readonly Card[], search: string) => {
  const key = titleKey(search)
  return key ? games.filter(({ title }) => titleKey(title).includes(key)) : []
}
