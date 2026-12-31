import type { Video } from '../generated/schema/types.generated.ts'

/** A YouTube or Vimeo address of any kind as a video for the page, which starts at once there. Undefined for any other. */
export const videoOf = (address: string): Video | undefined => {
  const youtube = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(address)?.[1]
  if (youtube) return { embedUrl: `https://www.youtube-nocookie.com/embed/${youtube}?autoplay=1`, thumbnail: `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg` }
  const vimeo = /vimeo\.com\/(?:video\/)?(\d+)/.exec(address)?.[1]
  return vimeo ? { embedUrl: `https://player.vimeo.com/video/${vimeo}?autoplay=1` } : undefined
}
