import type { Game } from '../generated/schema/types.generated.ts'
import type { GameRow, Source } from '../sources/types.ts'
import type { Corrections, Row } from './clusters.ts'
import type { KnownIds } from './known-ids.ts'

import { createBus } from '../../fanout/index.ts'
import { checkRow } from './check.ts'
import { clusterRows } from './clusters.ts'
import { withKnownIds } from './known-ids.ts'
import { mergeRows, unique } from './merge.ts'

/** The person's own choices about games, by entry uri. */
export type Choices = Corrections & { follows: ReadonlySet<string>, hides: ReadonlySet<string>, wereFree?: ReadonlyMap<string, boolean | undefined> }

/**
 * Every entry the sources gave, in memory, and the games they make up. `knownIds` adds to the ids a source tells, and so does
 * the person who joined two entries: by those ids the other one is asked for as well.
 */
export const createStore = (sources: readonly Source[], choices: () => Choices, knownIds: KnownIds = () => []) => {
  const bus = createBus<{ changed: undefined }>()
  const order = sources.map(({ origin }) => origin.id)
  const rows = new Map<string, Row>()
  /** The entry that has a game's own number, such as `itch-id:7`, which stays when its maker gives it another address. */
  const numbered = new Map<string, string>()
  let clusters: Map<string, Row[]> | undefined
  let games = new WeakMap<Row[], Game>()

  const changed = () => {
    clusters = undefined
    bus.emit('changed', undefined)
  }

  const clusterOf = (id: string) => {
    if (!clusters) {
      clusters = new Map()
      games = new WeakMap()
      const joined = Map.groupBy(choices().joined.flatMap(uris => uris.map(uri => ({ uri, uris }))), ({ uri }) => uri)
      const withIds = (row: Row) => withKnownIds({ ...row, wasFree: choices().wereFree?.get(row.uri), ids: [...row.ids ?? [], ...joined.get(row.uri)?.flatMap(({ uris }) => uris) ?? []] }, knownIds)
      const found = clusterRows([...rows.values()].map(withIds), choices())
      for (const cluster of found) for (const row of cluster) clusters.set(row.uri, cluster)
      for (const cluster of found) {
        for (const id of cluster.flatMap(({ ids }) => ids ?? [])) if (!clusters.has(id)) clusters.set(id, cluster)
      }
    }
    return clusters.get(id)
  }

  const gameOf = (id: string) => {
    const cluster = clusterOf(id)
    if (!cluster) return undefined
    const game = games.get(cluster) ?? mergeRows(cluster, order, choices())
    games.set(cluster, game)
    return game
  }

  /** The entry a row belongs to. One that got another address keeps its first uri here, by which the person chose it. */
  const uriOf = ({ uri, ids = [] }: GameRow, origin: string) => {
    const number = ids.find(id => id.startsWith(`${origin}-id:`)) ?? ''
    const first = ids.find(id => id !== uri && rows.get(id)?.origin === origin) ?? numbered.get(number) ?? uri
    if (number) numbered.set(number, first)
    return first
  }

  /** Of what a source said twice about an entry the later word counts, and what it left out the second time stays. */
  const add = ({ origin }: Pick<Source, 'origin'>, given: readonly GameRow[], isLater: boolean) => {
    let isNews = false
    for (const row of given.flatMap(row => checkRow(row, { origin }) ?? [])) {
      const uri = uriOf(row, origin.id)
      if (uri !== row.uri) isNews = rows.delete(row.uri) || isNews
      const known: GameRow & Partial<Row> = rows.get(uri) ?? row
      const [before, after] = isLater ? [known, row] : [row, known]
      const listing = (before.listing || after.listing) && { ...before.listing, ...after.listing } as Row['listing']
      // A list can leave out the last day of a sale.
      if (listing?.price && listing.price.amount === before.listing?.price?.amount) listing.price = { ...before.listing.price, ...listing.price }
      const next: Row = {
        ...before,
        ...after,
        uri,
        ids: unique([...known.ids ?? [], row.uri, ...row.ids ?? []]),
        makers: unique([...known.makers ?? [], ...row.developers ?? [], ...row.publishers ?? []]),
        ...listing && { listing },
        origin: origin.id,
        isStore: origin.isStore,
      }
      // A library is read again at every start, and most often says what its copy said.
      if (JSON.stringify(next) === JSON.stringify(rows.get(uri))) continue
      rows.set(uri, next)
      isNews = true
    }
    if (isNews) changed()
  }

  return {
    put: (source: Pick<Source, 'origin'>, given: readonly GameRow[]) => add(source, given, true),
    /** Takes in what a source said on an earlier visit. */
    recall: (source: Pick<Source, 'origin'>, given: readonly GameRow[]) => add(source, given, false),
    /** The game that has this entry, or is known by this id. */
    game: gameOf,
    /** What each source said about that game. */
    entries: (id: string): readonly Row[] => clusterOf(id) ?? [],
    games: () => [...new Set([...rows.keys()].map(uri => gameOf(uri)!))],
    /** Of a store's entries the person owns only `owned`. */
    disown: (origin: string, owned: ReadonlySet<string> = new Set()) => {
      const gone = [...rows.values()].filter(row => row.origin === origin && row.listing?.isOwned && !row.ids!.some(id => owned.has(id)))
      for (const row of gone) rows.set(row.uri, { ...row, listing: { ...row.listing!, isOwned: false } })
      if (gone.length) changed()
    },
    /** For a change the store cannot see: the person's choices, or more known ids. */
    changed,
    onChange: (listener: () => void) => bus.listen('changed', listener),
  }
}

export type Store = ReturnType<typeof createStore>
