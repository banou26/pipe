import type { Price } from '../../generated/schema/types.generated.ts'
import type { SourceContext } from '../types.ts'

import { askJson } from './ask.ts'

type Prices = { _embedded: { prices: { currency: { code: string }, basePrice: string, finalPrice: string }[] } }

/** Out of `1999 USD`. It is in hundredths for every currency: 1,480 yen are `148000 JPY`. */
const amountOf = (money: string) => parseInt(money, 10) / 100

/**
 * What a product costs where the person is, undefined when GOG does not sell it there.
 *
 * Asked without a currency GOG lists all that the country can pay in, in no order that tells the local one. That is the
 * country's own, whose code begins with the country's, else the first that is not the dollar: right for 52 of 52 countries.
 */
export const priceOf = async (id: string, context: SourceContext): Promise<Price | undefined> => {
  const answer = await askJson<Prices>(`https://api.gog.com/products/${id}/prices?countryCode=${context.country}`, context, 400)
  const prices = answer?._embedded.prices ?? []
  const price = prices.find(({ currency }) => currency.code.startsWith(context.country))
    ?? prices.find(({ currency }) => currency.code !== 'USD') ?? prices[0]
  return price && { amount: amountOf(price.finalPrice), fullAmount: amountOf(price.basePrice), currency: price.currency.code }
}

const STARDEW_VALLEY = '1453375253'
const UNITED_STATES = { countryCode: 'US', currencyCode: 'USD' }
const markets = new Map<string, typeof UNITED_STATES>()

/**
 * The country and currency to ask the catalogue for. In a currency that the country does not have it leaves out every game
 * that costs something, and for one of the few countries GOG does not know, such as Curaçao, every game that is out: those
 * see what the United States do. Each asker waits for its own question, so that one who leaves takes nothing from the others.
 */
export const marketOf = async (context: SourceContext) => {
  const known = markets.get(context.country)
  if (known) return known
  const price = await priceOf(STARDEW_VALLEY, context)
  const market = price ? { countryCode: context.country, currencyCode: price.currency } : UNITED_STATES
  markets.set(context.country, market)
  return market
}
