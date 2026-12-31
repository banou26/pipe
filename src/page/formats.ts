import type { Price, System } from '../generated/graphql.ts'

// Everything is written in English, with the digits 0 to 9 and without marks between thousands.
const LOCALE = 'en'

/** `Free`, `$4.99` or `¥1480`: a whole amount loses its empty cents. */
export const moneyText = (amount: number, currency: string) => amount === 0 ? 'Free' : new Intl.NumberFormat(LOCALE, {
  style: 'currency', currency, useGrouping: false, trailingZeroDisplay: 'stripIfInteger',
}).format(amount)

/** `-60%`, or undefined without a sale. */
export const saleText = ({ amount, fullAmount }: Pick<Price, 'amount' | 'fullAmount'>) =>
  amount < fullAmount ? `-${Math.round((1 - amount / fullAmount) * 100)}%` : undefined

const days = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' })
const months = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** `Jan 25, 2018` out of `2018-01-25`, `January 2018` out of `2018-01`. */
export const dayText = (day: string) => day.length === 4 ? day : (day.length === 7 ? months : days).format(new Date(day))

const soon = new Intl.DateTimeFormat(LOCALE, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const SOON = 300 * 24 * 60 * 60 * 1_000
/** `Jan 5` for a day everybody takes for the next one of that name, and one further away with its year. */
export const soonText = (day: string, now = Date.now()) => Date.parse(day) - now < SOON ? soon.format(new Date(day)) : dayText(day)

const UNITS = ['KB', 'MB', 'GB', 'TB']
/** `616 MB`, in units of 1024 as the stores count. Three digits are enough to tell files apart. */
export const sizeText = (bytes: number) => {
  const power = Math.min(Math.max(Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)), 1), UNITS.length)
  const size = bytes / 1024 ** power
  return `${size < 10 ? Math.round(size * 10) / 10 : Math.round(size)} ${UNITS[power - 1]}`
}

const languages = new Intl.DisplayNames(LOCALE, { type: 'language', fallback: 'code' })
/** `Brazilian Portuguese` out of `pt-BR`. */
export const languageText = (tag: string) => {
  try {
    return languages.of(tag) ?? tag
  } catch {
    return tag
  }
}

export const SYSTEM_NAMES = { WINDOWS: 'Windows', MACOS: 'macOS', LINUX: 'Linux', ANDROID: 'Android', WEB: 'Browser' } as const
/** Each store has an order of its own, and here they stand below each other. */
export const systemsText = (systems: readonly System[]) => Object.entries(SYSTEM_NAMES).flatMap(([system, name]) => systems.includes(system as System) ? [name] : []).join(', ')
