import type { GameRow, Source, SourceContext } from '../../../src/sources/types.ts'

import { readFileSync } from 'node:fs'
import { expect } from 'vite-plus/test'

import { gog } from '../../../src/sources/gog/index.ts'
import { checkRow } from '../../../src/worker/check.ts'

/** A saved answer, each time as a new copy. */
export const saved = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/gog/${name}.json`, import.meta.url), 'utf8'))

/** JSON for an object, a page for a text, and nothing but its status for a number. */
type Given = object | string | number
type Answer = Given | ((url: URL) => Given | Promise<Given>)
export type Answers = Record<string, Answer>

/** Stands in for the network. `answers` go by host and path, and an address without one fails as if it could not be reached. */
export const fakeContext = (answers: Answers, country = 'JP') => {
  const asked: URL[] = []
  const askedSignedIn: Request[] = []
  const answer = async (url: URL) => {
    const known = answers[url.host + url.pathname]
    const given = await (typeof known === 'function' ? known(url) : known)
    if (given === undefined) throw Error(`Nothing answers ${url.href}`)
    if (typeof given === 'number') return new Response('{}', { status: given, headers: { 'content-type': 'application/json' } })
    if (typeof given === 'string') return new Response(given, { headers: { 'content-type': 'text/html; charset=UTF-8' } })
    return Response.json(given)
  }
  const context: SourceContext = {
    country,
    fetch: input => {
      const url = new URL(new Request(input).url)
      asked.push(url)
      return answer(url)
    },
    ownFetch: () => Promise.reject(Error('GOG answers the relay')),
    accountFetch: (input, init) => {
      const request = new Request(input, init)
      askedSignedIn.push(request)
      return answer(new URL(request.url))
    },
  }
  return { context, asked, askedSignedIn }
}

export const every = async <Item>(items: AsyncIterable<Item>) => {
  const given: Item[] = []
  for await (const item of items) given.push(item)
  return given
}

/** The rows as the app takes them in, and what its check had to leave out of them. */
export const taken = (source: Source, rows: readonly GameRow[]) => {
  const faults: string[] = []
  return { rows: rows.flatMap(row => checkRow(row, source, fault => { faults.push(fault) }) ?? []), faults }
}

/** The rows, once each field of them is as the schema has it. */
export const checked = (source: Source, rows: readonly GameRow[]) => {
  expect(taken(source, rows).faults).toEqual([])
  return rows
}

/** The names of all that a row tells. */
export const told = ({ listing, ...row }: GameRow) =>
  Object.entries({ ...row, ...listing }).flatMap(([name, value]) => value === undefined ? [] : [name]).sort()

/** The answer again and again, each time with another field of one of its parts gone, empty or of another kind. */
export const spoiled = <Answer extends object>(answer: Answer, partOf: (answer: Answer) => object) =>
  Object.keys(partOf(answer)).flatMap(field => [undefined, null, {}, 5, '', [null]].map(value => {
    const copy = structuredClone(answer)
    Object.assign(partOf(copy), { [field]: value })
    return { field, copy, change: `${field}: ${JSON.stringify(value)}` }
  }))

/** The four addresses of a product, by what they tell. */
const addressesOf = (id: string) => ({
  shown: `api.gog.com/v2/games/${id}`,
  files: `api.gog.com/products/${id}`,
  price: `api.gog.com/products/${id}/prices`,
  rating: `reviews.gog.com/v1/products/${id}/averageRating`,
})
export type Part = keyof ReturnType<typeof addressesOf>
export const askProduct = (id: string, answers: Partial<Record<Part, Answer>>, others: Answers = {}) => {
  const addresses = addressesOf(id)
  const own = Object.entries(answers).map(([part, answer]) => [addresses[part as Part], answer])
  const { context, asked } = fakeContext({ ...Object.fromEntries(own), ...others })
  return { asked, rows: () => gog.game!(`gog:${id}`, context) }
}
export const lastRow = async (...question: Parameters<typeof askProduct>) => checked(gog, await every(askProduct(...question).rows())).at(-1)!
/** That row as the app takes it in, whatever of it cannot be read. */
export const lastTaken = async (...question: Parameters<typeof askProduct>) =>
  taken(gog, (await every(askProduct(...question).rows())).slice(-1)).rows[0]!

export const STARDEW = '1453375253'
export const stardew = () => ({
  shown: saved('v2-stardew-valley'),
  files: saved('v1-stardew-valley'),
  price: saved('prices-stardew-valley-jp'),
  rating: saved('rating-stardew-valley'),
})
/** What the four say of an id they do not know. */
export const UNKNOWN = { shown: 404, files: 404, price: 400, rating: { value: 0, count: 0 } }
