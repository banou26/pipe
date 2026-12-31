import type { Game } from '../generated/schema/types.generated.ts'
import type { GameRow, Source } from '../sources/types.ts'
import type { Corrections, Row } from './clusters.ts'
import type { KnownIds } from './known-ids.ts'

import { createBus } from '../../fanout/index.ts'
import { checkRow } from './check.ts'
import { clusterRows } from './clusters.ts'
import { mergeRows } from './merge.ts'

/** The person's own choices about games, by entry uri. */
export type Choices = Corrections & { follows: ReadonlySet<string>, hides: ReadonlySet<string> }

/** Every entry the sources gave, in memory, and the games they make up. `knownIds` adds to the ids a source tells. */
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
      const withIds = (row: Row): Row => ({ ...row, ids: [...new Set([row.uri, ...row.ids ?? []].flatMap(id => [id, ...knownIds(id)]))] })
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

  return {
    /** What a source leaves out of a row stays what it said before. */
    put: ({ origin }: Pick<Source, 'origin'>, given: readonly GameRow[]) => {
      const fitting = given.flatMap(row => checkRow(row, { origin }) ?? [])
      for (const row of fitting) {
        const before = rows.get(row.uri)
        const listing = row.listing && { ...before?.listing, ...row.listing }
        rows.set(row.uri, { ...before, ...row, ...listing && { listing }, origin: origin.id, isStore: origin.isStore })
      }
      if (fitting.length) changed()
    },
    has: (uri: string) => rows.has(uri),
    /** The game that has this entry, or is known by this id. */
    game: gameOf,
    /** What each source said about that game. */
    entries: (id: string): readonly Row[] => clusterOf(id) ?? [],
    games: () => [...new Set([...rows.keys()].map(uri => gameOf(uri)!))],
    /** The person has left their account at a store, so nothing there is theirs any more. */
    disown: (origin: string) => {
      for (const row of rows.values()) {
        if (row.origin === origin && row.listing?.isOwned) rows.set(row.uri, { ...row, listing: { ...row.listing, isOwned: false } })
      }
      changed()
    },
    /** For a change the store cannot see: the person's choices, or more known ids. */
    changed,
    onChange: (listener: () => void) => bus.listen('changed', listener),
  }
}

export type Store = ReturnType<typeof createStore>
