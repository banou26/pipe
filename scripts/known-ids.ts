// Writes src/worker/known-ids.tsv, the table of which itch.io, GOG and Steam ids are one game, from Wikidata, whose data is
// in the public domain (CC0), and from known-ids-fixes.tsv: `npm run known-ids`.
import { readFileSync, writeFileSync } from 'node:fs'

import { askProducts } from './gog-catalogue.ts'

const PROPERTIES = { P12813: 'itchId', P7294: 'itchUrl', P2725: 'gogSlug', P1733: 'steam' } as const
type Field = (typeof PROPERTIES)[keyof typeof PROPERTIES]
const FIELDS = ['itchId', 'itchUrl', 'gogSlug', 'steam'] as const satisfies Field[]

const query = `SELECT ?item ?property ?value WHERE {
  { SELECT DISTINCT ?item WHERE { ?item wdt:P7294|wdt:P12813|wdt:P2725 [] } }
  VALUES ?property { ${Object.keys(PROPERTIES).map(property => `wdt:${property}`).join(' ')} }
  ?item ?property ?value .
}`
const response = await fetch(`https://query.wikidata.org/sparql?${new URLSearchParams({ query })}`, {
  // Wikidata refuses a script that sends a browser's name.
  headers: { accept: 'text/csv', 'user-agent': 'game-id-table/1.0' },
})
if (!response.ok) throw Error(`Wikidata answered ${response.status}`)

const read: Record<Field, (value: string) => string | undefined> = {
  itchId: value => /^\d+$/.exec(value)?.[0],
  itchUrl: value => /^https?:\/\/([^./]+)\.itch\.io\/([^/?#]+)/.exec(value)?.slice(1).join('.').toLowerCase(),
  gogSlug: value => /^game\/(\w+)$/.exec(value)?.[1],
  steam: value => /^\d+$/.exec(value)?.[0],
}
const items = new Map<string, Record<Field, Set<string>>>()
const claims = new Map<string, Set<string>>()
for (const line of (await response.text()).trim().split(/\r?\n/).slice(1)) {
  const [item, property, ...rest] = line.split(',') as [string, string, ...string[]]
  const field = PROPERTIES[property.split('/').at(-1) as keyof typeof PROPERTIES]
  const id = read[field](rest.join(',').replace(/^"|"$/g, ''))
  if (!id) continue
  const ids = items.get(item) ?? { itchId: new Set(), itchUrl: new Set(), gogSlug: new Set(), steam: new Set() }
  ids[field].add(id)
  items.set(item, ids)
  claims.set(`${field} ${id}`, (claims.get(`${field} ${id}`) ?? new Set()).add(item))
}

// One of two ids in an item is as often wrong as right, and so is an id that two items claim, unless the other one only repeats
// what this one says: a game and its enhanced edition are often two items.
const lines = [...new Set([...items.values()].flatMap(ids => {
  const isRepeated = (item: string) => FIELDS.every(field => items.get(item)![field].isSubsetOf(ids[field]))
  const [itchId, itchUrl, gogSlug, steam] = FIELDS.map(field => {
    const claimants = (id: string) => [...claims.get(`${field} ${id}`)!]
    const own = [...ids[field]]
    const alone = own.filter(id => claimants(id).length === 1)
    const [id = '', ...more] = alone.length ? alone : own.filter(id => claimants(id).every(isRepeated))
    return more.length ? '' : id
  })
  return [itchId || itchUrl, gogSlug, steam].filter(Boolean).length > 1 ? [[itchId, itchUrl, gogSlug, steam].join('\t')] : []
}))]
if (lines.length < 9_000) throw Error(`Only ${lines.length} games, so something is missing`)

/** Found by looking at the stores. A line replaces all that name one of its ids, and one with a single id only takes a wrong one away. */
const fixes = readFileSync(new URL('known-ids-fixes.tsv', import.meta.url), 'utf8').trimEnd().split('\n')
const idsOf = (line: string) => line.split('\t').flatMap((id, column) => id ? [`${column} ${id}`] : [])
const fixed = new Set(fixes.flatMap(idsOf))
const named = [...lines.filter(line => !idsOf(line).some(id => fixed.has(id))), ...fixes.filter(line => idsOf(line).length > 1)]

/** GOG is asked by number, and Wikidata has the name in its address. That name stays for a game which GOG sells no more. */
const numbers = new Map((await askProducts('game,pack')).map(({ id, slug }) => [slug, id]))
if (numbers.size < 5_000) throw Error(`Only ${numbers.size} products at GOG, so something is missing`)
const table = named.map(line => line.split('\t').map((id, column) => column === 2 ? numbers.get(id) ?? id : id).join('\t'))

writeFileSync(new URL('../src/worker/known-ids.tsv', import.meta.url), `${table.sort().join('\n')}\n`)
console.log(`${table.length} games, ${table.map(line => line.split('\t')).filter(([itchId, itchUrl, gogSlug]) => (itchId || itchUrl) && gogSlug).length} of them at itch.io and GOG`)
