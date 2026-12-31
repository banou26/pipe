import type { Answer, Answers } from './context.ts'

import { readFileSync } from 'node:fs'

import { gog } from '../../../src/sources/gog/index.ts'
import { checked, fakeContext, taken } from './context.ts'

/** A saved answer, each time as a new copy. */
export const saved = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/gog/${name}.json`, import.meta.url), 'utf8'))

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
export const lastRow = async (...question: Parameters<typeof askProduct>) => checked(gog, await Array.fromAsync(askProduct(...question).rows())).at(-1)!
/** That row as the app takes it in, whatever of it cannot be read. */
export const lastTaken = async (...question: Parameters<typeof askProduct>) =>
  taken(gog, (await Array.fromAsync(askProduct(...question).rows())).slice(-1)).rows[0]!

export const STARDEW = '1453375253'
export const stardew = () => ({
  shown: saved('v2-stardew-valley'),
  files: saved('v1-stardew-valley'),
  price: saved('prices-stardew-valley-jp'),
  rating: saved('rating-stardew-valley'),
})
/** What the four say of an id they do not know. */
export const UNKNOWN = { shown: 404, files: 404, price: 400, rating: { value: 0, count: 0 } }
