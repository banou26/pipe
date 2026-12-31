import type { FullGame } from '../games.ts'

import { useEffect, useState } from 'preact/hooks'

import { Dialog } from './dialog.tsx'
import { Icon } from './icon.tsx'

/** A game's films and screenshots in one row, each opening large. */
export const Pictures = ({ title, screenshots, videos }: Pick<FullGame, 'title' | 'screenshots' | 'videos'>) => {
  const [open, setOpen] = useState<number>()
  const count = videos.length + screenshots.length
  if (!count) return null
  return (
    <section aria-label="Pictures">
      <div class="pictures">
        {videos.map(({ thumbnail }, index) => (
          <button key={index} aria-label={`Video ${index + 1}`} onClick={() => setOpen(index)}>{thumbnail && <img src={thumbnail} alt="" loading="lazy" />}<Icon name="play" size={40} /></button>
        ))}
        {screenshots.map(({ url, preview }, index) => (
          <button key={url} aria-label={`Screenshot ${index + 1}`} onClick={() => setOpen(videos.length + index)}><img src={preview ?? url} alt="" loading="lazy" /></button>
        ))}
      </div>
      {open !== undefined && <Large title={title} videos={videos} screenshots={screenshots} open={open} setOpen={setOpen} />}
    </section>
  )
}

const Large = ({ title, open, setOpen, ...given }: Pick<FullGame, 'title' | 'screenshots' | 'videos'> & { open: number, setOpen: (open?: number) => void }) => {
  // Another store can bring other pictures while somebody looks at these.
  const [{ videos, screenshots }] = useState(given)
  const count = videos.length + screenshots.length
  const turn = (by: number) => setOpen((open + by + count) % count)
  useEffect(() => {
    const onKey = ({ key, target }: KeyboardEvent) => {
      if (target instanceof HTMLVideoElement) return // It winds itself with these keys.
      if (key === 'ArrowLeft') turn(-1)
      if (key === 'ArrowRight') turn(1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, count])
  const video = videos[open]
  return (
    <Dialog title={title} look="dialog-picture" onClose={() => setOpen(undefined)} extra={count > 1 && (
      <>
        <span class="dim">{open + 1} / {count}</span>
        <button class="square" aria-label="Previous" onClick={() => turn(-1)}><Icon name="left" /></button>
        <button class="square" aria-label="Next" onClick={() => turn(1)}><Icon name="right" /></button>
      </>
    )}>
      {!video ? <img key={open} src={screenshots[open - videos.length]?.url} alt={`Screenshot ${open - videos.length + 1}`} />
        : video.embedUrl ? <iframe key={open} title={title} src={video.embedUrl} allow="autoplay; fullscreen; encrypted-media; picture-in-picture" />
          : <video key={open} controls autoplay poster={video.thumbnail ?? undefined}>{video.files?.map(({ url, type }) => <source key={url} src={url} type={type} />)}</video>}
    </Dialog>
  )
}
