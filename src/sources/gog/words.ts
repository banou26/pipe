import type { GameKind, Image, Price, Rating, Stage, System } from '../../generated/schema/types.generated.ts'
import type { GameRow } from '../types.ts'

import { tidy } from '../html.ts'
import { gameIn, soldAs } from './packs.ts'

// GOG's words for things, as Pipe says them.

export type Named = { name: string, slug: string }

/** Of makers, some of which have a space at the end, and of whatever else has a name. */
export const namesOf = (things: readonly (string | { name: string })[]) =>
  things.flatMap(thing => tidy(typeof thing === 'string' ? thing : thing.name) ?? [])

const SYSTEMS: Readonly<Record<string, System>> = { windows: 'WINDOWS', osx: 'MACOS', mac: 'MACOS', linux: 'LINUX' }
export const systemsOf = (names: readonly string[]) => names.flatMap(name => SYSTEMS[name] ?? [])

const STAGES: Readonly<Record<string, Stage>> = {
  'coming-soon': 'UPCOMING',
  preorder: 'UPCOMING',
  'early-access': 'EARLY',
  default: 'RELEASED',
  // Sold only inside a pack, or no longer.
  unavailable: 'RELEASED',
}
export const stageOf = (state: string) => STAGES[state]

/** Of the 37 codes seen on products, those that are no BCP 47 tag, or that of another language. */
const LANGUAGES: Readonly<Record<string, string>> = {
  bl: 'bg', br: 'pt-BR', cn: 'zh-Hans', cz: 'cs', es_mx: 'es-419', gk: 'el', jp: 'ja', sb: 'sr', zh: 'zh-Hant',
}
export const languageOf = (code: string) => LANGUAGES[code] ?? code

/**
 * Out of `2016.02.26` or `2016-02-26T00:00:00+01:00`, whose day is GOG's own: as a moment it is the day before in most places.
 * January 1 stands for a year of which no more is known: 33 of 127 games from before 2000 have it, and 1 of 1306 later ones.
 */
export const dayOf = (date: string | null | undefined) => date?.slice(0, 10).replaceAll('.', '-').replace('-01-01', '')

export const storeUrl = (slug: string) => `https://www.gog.com/en/game/${slug}`

/**
 * Reads each field on its own. One that GOG suddenly writes another way stands as the error it gave: the check that every
 * row passes reports it and leaves it out, so it costs neither the row nor the page.
 */
export const fieldsOf = <Fields extends object>(reads: { [Name in keyof Fields]: () => Fields[Name] }) =>
  Object.fromEntries(Object.entries<() => unknown>(reads).map(([name, read]) => {
    try { return [name, read()] } catch (error) { return [name, error] }
  })) as Fields

export const entryOf = (product: string | number, slug: string, title: string) => {
  const id = gameIn(String(product))
  return {
    uri: `gog:${id}`,
    ids: [...new Set([`gog:${id}`, `gog:${soldAs(id)}`, `gog-slug:${slug}`])],
    ...fieldsOf({ title: () => tidy(title)! }),
  } satisfies GameRow
}

/** The rows of a list, without whatever in it names no product. */
export const rowsOf = <Item extends { id: string | number, slug: string }>(items: readonly Item[], rowOf: (item: Item) => GameRow) =>
  items.filter(item => item?.id && item.slug).map(rowOf)

export const kindOf = ({ id, type, title, tags, price, stage, isInstallable = true }: {
  id: string
  type: string
  title: string
  tags: readonly Named[]
  price?: Price | undefined
  stage?: Stage | undefined
  isInstallable?: boolean
}): GameKind => {
  if (type === 'dlc') return 'ADDON'
  if (type === 'pack') return gameIn(id) === id ? 'PACK' : 'GAME'
  // A full game can have "Prologue" in its name, but it costs something.
  if (price?.fullAmount === 0 && (tags.some(({ slug }) => slug === 'demo') || /\b(demo|prologue)\b/i.test(title))) return 'DEMO'
  // Soundtracks and art books sold as games. Their tag "ost" tells nothing, half of the products that have it are games.
  return isInstallable || stage === 'UPCOMING' ? 'GAME' : 'OTHER'
}

/** `score` from 0 to 100. */
export const ratingOf = (score: number, count: number): Rating | undefined => count ? { score, count } : undefined

/**
 * A picture in the sizes two of GOG's formatters make, by the hash that every address of it holds, and none for an address
 * without one. What a name in `_2x` makes is squeezed harder, so that the larger picture weighs less.
 */
export const pictures = (address: string | undefined, formatter: string, preview: string, size?: { width: number, height: number }): Image[] => {
  const hash = /[0-9a-f]{64}/.exec(address ?? '')?.[0]
  const url = (formatter: string) => `https://images.gog-statics.com/${hash}_${formatter}.webp`
  return hash ? [{ url: url(formatter), ...size, preview: url(preview) }] : []
}

/** Some old upright covers are half as large, in the same shape, and nothing tells which. */
export const coversOf = (upright: string | undefined, wide: string | undefined) => [
  ...pictures(upright, 'product_tile_374h_2x', 'product_tile_117h_2x', { width: 342, height: 482 }),
  ...pictures(wide, 'product_tile_540w_2x', 'product_tile_117h_2x', { width: 1080, height: 500 }),
]

/** Without a size, which GOG does not tell: 1920 x 1080 for most, 800 x 600 or 710 x 533 for old games. */
export const screenshotsOf = (addresses: readonly string[]) =>
  addresses.flatMap(address => pictures(address, 'ggvgl_2x', 'product_card_screenshot_600'))
