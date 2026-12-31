import PACKS from './packs.json' with { type: 'json' }

// GOG sells many a single game as a pack that holds it under the same title (scripts/gog-packs.ts). The shop shows the pack,
// while accounts, installers and the games database know the game inside, by a number of its own.

const games: Readonly<Record<string, string | undefined>> = PACKS
const packs = new Map(Object.entries(PACKS).map(([pack, game]) => [game, pack]))

/** The game inside a pack of one game, else the product itself. */
export const gameIn = (product: string) => games[product] ?? product
/** What the shop sells that game as. */
export const soldAs = (game: string) => packs.get(game) ?? game

/** The games among `ids`, each once. */
export const gameIds = (ids: readonly string[]) => [...new Set(ids.flatMap(id => /^gog:(\d+)$/.exec(id)?.[1] ?? []).map(product => `gog:${gameIn(product)}`))]
