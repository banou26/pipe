import type { GameRow } from '../sources/types.ts'

import { sameByName, titleKey } from './same-name.ts'

/** What one source said about one game, and whether that source is a store. */
export type Row = GameRow & { origin: string, isStore: boolean }

/** What the person said against the grouping: entries that are one game, and pairs that are not. */
export type Corrections = { joined: readonly string[][], apart: readonly (readonly [string, string])[] }

const group = <Key>(entries: Iterable<readonly [Key, Row]>) => {
  const groups = new Map<Key, Row[]>()
  for (const [key, row] of entries) {
    const found = groups.get(key)
    if (found) found.push(row)
    else groups.set(key, [row])
  }
  return groups.values()
}

/**
 * The rows of each game together, all in the order they came. The person's word comes first, then ids, then a name and maker
 * that agree. A weaker sign never joins what the person parted, and a name never gives a game a second entry in one store.
 */
export const clusterRows = (rows: readonly Row[], { joined, apart }: Corrections = { joined: [], apart: [] }): Row[][] => {
  const byUri = new Map(rows.map(row => [row.uri, row]))
  const clusters = new Map(rows.map(row => [row, [row]]))
  const parted = new Map<string, Set<string>>()
  for (const [one, other] of apart) {
    for (const [from, to] of [[one, other], [other, one]] as const) parted.set(from, (parted.get(from) ?? new Set()).add(to))
  }

  const unite = (one: Row, other: Row, allowed?: (into: Row[], from: Row[]) => boolean) => {
    const [into, from] = [clusters.get(one)!, clusters.get(other)!]
    if (into === from || into.some(({ uri }) => from.some(row => parted.get(uri)?.has(row.uri)))) return
    if (allowed && !allowed(into, from)) return
    into.push(...from)
    for (const row of from) clusters.set(row, into)
  }

  for (const uris of joined) {
    const [first, ...others] = uris.flatMap(uri => byUri.get(uri) ?? [])
    for (const other of others) unite(first!, other)
  }
  for (const [first, ...others] of group(rows.flatMap(row => (row.ids ?? [row.uri]).map(id => [id, row] as const)))) {
    for (const other of others) unite(first!, other)
  }
  for (const named of group(rows.map(row => [titleKey(row.title), row] as const))) {
    for (const [index, one] of named.entries()) {
      for (const other of named.slice(index + 1)) {
        if (sameByName(one, other)) unite(one, other, (into, from) => !into.some(({ origin }) => from.some(row => row.origin === origin)))
      }
    }
  }
  return [...group(rows.map(row => [clusters.get(row)!, row] as const))]
}
