import type { Game } from '../generated/schema/types.generated.ts'
import type { GameRow, Source } from '../sources/types.ts'
import type { Corrections, Row } from './clusters.ts'
import type { KnownIds } from './known-ids.ts'

import { createBus } from '../../fanout/index.ts'
import { checkRow } from './check.ts'
import { clusterRows } from './clusters.ts'
import { withKnownIds } from './known-ids.ts'
import { mergeRows } from './merge.ts'

/** The person's own choices about games, by entry uri. */
export type Choices = Corrections & { follows: ReadonlySet<string>, hides: ReadonlySet<string> }

/**
 * Every entry the sources gave, in memory, and the games they make up. `knownIds` adds to the ids a source tells, and so does
 * the person who joined two entries: by those ids the other one is asked for as well.
 */
export const createStore = (sources: readonly Source[], choices: () => Choices, knownIds: KnownIds = () => []) => {
  const bus = createBus<{ changed: undefined }>()
  const order = sources.map(({ origin }) => origin.id)
  const rows = new Map<string, Row>()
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
      const withIds = (row: Row) => withKnownIds({ ...row, ids: [...row.ids ?? [], ...joined.get(row.uri)?.flatMap(({ uris }) => uris) ?? []] }, knownIds)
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

  /** Of what a source said twice about an entry the later word counts, and what it left out the second time stays. */
  const add = ({ origin }: Pick<Source, 'origin'>, given: readonly GameRow[], isLater: boolean) => {
    const fitting = given.flatMap(row => checkRow(row, { origin }) ?? [])
    for (const row of fitting) {
      const known = rows.get(row.uri) ?? row
      const [before, after] = isLater ? [known, row] : [row, known]
      const listing = (before.listing || after.listing) && { ...before.listing, ...after.listing } as Row['listing']
      rows.set(row.uri, { ...before, ...after, ...listing && { listing }, origin: origin.id, isStore: origin.isStore })
    }
    if (fitting.length) changed()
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
      for (const row of rows.values()) {
        if (row.origin === origin && row.listing?.isOwned && !owned.has(row.uri)) rows.set(row.uri, { ...row, listing: { ...row.listing, isOwned: false } })
      }
      changed()
    },
    /** For a change the store cannot see: the person's choices, or more known ids. */
    changed,
    onChange: (listener: () => void) => bus.listen('changed', listener),
  }
}

export type Store = ReturnType<typeof createStore>
