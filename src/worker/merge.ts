import type { Game, Link, Listing } from '../generated/schema/types.generated.ts'
import type { Row } from './clusters.ts'

import { titleKey } from './identity.ts'

/** Each thing once, the first of those with one `key`. */
export const unique = <Item>(items: readonly Item[], key: (item: Item) => unknown = item => item) => {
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

/**
 * What a person owns first, then what costs nothing, then the lowest price of each currency after the other, in the order of
 * the sources, and last what has no price.
 */
const byOffer = (listings: readonly Listing[]) => {
  const currencies = listings.map(({ price }) => price?.currency)
  const rank = ({ isOwned, price }: Listing): [group: number, amount: number] => {
    if (isOwned) return [-2, 0]
    if (!price) return [Infinity, 0]
    return price.amount ? [currencies.indexOf(price.currency), price.amount] : [-1, 0]
  }
  return listings.toSorted((one, other) => {
    const [[group, amount], [otherGroup, otherAmount]] = [rank(one), rank(other)]
    return group === otherGroup ? amount - otherAmount : group - otherGroup
  })
}

/**
 * One game out of its entries, `rows` in the order they came. `order` names the sources whose word on a field counts most
 * first. A field nobody knows is empty.
 */
export const mergeRows = (rows: readonly Row[], order: readonly string[], { follows, hides }: { follows: ReadonlySet<string>, hides: ReadonlySet<string> }): Game => {
  const ranked = [...rows].sort((one, other) => order.indexOf(one.origin) - order.indexOf(other.origin))
  const first = <Field extends keyof Row>(field: Field) =>
    ranked.map(row => row[field]).find(value => Array.isArray(value) ? value.length : value !== undefined && value !== null && value !== '')
  const every = <Item>(pick: (row: Row) => readonly Item[] | undefined, key?: (item: Item) => unknown) => unique(ranked.flatMap(row => pick(row) ?? []), key)
  // One store may sell an edition alone, and another one the plain game for less.
  const plain = ranked.filter(({ isStore, title }) => isStore && titleKey(ranked[0]!.title).startsWith(titleKey(title)))
    .sort((one, other) => titleKey(one.title).length - titleKey(other.title).length)
  const listings = byOffer(ranked.flatMap(listingOf))
  const uris = rows.map(({ uri }) => uri)
  const stages = ranked.flatMap(({ stage }) => stage ?? [])
  // A game that one store still waits for is out as soon as another has it.
  const stage = stages.find(stage => stage !== 'UPCOMING') ?? stages[0] ?? 'RELEASED'
  // The first of the days, since a store can have that of a later edition. A year alone gives way to a day in it.
  const [releaseDate] = ranked.flatMap(row => stage === 'UPCOMING' || row.stage !== 'UPCOMING' ? row.releaseDate ?? [] : [])
    .sort((one, other) => parseInt(one, 10) - parseInt(other, 10) || other.length - one.length || one.localeCompare(other))
  const inLibrary = rows.filter(({ uri, listing }) => listing?.isOwned || follows.has(uri)).map(({ uri }) => uri)

  return {
    uri: (rows.find(({ isStore }) => isStore) ?? rows[0]!).uri,
    ids: every(row => [row.uri, ...row.ids ?? []]),
    title: (plain[0] ?? ranked[0]!).title,
    kind: first('kind') ?? 'GAME',
    developers: first('developers') ?? [],
    publishers: first('publishers') ?? [],
    releaseDate,
    stage,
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
    // Who hid one of two entries before Pipe found them to be one game wants to keep the other.
    isHidden: inLibrary.length ? inLibrary.every(uri => hides.has(uri)) : uris.some(uri => hides.has(uri)),
  }
}
