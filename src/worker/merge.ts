import type { Game, Link, Listing } from '../generated/schema/types.generated.ts'
import type { Row } from './clusters.ts'

/** `ag:(gog:1,itch:maddy.celeste)`, or the entry's own uri where there is one alone. */
export const gameUri = (uris: readonly string[]) => uris.length === 1 ? uris[0]! : `ag:(${[...uris].sort().join(',')})`

/** Every entry a game's uri names. */
export const entryUris = (uri: string) => uri.match(/^ag:\((.*)\)$/)?.[1]?.split(',') ?? [uri]

const unique = <Item>(items: readonly Item[], key: (item: Item) => unknown = item => item) => {
  const seen = new Set()
  return items.filter(item => !seen.has(key(item)) && seen.add(key(item)))
}

const listingOf = (row: Row): Listing[] => row.isStore && row.listing ? [{
  uri: row.uri,
  origin: row.origin,
  title: row.title,
  isOwned: false,
  ...row.listing,
  systems: row.listing.systems ?? row.systems ?? [],
  files: row.listing.files ?? [],
}] : []

/** What a person owns first, then the lowest price of one currency, then the order of the sources. */
const byOffer = (one: Listing, other: Listing) =>
  Number(other.isOwned) - Number(one.isOwned)
  || (one.price && other.price && (one.price.currency === other.price.currency || !one.price.amount || !other.price.amount)
    ? one.price.amount - other.price.amount : 0)

/**
 * One game out of its entries, `rows` in the order they came. `order` names the sources whose word on a field counts most
 * first. A field nobody knows is empty.
 */
export const mergeRows = (rows: readonly Row[], order: readonly string[], { follows, hides }: { follows: ReadonlySet<string>, hides: ReadonlySet<string> }): Game => {
  const ranked = [...rows].sort((one, other) => order.indexOf(one.origin) - order.indexOf(other.origin))
  const first = <Field extends keyof Row>(field: Field) =>
    ranked.map(row => row[field]).find(value => Array.isArray(value) ? value.length : value !== undefined && value !== null && value !== '')
  const every = <Item>(pick: (row: Row) => readonly Item[] | undefined, key?: (item: Item) => unknown) => unique(ranked.flatMap(row => pick(row) ?? []), key)
  const listings = ranked.flatMap(listingOf).sort(byOffer)
  const uris = rows.map(({ uri }) => uri)

  return {
    _id: uris[0]!,
    uri: gameUri(uris),
    ids: every(row => [row.uri, ...row.ids ?? []]),
    title: ranked[0]!.title,
    kind: first('kind') ?? 'GAME',
    developers: first('developers') ?? [],
    publishers: first('publishers') ?? [],
    releaseDate: first('releaseDate'),
    isUnfinished: first('isUnfinished') ?? false,
    summary: first('summary'),
    description: first('description') ?? [],
    covers: every(row => row.covers, ({ url }) => url),
    screenshots: first('screenshots') ?? [],
    videos: first('videos') ?? [],
    systems: every(row => row.listing?.systems ?? row.systems),
    genres: first('genres') ?? [],
    tags: every(row => row.tags, tag => tag.toLowerCase()),
    languages: first('languages') ?? [],
    requirements: first('requirements') ?? [],
    listings,
    links: every<Link>(row => row.links, ({ name }) => name),
    isOwned: listings.some(({ isOwned }) => isOwned),
    isFollowed: uris.some(uri => follows.has(uri)),
    isHidden: uris.some(uri => hides.has(uri)),
  }
}
