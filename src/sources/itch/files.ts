import type { Document } from 'domhandler'
import type { Fetch } from '../../../fanout/index.ts'
import type { Download, GameFile, WebPlayer } from '../../generated/schema/types.generated.ts'
import type { Element } from '../html.ts'
import type { SourceContext } from '../types.ts'

import { all, attribute, one, parseHtml, textOf } from '../html.ts'
import { addressOf, amountOf, dayOf, isDemo, systemsOf, textAt } from './read.ts'

const UNITS: Record<string, number> = { bytes: 1, kB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }
/** `1,010 MB`, rounded down by itch.io. */
const bytesOf = (size = '') => {
  const [number = '', unit = ''] = size.split(' ')
  return Math.round(amountOf(number) * (UNITS[unit] ?? NaN)) || undefined
}

const EXTRA = /soundtrack|art ?book|manual|wallpaper|(?<![a-z])ost(?![a-z])/i

const nameOf = (upload: Element) => textOf(one('.name', upload)) ?? ''
const idOf = (upload: Element) => attribute(one('.download_btn', upload), 'data-upload_id')

/** The files of a game's page, in its order. `isFree`: the game costs nothing, and of its files only those with a price of their own do. */
export const filesOf = (page: Document, uri: string, isFree: boolean) => {
  const demos = all('.for_demo .upload', page)
  return all('.upload', page).map((upload, index): GameFile => {
    const [own, id, systems, size] = [nameOf(upload), idOf(upload), systemsOf(upload), bytesOf(textOf(one('.file_size', upload)))]
    const name = demos.includes(upload) && !isDemo(own) ? `${own} (Demo)` : own
    return {
      // Only what anybody may download shows its id.
      uri: `${uri}/${id ?? `n${index + 1}`}`,
      name,
      // The demo of a game that costs something is not that game.
      kind: !isFree && isDemo(name) || !systems.length && EXTRA.test(name) ? 'EXTRA' : 'GAME',
      systems,
      version: textOf(one('.version_name', upload))?.replace('Version ', ''),
      size,
      updatedAt: dayOf(attribute(one('.version_date abbr', upload), 'title')),
      parts: [{ id: id ?? own, size }],
      isFree: Boolean(id) || isFree && !one('.file_price', upload),
    }
  })
}

/** The game where it plays in the browser, at the address that itch.io gives for showing it on another site. */
export const playerOf = (page: Document): WebPlayer | undefined => {
  const [frame, held, box] = [one('#game_drop', page), one('.iframe_placeholder', page), one('.game_frame', page)]
  const id = /\/html\/(\d+)/.exec(attribute(frame, 'src') ?? attribute(held, 'data-iframe') ?? '')?.[1]
  return id ? {
    url: `https://itch.io/embed-upload/${id}`,
    width: Number(attribute(box, 'data-width')),
    height: Number(attribute(box, 'data-height')),
  } : undefined
}

/** Where the files of a game stand for who bought it, as the game's own page tells them. The key at its end works for their account alone. */
const purchaseOf = async (game: string, { accountFetch }: SourceContext) =>
  attribute(one('.purchase_banner [href*="/download/"]', parseHtml(await textAt(accountFetch, game) ?? '')), 'href')

export const download = async (file: string, part: string, context: SourceContext): Promise<Download | null> => {
  const [game, place = ''] = [addressOf(file)!, file.split('/')[1]]
  const ask = async (fetch: Fetch, path: string, from = 'source=view_game') => {
    const response = await fetch(`${game}/${path}?${from}`, { method: 'POST' })
    if (!response.ok) throw Error(`itch.io answered ${response.status}`)
    const { url, external } = await response.json() as { url?: string, external?: boolean }
    return url ? { url, isPage: external } : null
  }
  if (!place.startsWith('n')) return ask(context.ownFetch, `file/${place}`)

  /** The file as the page at `address` lists it. */
  const listed = async (fetch: Fetch, address?: string, from?: string) => {
    if (!address) return null
    const uploads = all('.upload', parseHtml(await textAt(fetch, address) ?? ''))
    // Two files can have one name.
    const upload = [uploads[Number(place.slice(1)) - 1], ...uploads].find(upload => upload && nameOf(upload) === part)
    const id = upload && idOf(upload)
    return id ? ask(fetch, `file/${id}`, from) : null
  }
  const bought = async () => {
    const address = await purchaseOf(game, context)
    return listed(context.accountFetch, address, `source=game_download&key=${address?.split('/').at(-1)}`)
  }
  // itch.io first asks a buyer who names the price. This is its way on for somebody who pays nothing, to a page whose address lives for 10 seconds.
  return await listed(context.ownFetch, (await ask(context.ownFetch, 'download_url'))?.url)
    // That page leaves out what costs something, also while it is given away to whoever claims it.
    ?? await bought().catch(() => null)
    // Whoever says no to FKN's question for it, or paid less than the file costs, goes on at the game's page.
    ?? { url: game, isPage: true }
}
