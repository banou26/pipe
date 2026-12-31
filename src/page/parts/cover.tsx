import type { Card } from '../games.ts'

import { wideCover } from '../games.ts'

/** A game's picture, cut to the shape of a cell. Without one its title stands in the picture's place. */
export const Cover = ({ game: { covers, title }, width }: { game: Pick<Card, 'covers' | 'title'>, width?: number }) => {
  const cover = wideCover(covers, width)
  if (!cover) return <span class="cover cover-none">{title}</span>
  const small = width ? cover.url : cover.preview ?? cover.url
  return <img class="cover" src={small} srcset={small === cover.url ? undefined : `${small} 1x, ${cover.url} 2x`} alt="" loading={width ? 'eager' : 'lazy'} decoding="async" />
}
