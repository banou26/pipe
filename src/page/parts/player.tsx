import type { FullGame } from '../games.ts'

import { useRef } from 'preact/hooks'

import { Dialog } from './dialog.tsx'

type WebPlayer = NonNullable<FullGame['listings'][number]['webPlayer']>

/** A game that plays in the page, at the size it was made for where the window has room. */
export const Player = ({ title, player: { url, width, height }, onClose }: { title: string, player: WebPlayer, onClose: () => void }) => {
  const frame = useRef<HTMLIFrameElement>(null)
  return (
    <Dialog title={title} look="dialog-play" onClose={onClose} extra={<button onClick={() => void frame.current!.requestFullscreen()}>Full screen</button>}>
      <iframe ref={frame} title={title} src={url} allow="autoplay; fullscreen; gamepad; clipboard-write; cross-origin-isolated" style={{ '--width': width ?? 1280, '--height': height ?? 720 }} />
    </Dialog>
  )
}
