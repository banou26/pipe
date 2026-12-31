import type { Game } from '../generated/schema/types.generated.ts'
import type { GameRow, Source } from '../sources/types.ts'
import type { Corrections, Row } from './clusters.ts'

import { createBus } from '../../fanout/index.ts'
import { clusterRows } from './clusters.ts'
import { entryUris, mergeRows } from './merge.ts'

/** The person's own choices about games, by entry uri. */
export type Choices = Corrections & { follows: ReadonlySet<string>, hides: ReadonlySet<string> }

const known = <Fields extends object>(fields: Fields) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Fields

/** Every entry the sources gave, in memory, and the games they make up. */
export const createStore = (sources: readonly Source[], choices: () => Choices) => {
  const bus = createBus<{ changed: undefined }>()
  const order = sources.map(({ origin }) => origin.id)
  const rows = new Map<string, Row>()
  // What an opened address says is one game, for as long as the app is open.
  const addressed: string[][] = []
  let clusters: Map<string, Row[]> | undefined
  let games = new WeakMap<Row[], Game>()

  const changed = () => {
    clusters = undefined
    bus.emit('changed', undefined)
  }

  const clusterOf = (uri: string) => {
    if (!clusters) {
      const { joined, apart } = choices()
      clusters = new Map()
      games = new WeakMap()
      for (const cluster of clusterRows([...rows.values()], { joined: [...joined, ...addressed], apart })) {
        for (const row of cluster) clusters.set(row.uri, cluster)
      }
    }
    return clusters.get(uri)
  }

  const gameOf = (uri: string) => {
    const cluster = entryUris(uri).map(clusterOf).find(Boolean)
    if (!cluster) return undefined
    const game = games.get(cluster) ?? mergeRows(cluster, order, choices())
    games.set(cluster, game)
    return game
  }

  return {
    /** What a source leaves out of a row stays what it said before. */
    put: ({ origin }: Pick<Source, 'origin'>, given: readonly GameRow[]) => {
      for (const row of given) {
        const before = rows.get(row.uri)
        const listing = row.listing && { ...before?.listing, ...known(row.listing) }
        rows.set(row.uri, { ...before, ...known(row), ...listing && { listing }, origin: origin.id, isStore: origin.isStore })
      }
      if (given.length) changed()
    },
    /** The entries named together in an address are one game. */
    address: (uri: string) => {
      const uris = entryUris(uri)
      if (uris.length < 2 || addressed.some(known => known.join() === uris.join())) return
      addressed.push(uris)
      changed()
    },
    game: gameOf,
    /** Every id the game behind `uri` is known by so far, those of the address first. */
    ids: (uri: string) => [...new Set([...entryUris(uri), ...entryUris(uri).flatMap(entry => gameOf(entry)?.ids ?? [])])],
    games: () => [...new Set([...rows.keys()].map(uri => gameOf(uri)!))],
    /** For a change the store cannot see: the person's choices. */
    changed,
    onChange: (listener: () => void) => bus.listen('changed', listener),
  }
}

export type Store = ReturnType<typeof createStore>
