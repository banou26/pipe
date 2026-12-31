import type { ComponentChildren } from 'preact'
import type { GamePageInput } from '../../generated/graphql.ts'

import { useRef, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { askAgain, useLive } from '../live.ts'
import { GAME_PAGE } from '../questions.ts'
import { EmptyCell, GameCell } from './cell.tsx'
import { Icon } from './icon.tsx'
import { useNear } from './near.ts'

/** A row of cells that moves sideways. */
export const Shelf = ({ title, href, children }: { title: string, href: string, children: ComponentChildren }) => {
  const row = useRef<HTMLDivElement>(null)
  const move = (screens: number) => row.current!.scrollBy({ left: screens * row.current!.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return (
    <section class="shelf" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Link class="quiet" href={href} aria-label={`See all of ${title}`}>See all</Link>
        <button class="square shelf-move" aria-label="Back" onClick={() => move(-1)}><Icon name="left" /></button>
        <button class="square shelf-move" aria-label="Further" onClick={() => move(1)}><Icon name="right" /></button>
      </header>
      <div class="shelf-row" ref={row}>{children}</div>
    </section>
  )
}

const SHOWN = 36

/** A shelf the stores fill. They are asked once it comes near, and one without games is not there. */
export const StoreShelf = ({ title, href, input }: { title: string, href: string, input: GamePageInput }) => {
  const place = useRef<HTMLDivElement>(null)
  const [isNear, setNear] = useState(false)
  useNear(place, () => setNear(true))
  const { data } = useLive(GAME_PAGE, { input }, isNear)
  const { games, sources } = data?.gamePage ?? { games: Array<null>(8).fill(null), sources: [] }
  const isOut = sources.length > 0 && sources.every(({ state }) => state === 'FAILED')
  return (
    <div ref={place}>
      {(games.length > 0 || isOut) && (
        <Shelf title={title} href={href}>
          {isOut ? <p class="note">No answer <button onClick={askAgain}>Retry</button></p>
            : games.slice(0, SHOWN).map((game, index) => game ? <GameCell key={game.uri} game={game} /> : <EmptyCell key={index} />)}
        </Shelf>
      )}
    </div>
  )
}
