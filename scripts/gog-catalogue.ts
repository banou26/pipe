// GOG's catalogue, as the scripts beside this file ask it.
type Page = { pages: number, products: { id: string, slug: string, title: string }[] }

export const ask = async <Answer>(url: string): Promise<Answer | undefined> => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url).catch(() => undefined)
    if (response?.ok) return await response.json() as Answer
    if (response?.status === 404) return undefined
    await new Promise(resolve => setTimeout(resolve, 5_000 * (attempt + 1)))
  }
  throw Error(`No answer from ${url}`)
}

export const askCatalogue = async (question: Record<string, string>) => (await ask<Page>(`https://catalog.gog.com/v1/catalog?${new URLSearchParams({
  limit: '100', countryCode: 'US', currencyCode: 'USD', locale: 'en-US', ...question,
})}`))!

/** All that GOG sells today of some types, such as `game,pack`. */
export const askProducts = async (types: string) => {
  const askPage = (page: number) => askCatalogue({ productType: `in:${types}`, order: 'asc:title', page: String(page) })
  const { pages, products } = await askPage(1)
  for (let page = 2; page <= pages; page++) products.push(...(await askPage(page)).products)
  return products
}
