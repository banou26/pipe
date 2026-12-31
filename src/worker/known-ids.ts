import type { Row } from './clusters.ts'

import { isOwn } from './identity.ts'

/** The other ids of the game an id names. */
export type KnownIds = (id: string) => readonly string[]

/**
 * A store's row with every id that leads on from its own. What the table says about the store's own ids is `known`. An id of
 * another store, such as the link to Steam that people put on their itch.io page, names the game and not always the product
 * of the page, which can be another one than the table has for that store. A place that only knows games speaks of the one
 * entry it was asked by, so its row stays as it is.
 */
export const withKnownIds = (row: Row, knownIds: KnownIds): Row => {
  if (!row.isStore) return row
  const [own, foreign] = [true, false].map(is => [row.uri, ...row.ids ?? []].filter(id => isOwn(row, id) === is)) as [string[], string[]]
  const known = new Set(own.flatMap(knownIds))
  return { ...row, ids: [...new Set([...own, ...foreign, ...known, ...foreign.flatMap(knownIds).filter(id => !isOwn(row, id))])], known }
}

/** Reads the table scripts/known-ids.ts writes: a game a line, by itch.io's number and address, GOG's number or name, and Steam's number. */
export const readKnownIds = (table: string): KnownIds => {
  const games = new Map<string, string[]>()
  for (const line of table.split('\n')) {
    const values = line.split('\t')
    const ids = ['itch-id', 'itch', /^\d+$/.test(values[2] ?? '') ? 'gog' : 'gog-slug', 'steam'].flatMap((name, index) => values[index] ? [`${name}:${values[index]}`] : [])
    for (const id of ids) games.set(id, ids)
  }
  return id => games.get(id) ?? []
}
