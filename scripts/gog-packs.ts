// Writes src/sources/gog/packs.json: `npm run gog-packs`, about twelve minutes. GOG sells many a single game as a pack that
// holds it. The shop shows the pack, and whoever bought it owns the game inside, which has a number of its own.
import { writeFileSync } from 'node:fs'

import { titleKey } from '../src/worker/identity.ts'
import { ask, askCatalogue, askProducts } from './gog-catalogue.ts'

type Pack = { _links: { includesGames?: { href: string }[] } }
type Product = { id: number, title: string, game_type: string }

const packs = await askProducts('pack')

/** Every pack with what is inside, by three askers of one question a second each. */
const inside = new Map<string, string[]>()
const left = packs.map(({ id }) => id).values()
await Promise.all(Array.from({ length: 3 }, async () => {
  for (const id of left) {
    const [pack] = await Promise.all([ask<Pack>(`https://api.gog.com/v2/games/${id}?locale=en-US`), new Promise(resolve => setTimeout(resolve, 1_000))])
    inside.set(id, pack?._links.includesGames?.flatMap(({ href }) => /\/games\/(\d+)/.exec(href)?.[1] ?? []) ?? [])
    if (inside.size % 100 === 0) console.log(`${inside.size} of ${packs.length} packs`)
  }
}))

/** The games inside that the shop does not sell by themselves. */
const games = new Map<string, Product>()
const ids = [...new Set([...inside.values()].flat())]
for (let start = 0; start < ids.length; start += 50) {
  const some = ids.slice(start, start + 50)
  const [products, sold] = await Promise.all([ask<Product[]>(`https://api.gog.com/products?ids=${some.join(',')}`), askCatalogue({ offerIds: `in:${some.join(',')}` })])
  for (const product of products ?? []) {
    if (product.game_type === 'game' && !sold.products.some(({ id }) => id === String(product.id))) games.set(String(product.id), product)
  }
}

/** The pack that has the title of the game, and where there is none the one that holds nothing else. */
const named = packs.flatMap(({ id, title }) => {
  const game = inside.get(id)!.find(one => games.has(one) && titleKey(games.get(one)!.title) === titleKey(title))
  return game ? [[id, game] as const] : []
})
const alone = packs.flatMap(({ id }) => {
  const [game, ...others] = inside.get(id)!
  return game && !others.length && games.has(game) && !named.some(([, known]) => known === game) ? [[id, game] as const] : []
})
const found = [...named, ...alone]
if (found.length < 100) throw Error(`Only ${found.length} packs stand for a game, so something is missing`)

writeFileSync(new URL('../src/sources/gog/packs.json', import.meta.url), `${JSON.stringify(Object.fromEntries(found)).replaceAll(',', ',\n')}\n`)
console.log(`${packs.length} packs, ${found.length} of them one game`)
