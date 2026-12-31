import type { Document } from 'domhandler'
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

/** The game where it plays in the browser. Its address at itch.zone sends a frame of any other site away, and this one is made for them. */
export const playerOf = (page: Document): WebPlayer | undefined => {
  const [frame, held, box] = [one('#game_drop', page), one('.iframe_placeholder', page), one('.game_frame', page)]
  const id = /\/html\/(\d+)/.exec(attribute(frame, 'src') ?? attribute(held, 'data-iframe') ?? '')?.[1]
  return id ? {
    url: `https://itch.io/embed-upload/${id}`,
    width: Number(attribute(box, 'data-width')),
    height: Number(attribute(box, 'data-height')),
  } : undefined
}

export const download = async (file: string, part: string, { ownFetch }: SourceContext): Promise<Download | null> => {
  const ask = async (path: string) => {
    // FKN's relay gives a request it knows its old answer for an hour, and these addresses live for a minute at most.
    const response = await ownFetch(`${addressOf(file)}/${path}?source=view_game&n=${crypto.randomUUID()}`, { method: 'POST' })
    if (!response.ok) throw Error(`itch.io answered ${response.status}`)
    return await response.json() as { url?: string, external?: boolean }
  }
  let id = file.split('/')[1]
  if (id?.startsWith('n')) {
    // Where the buyer names the price, the ids stand only on a page whose address lives for 10 seconds.
    const { url } = await ask('download_url')
    // There is none for a game that costs something. Whoever bought it finds the files on its page.
    if (!url) return { url: addressOf(file)!, isPage: true }
    const uploads = all('.upload', parseHtml(await textAt(ownFetch, url) ?? ''))
    // Two files can have one name.
    const upload = [uploads[Number(id.slice(1)) - 1], ...uploads].find(upload => upload && nameOf(upload) === part)
    id = upload && idOf(upload)
  }
  const kept = id ? await ask(`file/${id}`) : undefined
  return kept?.url ? { url: kept.url, isPage: kept.external } : null
}
