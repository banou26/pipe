/** The other ids of the game an id names. */
export type KnownIds = (id: string) => readonly string[]

/** Reads the table scripts/known-ids.ts writes: a game a line, by itch.io's number and address, GOG's slug and Steam's number. */
export const readKnownIds = (table: string): KnownIds => {
  const games = new Map<string, string[]>()
  for (const line of table.split('\n')) {
    const values = line.split('\t')
    const ids = ['itch-id', 'itch', 'gog-slug', 'steam'].flatMap((name, index) => values[index] ? [`${name}:${values[index]}`] : [])
    for (const id of ids) games.set(id, ids)
  }
  return id => games.get(id) ?? []
}
