import type { FullGame } from '../games.ts'

import { useState } from 'preact/hooks'

import { sayWhy } from '../errors.ts'
import { languageText, SYSTEM_NAMES } from '../formats.ts'
import { actionOf, ownSystem } from '../games.ts'
import { ask } from '../live.ts'
import { usePlaces } from '../places.ts'
import { DOWNLOAD } from '../questions.ts'
import { Player } from './player.tsx'
import { say } from './toast.tsx'

type Listing = FullGame['listings'][number]
type File = Listing['files'][number]

/** fkn.app shows Pipe in a frame, and that one may neither go to another site nor start a program. */
const isFramed = () => parent !== window

export const Outward = ({ href, class: name, children }: { href: string, class?: string, children: preact.ComponentChildren }) => (
  // A program's own address opens no page, so it needs no tab.
  <a class={name} href={href} {...href.startsWith('http') && { target: '_blank', rel: 'noopener' }}>{children}</a>
)

/** Presses a link. It stands in the document for that moment, since fkn.app opens a tab for no other. */
const follow = (url: string, isTab: boolean) => {
  const link = document.createElement('a')
  link.href = url
  if (isTab) Object.assign(link, { target: '_blank', rel: 'noopener' })
  document.body.append(link)
  link.click()
  link.remove()
}

const DownloadButton = ({ origin, file, part, label, name, class: look }: { origin: string, file: File, part: string, label: string, name?: string, class?: string | undefined }) => {
  const { nameOf } = usePlaces()
  const [isBusy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const { download } = await ask(DOWNLOAD, { file: file.uri, part })
      if (!download) return say(`${nameOf(origin)} gives no file`)
      const isTab = download.isPage || isFramed()
      // A browser opens a tab only for some seconds after a press.
      if (isTab && !navigator.userActivation.isActive) return say(file.name, { label: 'Open', run: () => follow(download.url, true) })
      follow(download.url, isTab)
    } catch (error) {
      sayWhy(origin, nameOf(origin))(error as Error)
    } finally { setBusy(false) }
  }
  return <button class={look} aria-label={name} disabled={isBusy} onClick={() => void download()}>{label}</button>
}

/** What there is to press for a file in a list: a browser takes one part for each press. */
export const Downloads = ({ origin, file }: { origin: string, file: File }) => {
  const name = [file.name, ...file.systems.map(system => SYSTEM_NAMES[system]), file.language && languageText(file.language)].filter(Boolean).join(', ')
  if (file.parts.length === 1) return <DownloadButton origin={origin} file={file} part={file.parts[0]!.id} label="Download" name={`Download ${name}`} />
  return (
    <p class="buttons">
      {file.parts.map(({ id }, index) => <DownloadButton key={id} origin={origin} file={file} part={id} label={`Part ${index + 1}`} name={`Part ${index + 1} of ${name}`} />)}
    </p>
  )
}

/** What the button of a game does on this computer and in this window. */
export const actionHere = (game: Pick<FullGame, 'listings' | 'stage'>) => actionOf(game, ownSystem(), isFramed())

/** The one button that gets a game going, whatever its stores let this person do. `showFile` opens the store's list at a file in several parts. */
export const Act = ({ game, listings = game.listings, class: look, showFile }: {
  game: FullGame, listings?: FullGame['listings'], class?: string, showFile: (listing: Listing, file: File) => void
}) => {
  const [isPlaying, setPlaying] = useState(false)
  const action = actionHere({ listings, stage: game.stage })
  if (!action) return null
  if (action.does === 'open') return <Outward class={look ? `button ${look}` : 'button'} href={action.href}>{action.label}</Outward>
  if (action.does === 'download') {
    const { listing, file, label } = action
    if (file.parts.length > 1) return <button class={look} onClick={() => showFile(listing, file)}>{label}</button>
    return <DownloadButton class={look} origin={listing.origin} file={file} part={file.parts[0]!.id} label={label} />
  }
  return (
    <>
      <button class={look} onClick={() => setPlaying(true)}>{action.label}</button>
      {isPlaying && <Player title={game.title} player={action.player} onClose={() => setPlaying(false)} />}
    </>
  )
}
