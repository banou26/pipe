import type { GameRow } from '../sources/types.ts'

import { sameById, sameByName, titleKey } from './identity.ts'

/**
 * What one source said about one game, and whether that source is a store. Of its `ids` those in `known` are sure to be of
 * the same product. `makers` are all it ever named, since a store's list and its page may name another.
 */
export type Row = GameRow & { origin: string, isStore: boolean, known?: ReadonlySet<string>, makers?: readonly string[] }

/** What the person said against the grouping: pairs of entries that are one game, and pairs that are not. */
export type Corrections = { joined: readonly (readonly string[])[], apart: readonly (readonly string[])[] }

const group = <Key>(entries: Iterable<readonly [Key, Row]>) => {
  const groups = new Map<Key, Row[]>()
  for (const [key, row] of entries) {
    const found = groups.get(key)
    if (found) found.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()]
}

const pairs = (rows: readonly Row[]) => rows.flatMap((one, index) => rows.slice(index + 1).map(other => [one, other] as const))

/**
 * The rows of each game together, all in the order they came, which never decides who belongs together.
 *
 * The person's word comes first, then ids, then names. A store does not sell one game twice: a demo or an edition is a
 * product of its own that a catalogue often files under the same game. So where links of one kind would put two entries of
 * a store into one game, none of the links that lead there count, and a weaker kind may still settle it. The same holds for
 * two entries the person parted, whose own link never counts.
 */
export const clusterRows = (rows: readonly Row[], { joined, apart }: Corrections = { joined: [], apart: [] }): Row[][] => {
  const byUri = new Map(rows.map(row => [row.uri, row]))
  const parents = new Map<Row, Row>()
  const top = (row: Row): Row => {
    const parent = parents.get(row)
    return parent ? top(parent) : row
  }

  const areApart = (uris: ReadonlySet<string>) => apart.some(pair => pair.every(uri => uris.has(uri)))

  const link = (links: readonly (readonly [Row, Row])[], oncePerStore: boolean) => {
    const before = new Map(parents)
    const topsBefore = new Map(rows.map(row => [row, top(row)]))
    for (const [one, other] of links) {
      if (areApart(new Set([one.uri, other.uri]))) continue
      const [into, from] = [top(one), top(other)]
      if (into !== from) parents.set(from, into)
    }
    for (const web of group(rows.map(row => [top(row), row]))) {
      const uris = new Set(web.map(({ uri }) => uri))
      const twice = oncePerStore && group(web.filter(({ isStore }) => isStore).map(row => [row.origin, row]))
        .some(entries => new Set(entries.map(row => topsBefore.get(row))).size > 1)
      if (!twice && !areApart(uris)) continue
      for (const row of web) {
        const parent = before.get(row)
        if (parent) parents.set(row, parent)
        else parents.delete(row)
      }
    }
  }

  link(joined.flatMap(uris => pairs(uris.flatMap(uri => byUri.get(uri) ?? []))), false)
  const byId = Map.groupBy(rows.flatMap(row => [...new Set([row.uri, ...row.ids ?? []])].map(id => ({ id, row }))), ({ id }) => id)
  link([...byId].flatMap(([id, named]) => pairs(named.map(({ row }) => row)).filter(pair => sameById(...pair, id))), true)
  link(group(rows.map(row => [titleKey(row.title), row])).flatMap(pairs).filter(pair => sameByName(...pair)), true)

  return group(rows.map(row => [top(row), row]))
}
