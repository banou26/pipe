import type { FullGame } from '../games.ts'

import { useState } from 'preact/hooks'

import { sayWhy } from '../errors.ts'
import { actionOf, ownSystem } from '../games.ts'
import { ask } from '../live.ts'
import { usePlaces } from '../places.ts'
import { DOWNLOAD } from '../questions.ts'
import { Player } from './player.tsx'
import { say } from './toast.tsx'

type File = FullGame['listings'][number]['files'][number]

export const Outward = ({ href, class: name, children }: { href: string, class?: string, children: preact.ComponentChildren }) => (
  // A program's own address opens no page, so it needs no tab.
  <a class={name} href={href} {...href.startsWith('http') && { target: '_blank', rel: 'noopener' }}>{children}</a>
)

/** Has the browser fetch every part of a file, one after another. */
export const DownloadButton = ({ origin, file, class: look }: { origin: string, file: File, class?: string | undefined }) => {
  const { nameOf } = usePlaces()
  const [isBusy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      for (const { id } of file.parts) {
        const { download } = await ask(DOWNLOAD, { file: file.uri, part: id })
        if (!download) return say(`${nameOf(origin)} gives no file`)
        const link = document.createElement('a')
        link.href = download.url
        if (download.isPage) Object.assign(link, { target: '_blank', rel: 'noopener' }) // It would take the place of Pipe.
        link.click()
      }
    } catch (error) {
      sayWhy(origin, nameOf(origin))(error as Error)
    } finally { setBusy(false) }
  }
  return <button class={look} disabled={isBusy} onClick={() => void download()}>Download</button>
}

/** The one button that gets a game going, whatever its stores let this person do. */
export const Act = ({ game, listings = game.listings, class: look }: { game: FullGame, listings?: FullGame['listings'], class?: string }) => {
  const [isPlaying, setPlaying] = useState(false)
  const action = actionOf({ listings, stage: game.stage }, ownSystem())
  if (!action) return null
  if (action.does === 'open') return <Outward class={look ? `button ${look}` : 'button'} href={action.href}>{action.label}</Outward>
  if (action.does === 'download') return <DownloadButton class={look} origin={action.listing.origin} file={action.file} />
  return (
    <>
      <button class={look} onClick={() => setPlaying(true)}>{action.label}</button>
      {isPlaying && <Player title={game.title} player={action.player} onClose={() => setPlaying(false)} />}
    </>
  )
}
