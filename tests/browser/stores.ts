// GOG, itch.io and Steam with a few made-up games, answering in the form of the real ones.
import type { Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

const fixture = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url), 'utf8')
const saved = (name: string) => JSON.parse(fixture(`gog/${name}.json`))

/** Signs in at GOG's own form, which stands among the other ways in where the extension is missing. */
export const connectGog = async (page: Page) => {
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await page.getByRole('button', { name: 'Email and password' }).click()
}

/** What a store asks for a game, and what it asked before a sale. */
type Offer = [now: number, full?: number]
type Game = { id: number, title: string, maker: string, gog?: Offer, itch?: Offer, steam?: Offer, isAsking?: boolean }

export const many = (name: string, first: number, count: number, more: (index: number) => Partial<Game>): Game[] =>
  Array.from({ length: count }, (_, index) => ({ id: first + index, title: `${name} ${index + 1}`, maker: `${name} Works`, ...more(index) }))

/** One game that all stores have, one that two have, one with a film, then enough of two stores for a second page. */
export const GAMES: Game[] = [
  { id: 1, title: 'Moon Garden', maker: 'Hollow Kettle', gog: [9.99], itch: [4.99, 14.99], steam: [12.99] },
  { id: 2, title: 'Harbor', maker: 'Tin Kestrel', gog: [20] },
  { id: 3, title: 'Lanterns', maker: 'Tin Kestrel', steam: [7.5, 15] },
  ...many('Knight', 100, 60, index => ({ gog: [index % 5 ? 19.99 : 0] })),
  ...many('Pixel', 300, 60, index => ({ itch: [index % 3 ? 2 : 0] })),
]

/** A game with long prices, on sale at two stores. Popular lists have no room left for it. */
export const DEAR: Game = { id: 5, title: 'Dear Game', maker: 'Tin Kestrel', gog: [20_069.99, 20_139.99], itch: [10_059.99, 10_119.99] }

/** A game that costs nothing, and whose page at itch.io asks for support before it gives a file. */
export const BOATS: Game = { id: 6, title: 'Paper Boats', maker: 'Tin Kestrel', itch: [0], isAsking: true }

const slugOf = ({ title }: Game) => title.toLowerCase().replaceAll(' ', '_')
const placeOf = ({ title, maker }: Game) => `https://${maker.toLowerCase().replaceAll(' ', '-')}.itch.io/${title.toLowerCase().replaceAll(' ', '-')}`
const money = (amount: number) => ({ amount: String(amount), currency: 'USD' })

const product = (game: Game) => ({
  ...saved('catalogue').products[0],
  id: String(game.id),
  slug: slugOf(game),
  title: game.title,
  productType: 'game',
  developers: [game.maker],
  publishers: [game.maker],
  price: { finalMoney: money(game.gog![0]), baseMoney: money(game.gog![1] ?? game.gog![0]) },
})

const catalogue = ({ searchParams }: URL, games: Game[]) => {
  const [words, ids] = [searchParams.get('query')?.slice('like:'.length).toLowerCase(), searchParams.get('offerIds')?.slice('in:'.length).split(',')]
  const [page, limit] = [Number(searchParams.get('page') ?? 1), Number(searchParams.get('limit'))]
  const found = games.filter(({ id, title, gog }) => gog
    && (!words || title.toLowerCase().includes(words))
    && (!ids || ids.includes(String(id)))
    && (searchParams.get('price') !== 'between:0,0' || !gog[0])
    && (!searchParams.has('discounted') || gog[1]))
  return { pages: Math.ceil(found.length / limit), searchAlgo: found.length || !words ? 'default' : 'similarity', products: found.slice((page - 1) * limit, page * limit).map(product) }
}

const description = (game: Game) => {
  const { _links, _embedded, ...rest } = saved('v2-stardew-valley')
  return {
    ...rest,
    description: '<p>A garden at night.</p><img src="https://items.gog.com/garden.png"><img src="https://elsewhere.test/garden.png"><p>It grows.</p>',
    _links: { ..._links, store: { href: `https://www.gog.com/en/game/${slugOf(game)}` } },
    _embedded: { ..._embedded, product: { ..._embedded.product, id: game.id, title: game.title }, developers: [{ name: game.maker }], publishers: [{ name: game.maker }] },
  }
}

const cents = (amount: number) => `${Math.round(amount * 100)} USD`
const prices = ({ gog }: Game) => ({ _embedded: { prices: [{ currency: { code: 'USD' }, basePrice: cents(gog![1] ?? gog![0]), finalPrice: cents(gog![0]) }] } })

const item = (game: Game) => {
  const [now, full] = game.itch!
  return `<item><title>${game.title} [$${now}] [Windows] [Linux]</title><plainTitle>${game.title}</plainTitle><imageurl>https://img.itch.zone/${game.id}/315x250/a.png</imageurl>
    <price>$${now}</price><currency>USD</currency>${full ? `<fullPrice>$${full}</fullPrice><saleends>Tue, 05 Jan 2027 18:00:00 GMT</saleends>` : ''}<link>${placeOf(game)}</link>
    <description>A game by ${game.maker}.</description><pubDate>Tue, 10 Jun 2025 02:36:13 GMT</pubDate></item>`
}
const feed = (page: number, games: Game[]) => `<rss><channel>${games.filter(({ itch }) => itch).slice((page - 1) * 36, page * 36).map(item).join('')}</channel></rss>`

/** One of Steam's numbers for a game: none of them is also a number at GOG here. */
const steamItem = ({ id, title, maker, steam }: Game) => ({
  item_type: 0, id: 9000 + id, appid: 9000 + id, success: 1, visible: true, type: 0, name: title, store_url_path: `app/${9000 + id}/${title.replaceAll(' ', '_')}`,
  basic_info: { short_description: `A game by ${maker}.`, developers: [{ name: maker }], publishers: [{ name: maker }] },
  // In the year GOG has too: entries of more than five years apart are two games.
  release: { steam_release_date: 1_480_000_000 },
  platforms: { windows: true, mac: false, steamos_linux: true },
  reviews: { summary_filtered: { review_count: 900, percent_positive: 93 } },
  tagids: [19, 21],
  assets: { asset_url_format: `steam/apps/${9000 + id}/\${FILENAME}?t=1`, header: 'header.jpg', main_capsule: 'capsule_616x353.jpg' },
  best_purchase_option: { final_price_in_cents: String(steam![0] * 100), ...steam![1] && { original_price_in_cents: String(steam![1] * 100) } },
  screenshots: { all_ages_screenshots: [{ filename: 'steam/apps/1/ss_1.jpg', ordinal: 0 }] },
  trailers: { highlights: [{
    trailer_name: 'Trailer', trailer_url_format: 'steam/apps/${FILENAME}?t=1', screenshot_medium: '1/movie.293x165.jpg', screenshot_full: '1/movie_full.jpg',
    microtrailer: [{ filename: '1/microtrailer.webm', type: 'video/webm' }, { filename: '1/microtrailer.mp4', type: 'video/mp4' }],
    adaptive_trailers: [{ cdn_path: '1/hls_264_master.m3u8', encoding: 'hls_h264' }],
  }] },
})

const steamAnswer = (pathname: string, question: { ids?: { appid: number }[], search_term?: string, query?: { start: number, filters: { price_filters?: object } } }, games: Game[]) => {
  if (pathname.includes('/GetTagList/')) return { tags: [{ tagid: 19, name: 'Action' }, { tagid: 21, name: 'Adventure' }] }
  if (pathname.includes('/GetPriceStops/')) return { price_stops: [{ formatted_amount: '$0.99', amount_in_cents: '99' }], currency_code: 'USD' }
  const { ids, search_term: words, query } = question
  const found = games.filter(({ id, title, steam }) => steam
    && (!ids || ids.some(({ appid }) => appid === 9000 + id))
    && (!words || title.toLowerCase().includes(words.toLowerCase()))
    && (!query?.filters.price_filters || steam[1]))
  // It has an entry for every number, without a name for one that is not in the store.
  if (ids) return { store_items: ids.map(({ appid }) => found.map(steamItem).find(item => item.appid === appid) ?? { id: appid, appid: 0, success: 15, name: '' }) }
  const metadata = { total_matching_records: found.length, start: query?.start ?? 0, count: found.length }
  return query?.start || !found.length ? { metadata } : { metadata, store_items: found.map(steamItem) }
}

const cells = (words: string, games: Game[]) => games.filter(({ title, itch }) => itch && title.toLowerCase().includes(words)).map(game => `
  <div class="game_cell" data-game_id="${game.id}"><img data-lazy_src="https://img.itch.zone/${game.id}/315x250/a.png"><a class="title" href="${placeOf(game)}">${game.title}</a>
  ${game.itch![0] ? `<div class="price_value">$${game.itch![0]}</div>` : ''}<div class="game_author"><a>${game.maker}</a></div></div>`).join('')

/** The page of a free game at itch.io, whose file for a Mac is kept elsewhere. */
const itchPage = (game: Game) => fixture('itch/page-our-life.html').replaceAll('https://gbpatch.itch.io/our-life', placeOf(game)).replace('games/434554', `games/${game.id}`)
  .replace(/(<h1[^>]*class="game_title"[^>]*>)[^<]*/, `$1${game.title}`)
/** The page of one that asks for support. What names its files to itch.io stands behind the button alone. */
const askingPage = (game: Game) => itchPage(game).replaceAll(/data-upload_id="\d+"/g, '')
  .replace('<div class="uploads">', `<div class="buy_row"><a class="button buy_btn" href="${placeOf(game)}/purchase">Download Now</a> Name your own price</div>$&`)
const itchFile = (game: Game, id: string) => id === '5829966' ? { url: `https://drive.test/${game.id}`, external: true } : { url: `https://files.test/${game.id}.zip`, external: false }

const owned = (ids: readonly number[], games: Game[]) => ({
  totalPages: 1,
  products: games.filter(({ id }) => ids.includes(id)).map(game => ({ id: game.id, slug: slugOf(game), title: game.title, image: '', worksOn: { Windows: true, Mac: false, Linux: true } })),
})

/** `library` is what the person owns at GOG, `steam` at Steam by its own numbers, `more` are games of this test alone, at the end of every list. */
type Stock = { library?: readonly number[] | undefined, steam?: readonly number[], more?: readonly Game[] | undefined }

/** What the stores answer an address, undefined for one they do not know. */
export const answerOf = (address: string, { library = [], steam = [], more = [] }: Stock = {}): object | string | undefined => {
  const games = [...GAMES, ...more]
  const url = new URL(address)
  const { hostname, pathname, searchParams } = url
  const place = hostname + pathname
  if (place === 'catalog.gog.com/v1/catalog') return catalogue(url, games)
  if (hostname === 'api.steampowered.com') return { response: steamAnswer(pathname, JSON.parse(searchParams.get('input_json')!), games) }
  if (place === 'store.steampowered.com/api/appuserdetails/') return { 440: { success: true } }
  if (place === 'store.steampowered.com/dynamicstore/userdata/') return { rgOwnedApps: steam, rgOwnedPackages: [1] }
  if (place === 'gamesdb.gog.com/platforms/steam/external_releases/224060') return saved('gamesdb-deadpool-from-steam')
  if (place === 'www.gog.com/userData.json') return { isLoggedIn: true, username: 'ana' }
  if (place === 'www.gog.com/account/getFilteredProducts') return owned(library, games)
  if (/^itch\.io\/games.*\.xml$/.test(place)) return feed(Number(searchParams.get('page')), /on-sale/.test(place) ? games.filter(({ itch }) => itch?.[1]) : games)
  if (place === 'itch.io/search') return cells(searchParams.get('q')!.toLowerCase(), games)
  if (hostname.endsWith('.itch.io')) {
    const game = games.find(game => game.itch && `https://${place}/`.startsWith(`${placeOf(game)}/`))
    const [, file] = /\/file\/(\d+)$/.exec(pathname) ?? []
    if (game?.isAsking && pathname.endsWith('/download_url')) return { url: `${placeOf(game)}/download/key` }
    if (game?.isAsking && `https://${place}` === placeOf(game)) return askingPage(game)
    if (!game || !pathname.endsWith('/data.json')) return game && !game.itch![0] ? file ? itchFile(game, file) : itchPage(game) : undefined
    return { id: game.id, title: game.title, links: { self: placeOf(game) }, tags: [], authors: [{ name: game.maker, url: new URL(placeOf(game)).origin }], cover_image: `https://img.itch.zone/${game.id}/315x250/a.png`, price: game.itch![0] ? `$${game.itch![0]}` : undefined, ...game.itch![1] && { original_price: `$${game.itch![1]}`, sale: { end_date: '2027-01-05 18:00:00' } } }
  }
  const [, what, id] = /^(api\.gog\.com\/v2\/games|api\.gog\.com\/products|reviews\.gog\.com\/v1\/products)\/(\d+)/.exec(place) ?? []
  // By this one Pipe learns the currency of a country.
  if (place === 'api.gog.com/products/1453375253/prices') return prices({ ...GAMES[1]! })
  const game = games.find(game => game.gog && String(game.id) === id)
  if (!game) return undefined
  if (what!.startsWith('reviews')) return { value: 4.5, count: 1200 }
  if (what!.endsWith('games')) return description(game)
  return pathname.endsWith('/prices') ? prices(game) : { ...saved('v1-stardew-valley'), id: game.id, title: game.title, slug: slugOf(game) }
}

const PICTURE = Buffer.from('R0lGODlhAQABAIAAAHd3dwAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64')

/** By this header Steam says that it answered a question, and did not refuse it. */
export const ANSWERED = { 'x-eresult': '1' }

/** Puts the stores behind every request of the page. `asked` lists them, and those that match `hold` wait for `release`. */
export const openStores = async (page: Page, { hold, ...stock }: Stock & { hold?: RegExp } = {}) => {
  const asked: string[] = []
  const held = Promise.withResolvers<void>()
  await page.route(url => url.hostname !== 'localhost' || /^\/(relay|own|account)$/.test(url.pathname), async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/gif', body: PICTURE })
    const [way, address] = url.hostname === 'localhost' ? [url.pathname.slice(1), decodeURIComponent(url.search.slice(1))] : ['direct', url.href]
    asked.push(`${way} ${address}`)
    if (hold?.test(address)) await held.promise
    if (url.hostname === 'files.test') return route.fulfill({ headers: { 'content-disposition': 'attachment' }, body: 'a game' })
    const answer = answerOf(address, stock)
    if (answer === undefined) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*', ...ANSWERED },
      contentType: typeof answer === 'string' ? 'text/html' : 'application/json',
      body: typeof answer === 'string' ? answer : JSON.stringify(answer),
    })
  })
  return { asked, release: held.resolve }
}
