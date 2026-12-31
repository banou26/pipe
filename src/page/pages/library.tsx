import type { Card, Sort } from '../games.ts'

import { useRef, useState } from 'preact/hooks'
import { useSearchParams } from 'wouter-preact'

import { SORTS } from '../games.ts'
import { keep, recall } from '../kept.ts'
import { useLive } from '../live.ts'
import { ConnectStores, StoreNotes } from '../parts/account.tsx'
import { GameCell, GameLine } from '../parts/cell.tsx'
import { change, Choice, StoreChoice, storesOf } from '../parts/choice.tsx'
import { Icon } from '../parts/icon.tsx'
import { useNear } from '../parts/near.ts'
import { LIBRARY } from '../questions.ts'
import { useTitle } from '../title.ts'

const TABS: { id: string, name: string, has: (game: Card) => boolean }[] = [
  { id: '', name: 'All', has: ({ isHidden }) => !isHidden },
  { id: 'owned', name: 'Owned', has: ({ isOwned, isHidden }) => isOwned && !isHidden },
  { id: 'followed', name: 'Followed', has: ({ isFollowed, isHidden }) => isFollowed && !isHidden },
  { id: 'hidden', name: 'Hidden', has: ({ isHidden }) => isHidden },
]

/** All of a library of thousands drawn at once holds the page for a second or more. */
const PAGE_SIZE = 60

/** Kept on this device: rows in place of the grid. */
const ROWS = 'pipe rows'

export const Library = () => {
  useTitle('Library')
  const { data } = useLive(LIBRARY, {})
  const [params, setParams] = useSearchParams()
  const [isRows, setRows] = useState(() => recall(ROWS) !== null)
  const showRows = (on: boolean) => {
    keep(ROWS, on ? '1' : null)
    setRows(on)
  }
  const { games, sources } = data?.library ?? { games: [], sources: [] }
  const isAsking = sources.some(({ state }) => state === 'PENDING')
  const isDone = data && !isAsking
  const tab = TABS.find(({ id }) => id === params.get('tab')) ?? TABS[0]!
  const stores = storesOf(params)
  const shown = games
    .filter(game => tab.has(game) && (!stores || game.listings.some(({ origin, isOwned }) => stores.includes(origin) && (isOwned || !game.isOwned))))
    .sort(SORTS[params.get('sort') as Sort]?.compare ?? SORTS.title.compare)
  const pages = Number(params.get('pages')) || 1
  const drawn = shown.slice(0, pages * PAGE_SIZE)
  const end = useRef<HTMLDivElement>(null)
  useNear(end, () => {
    if (drawn.length < shown.length) setParams(params => { params.set('pages', String(pages + 1)); return params }, { replace: true })
  }, [drawn.length, shown.length])
  return (
    <main>
      <h1 class="unseen">Library</h1>
      {(games.length > 0 || isAsking) && (
        <>
          <div class="tabs" role="group" aria-label="Show">
            {TABS.map(({ id, name, has }) => (
              <button key={id} aria-pressed={id === tab.id} onClick={() => setParams(params => change(params, 'tab', id), { replace: true })}>
                {name} <span class="dim">{games.filter(has).length}</span>
              </button>
            ))}
          </div>
          <div class="choices">
            <StoreChoice />
            <Choice name="sort" label="Sort" options={[['', SORTS.title.name], ['newest', SORTS.newest.name]]} />
            <span class="views">
              <button class="square" aria-label="Grid" aria-pressed={!isRows} onClick={() => showRows(false)}><Icon name="grid" /></button>
              <button class="square" aria-label="Rows" aria-pressed={isRows} onClick={() => showRows(true)}><Icon name="rows" /></button>
            </span>
          </div>
        </>
      )}
      <StoreNotes sources={sources} />
      {isRows
        ? <div class="lines">{drawn.map(game => <GameLine key={game.uri} game={game} />)}</div>
        : <div class="grid">{drawn.map(game => <GameCell key={game.uri} game={game} isLibrary />)}</div>}
      <div ref={end} />
      {isDone && !shown.length && sources.every(({ state }) => state === 'ANSWERED') && <p class="none">No games</p>}
      {isDone && (!games.length || !sources.length) && <ConnectStores />}
      {!isDone && <div class="busy" />}
    </main>
  )
}
