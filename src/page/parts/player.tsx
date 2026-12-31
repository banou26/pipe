import type { FullGame } from '../games.ts'

import { fullscreenEnabled, requestFullscreen } from '@banou/ponyfill/fullscreen'
import { useRef } from 'preact/hooks'

import { Dialog } from './dialog.tsx'

type WebPlayer = NonNullable<FullGame['listings'][number]['webPlayer']>

/** All that games use of a page of their own, which leaves out going somewhere else in Pipe's place. */
const MAY = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads allow-orientation-lock allow-presentation'

/** A game that plays in the page, at the size it was made for where the window has room. */
export const Player = ({ title, player: { url, width, height }, onClose }: { title: string, player: WebPlayer, onClose: () => void }) => {
  const frame = useRef<HTMLIFrameElement>(null)
  return (
    <Dialog title={title} look="dialog-play" onClose={onClose} extra={fullscreenEnabled(document) && <button onClick={() => void requestFullscreen(frame.current!)}>Full screen</button>}>
      <iframe ref={frame} title={title} src={url} sandbox={MAY} allow="autoplay; fullscreen; gamepad; clipboard-write; cross-origin-isolated" style={{ '--width': width ?? 1280, '--height': height ?? 720 }}
        // A key is for the game from the start.
        onLoad={({ currentTarget }) => currentTarget.focus()} />
    </Dialog>
  )
}
