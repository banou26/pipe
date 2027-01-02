import type { GameRow, Source, SourceContext } from '../types.ts'
import type { Tables } from './ask.ts'
import type { Item } from './entry.ts'

import { renewing } from '../../locks.ts'
import { askSteamGame } from '../gamesdb.ts'
import { refusal } from '../types.ts'
import { askItems, askTables, CARD, MOST_ITEMS } from './ask.ts'
import { entryOf, launcherOf, rowOf, shown } from './entry.ts'

const STORE = 'https://store.steampowered.com'

const askStore = async <Answer>(path: string, { accountFetch }: SourceContext) => {
  const response = await accountFetch(`${STORE}/${path}`)
  if (!response.ok) throw Error(`store.steampowered.com answered ${response.status}`)
  return await response.json() as Answer
}

const isSignedIn = async (context: SourceContext) =>
  (await askStore<{ 440: { success: boolean } }>('api/appuserdetails/?appids=440', context))[440].success

/** Every product of the person by its number, undefined for nobody and for whoever owns nothing. */
const askOwned = async (context: SourceContext) => {
  const { rgOwnedApps, rgOwnedPackages } = await askStore<Record<'rgOwnedApps' | 'rgOwnedPackages', number[]>>('dynamicstore/userdata/', context)
  return rgOwnedApps.length || rgOwnedPackages.length ? rgOwnedApps : undefined
}

/**
 * What tells Steam's store who somebody is ends after a day, and their sign-in after seven months. A script on the store's pages
 * gets the next one in time. Pipe's own page there has no script, so this does the same.
 */
const renew = ({ accountFetch }: SourceContext) => renewing('steam', async lock => {
  // No sign-out would wait for it.
  if (!lock) return false
  const send = async <Answer>(url: string, form: object) => {
    const headers = { 'content-type': 'application/x-www-form-urlencoded', origin: STORE, referer: `${STORE}/` }
    return await (await accountFetch(url, { method: 'POST', headers, body: String(new URLSearchParams(Object.entries(form))) })).json() as Answer
  }
  const next = await send<{ success: boolean, login_url: string }>('https://login.steampowered.com/jwt/ajaxrefresh', { redir: `${STORE}/` })
  return next.success && (await send<{ result: number }>(next.login_url, next)).result === 1
}).catch(() => false)

export const account: Source['account'] = {
  signInUrl: 'https://store.steampowered.com/login/?redir=subscriber_agreement%2Fenglish%2F',
  domains: [
    'store.steampowered.com', 'login.steampowered.com', 'api.steampowered.com', 'steamcommunity.com',
    'help.steampowered.com', 'checkout.steampowered.com', 'steam.tv',
  ],
  // The person's name and picture in the head of a page. That the link to sign in is missing would also be true of half a page.
  marker: '#account_pulldown, #account_dropdown, #global_actions .user_avatar',
  // Where the renewal fails they sign in again, and a window of Steam's does it then.
  check: async context => await isSignedIn(context) || await askOwned(context) || await renew(context) ? {} : null,
}

const nameRow = (item: Pick<Item, 'appid' | 'name'>): GameRow => {
  const { listing, ...entry } = entryOf(item)
  return { ...entry, listing: { ...listing, launcher: launcherOf(item) } }
}

const asOwned = (row: GameRow): GameRow => ({ ...row, listing: { ...row.listing!, isOwned: true } })

/** The games among some products of a person, which are add-ons, tools and soundtracks too, and whatever has no name. */
const askGames = async (numbers: readonly number[], { country, ...tables }: Tables & { country: string }, context: SourceContext) => {
  const items = await askItems(numbers, CARD, country, context)
  // Steam tells only the name of a game that it does not sell in this country. Its entry for another one most often has the rest.
  const hidden = items.filter(item => item?.name && item.success !== 1)
  const elsewhere = hidden.length
    ? shown(await askItems(hidden.map(({ appid }) => appid), CARD, country === 'US' ? 'JP' : 'US', context).catch(() => []))
    : []
  const rows = [
    ...shown(items).map(item => rowOf(item, tables)),
    // Without a currency, since their prices are not those of this country.
    ...elsewhere.map(item => rowOf(item, { tagNames: tables.tagNames })),
    ...hidden.filter(({ appid }) => !elsewhere.some(item => item.appid === appid)).map(nameRow),
  ]
  return [
    ...rows.filter(({ kind }) => !kind || kind === 'GAME').map(asOwned),
    ...items.filter(item => item?.name === '').map(({ id }) => ({ uri: `steam:${id}`, title: '' })),
  ]
}

/** By GOG's games database. Most of what Steam does not name is a server or a tool, and some of it a game that left the store. */
export const unnamed = async (uri: string, owned: ReadonlySet<string>, context: SourceContext): Promise<GameRow> => {
  const appid = Number(uri.slice('steam:'.length))
  const game = await askSteamGame(String(appid), number => owned.has(`steam:${number}`), context)
  if (!game?.title) return { uri, title: '' }
  const { listing, ...entry } = nameRow({ appid, name: game.title })
  // The store sends whoever opens its own page for the game to the front page.
  return asOwned({ ...entry, ...game, listing: { ...listing, url: `https://steamcommunity.com/app/${appid}` } })
}

const AT_ONCE = 3

export async function* library(context: SourceContext): AsyncGenerator<GameRow[]> {
  const [owned, tables] = await Promise.all([askOwned(context), askTables(context)])
  if (!owned) {
    if (await isSignedIn(context)) return
    throw refusal('SignedOut')
  }

  const asks = new Map<number, Promise<{ start: number, rows: GameRow[] }>>()
  let failure: unknown
  let next = 0
  while (next < owned.length || asks.size) {
    for (; asks.size < AT_ONCE && next < owned.length; next += MOST_ITEMS) {
      const start = next
      asks.set(start, askGames(owned.slice(start, start + MOST_ITEMS), tables, context)
        .catch(error => { failure = error; return [] })
        .then(rows => ({ start, rows })))
    }
    const { start, rows } = await Promise.race(asks.values())
    asks.delete(start)
    yield rows
  }
  // Only now, so that the other pages are there. A library that ends without an error takes away what it did not name.
  if (failure) throw failure
}
