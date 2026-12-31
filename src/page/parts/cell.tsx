import type { Card } from '../games.ts'

import { Link } from 'wouter-preact'

import { moneyText, SYSTEM_NAMES } from '../formats.ts'
import { factOf, pathOf } from '../games.ts'
import { usePlaces } from '../places.ts'
import { Cover } from './cover.tsx'
import { StoreMark } from './store-mark.tsx'

const MOST_MARKS = 4

/** Where the game is owned, or else every store that has it. */
const Marks = ({ game: { listings, isOwned } }: { game: Card }) => {
  const { nameOf } = usePlaces()
  const shown = isOwned ? listings.filter(listing => listing.isOwned) : listings
  const origins = [...new Set(shown.map(({ origin }) => origin))]
  const names = shown.map(({ origin, isOwned, price }) => price && !isOwned ? `${nameOf(origin)} ${moneyText(price.amount, price.currency)}` : nameOf(origin)).join(', ')
  return (
    <span class="marks" role="img" aria-label={names} title={names}>
      {origins.slice(0, MOST_MARKS).map(origin => <StoreMark key={origin} origin={origin} />)}
      {origins.length > MOST_MARKS && `+${origins.length - MOST_MARKS}`}
    </span>
  )
}

const Fact = ({ game, isLibrary }: { game: Card, isLibrary: boolean }) => {
  const fact = factOf(game)
  if (!fact || (isLibrary && game.isOwned)) return null
  return <span class="fact">{fact.text}{fact.before && <> <s><span class="unseen">was </span>{fact.before}</s></>}</span>
}

/** In the library every game is owned unless it says something else. */
export const GameCell = ({ game, isLibrary = false }: { game: Card, isLibrary?: boolean }) => (
  <Link class="cell" href={pathOf(game.uri)}>
    <Cover game={game} />
    <span class="cell-title">{game.title}</span>
    <span class="cell-facts"><Marks game={game} /><Fact game={game} isLibrary={isLibrary} /></span>
  </Link>
)

/** The place of a game that is still to come. */
export const EmptyCell = () => <span class="cell cell-empty" aria-hidden="true"><span class="cover" /><span class="cell-title" /><span class="cell-facts" /></span>

/** The same game on one line. */
export const GameLine = ({ game }: { game: Card }) => (
  <Link class="line" href={pathOf(game.uri)}>
    <Cover game={game} />
    <span class="cell-title">{game.title}</span>
    <span class="line-more">{game.developers[0]}</span>
    <span class="line-more">{game.systems.map(system => SYSTEM_NAMES[system]).join(', ')}</span>
    <span class="cell-facts"><Marks game={game} /><Fact game={game} isLibrary /></span>
  </Link>
)
