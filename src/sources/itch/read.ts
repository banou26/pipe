// How itch.io writes what several of its answers have in common.
import type { Fetch } from '../../../fanout/index.ts'
import type { Image, Price, Rating, System } from '../../generated/schema/types.generated.ts'
import type { Element } from '../html.ts'

import { one } from '../html.ts'

/** The text of an answer, undefined where itch.io has nothing. */
export const textAt = async (fetch: Fetch, address: string) => {
  const response = await fetch(address)
  if (response.status === 404) return undefined
  if (!response.ok) throw Error(`itch.io answered ${response.status}`)
  return response.text()
}

/** `itch:<maker>.<game>` of a game's address or any address below it, in lower case as the table of known ids has it. */
export const uriOf = (address: string) => {
  const [, maker, game] = /^https:\/\/([\w-]+)\.itch\.io\/([\w-]+)/.exec(address) ?? []
  return game && `itch:${maker}.${game}`.toLowerCase()
}

/** What names a game: its address, and the number where the answer tells one. */
export const idsOf = (uri: string, number: string | number | undefined) => [uri, .../^\d+$/.test(`${number}`) ? [`itch-id:${number}`] : []]

/** The page of a game, from its uri or one of its files'. */
export const addressOf = (uri: string) => {
  const [, maker, game] = /^itch:([\w-]+)\.([\w-]+)/.exec(uri) ?? []
  return game && `https://${maker}.itch.io/${game}`
}

/** What `read` makes of a part of an answer, undefined for a part it cannot read: that costs one field, and not the game. */
export const attempt = <Value>(read: () => Value) => {
  try { return read() } catch { return undefined }
}

/** The day in UTC of `25 January 2018 @ 18:30 UTC`, or of a date as mails write it. */
export const dayOf = (text: string | undefined) => {
  const date = new Date(text?.replace(' @', '') ?? NaN)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10)
}

const CURRENCIES: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' }
/** By the sign alone, all that some answers tell. Canadian dollars have the sign of the American ones (1 of 684 games). */
export const currencyOf = (price: string) => CURRENCIES[price.replace(/[\d.,]/g, '')]

export const amountOf = (text: string) => Number(text.replace(/[^\d.]/g, ''))

export const FREE: Price = { amount: 0, fullAmount: 0, currency: 'USD' }

/** From texts such as `$1.99`, `5.40€` and `19.99`. A sale can run on a game that costs nothing, and changes nothing there. */
export const priceOf = (now: string, full?: string, currency?: string, saleEnds?: string): Price | undefined => {
  const [amount, fullAmount] = [amountOf(now), amountOf(full ?? now)]
  return currency ? { amount, fullAmount, currency, ...fullAmount > amount && { saleEnds: saleEnds?.slice(0, 10) } } : undefined
}

/** By the names itch.io has for them. */
export const SYSTEMS: Record<string, System> = { Windows: 'WINDOWS', macOS: 'MACOS', Linux: 'LINUX', Android: 'ANDROID', HTML5: 'WEB' }

/** The marks beside a game or a file. */
const MARKS: Record<System, string> = {
  WINDOWS: '.icon-windows8', MACOS: '.icon-apple', LINUX: '.icon-tux', ANDROID: '.icon-android', WEB: '.web_flag',
}
export const systemsOf = (element: Element) => (Object.keys(MARKS) as System[]).filter(system => one(MARKS[system], element))

/** The cover as lists show it. One that moves comes in its own size, which nothing tells. */
export const coverOf = (url: string): Image => url.includes('/315x250') ? { url, width: 315, height: 250 } : { url }

/** Whether a title or a file's name says so: `Freedemo-windows` and `CrushKingDemo.zip` do, a demon does not. */
export const isDemo = (name: string) => /[Dd]emo(?![a-z])|DEMO(?![A-Z])/.test(name)

/** `4.89 average rating from 2,720 total ratings` */
export const ratingOf = (text: string | undefined): Rating | undefined => {
  const [, stars, count] = /^([\d.]+) average rating from ([\d,]+)/.exec(text ?? '') ?? []
  return stars && count ? { score: Math.round(Number(stars) * 200) / 10, count: amountOf(count) } : undefined
}
