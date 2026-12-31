import type { ComponentChildren } from 'preact'
import type { GamePageInput } from '../../generated/graphql.ts'

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { askAgain, useLive } from '../live.ts'
import { GAME_PAGE } from '../questions.ts'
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

const SHOWN = 36
/** The places of a shelf whose games are still to come. */
export const PLACES = Array<null>(8).fill(null)

/**
 * A shelf the stores fill, not there at all without games. It leaves out those that stand `above` it, which are undefined
 * until the shelves there have told theirs by `onSet`. That is settled once: what a slow store brings later stands where the
 * shelf kept a place for it, so that no other game gives way.
 */
export const StoreShelf = ({ title, href, input, above, onSet }: {
  title: string, href: string, input: GamePageInput, above: readonly string[] | undefined, onSet: (uris: string[]) => void
}) => {
  const { data } = useLive(GAME_PAGE, { input })
  const { games, sources, isReady } = data?.gamePage ?? { games: PLACES, sources: [], isReady: false }
  // The first shelf has nothing to leave out, so it fills as its stores answer.
  const [without, setWithout] = useState(above)
  useLayoutEffect(() => {
    if (!above || !isReady) return
    const uris = games.flatMap(game => game?.uri ?? [])
    setWithout(without => without ?? above.filter(uri => uris.includes(uri)))
    onSet(uris.filter(uri => !above.includes(uri)).slice(0, SHOWN))
  }, [Boolean(above), isReady])
  const shown = without ? games.filter(game => !game || !without.includes(game.uri)).slice(0, SHOWN) : PLACES
  const isOut = sources.length > 0 && sources.every(({ state }) => state === 'FAILED')
  if (!shown.length && !isOut) return null
  return (
    // A new row when the games come, since only one with games in it goes back to where it stood.
    <Shelf key={String(!without)} title={title} href={href}>
      {isOut ? <p class="note">No answer <button onClick={askAgain}>Retry</button></p>
        : shown.map((game, index) => game ? <GameCell key={game.uri} game={game} /> : <EmptyCell key={index} />)}
    </Shelf>
  )
}
