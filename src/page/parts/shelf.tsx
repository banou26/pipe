import type { ComponentChildren } from 'preact'
import type { ShelvesSubscription } from '../../generated/graphql.ts'

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { askAgain } from '../live.ts'
import { entry } from '../scroll.ts'
import { EmptyCell, GameCell } from './cell.tsx'
import { Icon } from './icon.tsx'

/** How far each shelf was moved, by the entry of the history it stood in. */
const lefts = new Map<string, number>()

/** A row of cells that moves sideways. */
export const Shelf = ({ title, href, children }: { title: string, href: string, children: ComponentChildren }) => {
  const row = useRef<HTMLDivElement>(null)
  const [place] = useState(() => `${entry()} ${title}`)
  useLayoutEffect(() => { row.current!.scrollLeft = lefts.get(place) ?? 0 }, [])
  const [isLong, setLong] = useState(false)
  const measure = () => setLong(row.current!.scrollWidth > row.current!.clientWidth)
  useLayoutEffect(measure)
  useEffect(() => {
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [])
  const move = (screens: number) => row.current!.scrollBy({ left: screens * row.current!.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return (
    <section class="shelf" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Link class="quiet" href={href} aria-label={`See all of ${title}`}>See all</Link>
        {isLong && (
          <>
            <button class="square shelf-move" aria-label="Previous" onClick={() => move(-1)}><Icon name="left" /></button>
            <button class="square shelf-move" aria-label="Next" onClick={() => move(1)}><Icon name="right" /></button>
          </>
        )}
      </header>
      <div class="shelf-row" ref={row} onScroll={() => lefts.set(place, row.current!.scrollLeft)}>{children}</div>
    </section>
  )
}

/** The places of a shelf whose games are still to come. */
export const PLACES = Array<null>(8).fill(null)

/** A shelf the stores fill, not there at all without games. */
export const StoreShelf = ({ title, href, shelf }: { title: string, href: string, shelf: ShelvesSubscription['shelves'][number] | undefined }) => {
  const { games, sources } = shelf ?? { games: PLACES, sources: [] }
  const isOut = sources.length > 0 && sources.every(({ state }) => state === 'FAILED')
  if (!games.length && !isOut) return null
  return (
    // A new row with the first answer, since only one with games in it goes back to where it stood.
    <Shelf key={String(!shelf)} title={title} href={href}>
      {isOut ? <p class="note">No answer <button onClick={askAgain}>Retry</button></p>
        : games.map((game, index) => game ? <GameCell key={game.uri} game={game} /> : <EmptyCell key={index} />)}
    </Shelf>
  )
}
