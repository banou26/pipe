import type { GamePageInput } from '../../generated/graphql.ts'

import { choices } from '../choices.ts'
import { SORTS } from '../games.ts'
import { useLive } from '../live.ts'
import { ConnectStores, StoreNotes, useAccounts } from '../parts/account.tsx'
import { EmptyCell, GameCell } from '../parts/cell.tsx'
import { PLACES, Shelf, StoreShelf } from '../parts/shelf.tsx'
import { LIBRARY, SHELVES } from '../questions.ts'
import { useTitle } from '../title.ts'

const LISTS: { title: string, href: string, input: GamePageInput }[] = [
  { title: 'Popular', href: '/browse', input: { sort: 'POPULAR' } },
  { title: 'On sale', href: '/browse?price=on_sale', input: { sort: 'POPULAR', price: 'ON_SALE' } },
  { title: 'New', href: '/browse?sort=new', input: { sort: 'NEW' } },
  { title: 'Free', href: '/browse?price=free', input: { sort: 'POPULAR', price: 'FREE' } },
  { title: 'Top rated', href: '/browse?sort=top_rated', input: { sort: 'TOP_RATED' } },
]

const YourGames = () => {
  const { data } = useLive(LIBRARY, {})
  const isLinked = useAccounts().some(({ isLinked }) => isLinked)
  const games = data?.library.games.filter(({ isHidden }) => !isHidden) ?? []
  // Whoever has chosen nothing yet has no games to wait for. A store that was just linked is not among the library's yet.
  const isAsking = data?.library.sources.length ? data.library.sources.some(({ state }) => state === 'PENDING') : isLinked || (!data && choices.read() !== '')
  const silent = data?.library.sources.filter(({ state }) => state !== 'ANSWERED') ?? []
  const connect = !isAsking && (!isLinked ? <ConnectStores /> : !games.length && silent.length > 0 && <StoreNotes sources={silent} />)
  if (games.length || isAsking) {
    return (
      <>
        <Shelf title="Your games" href="/library">
          {!games.length && PLACES.map((_, index) => <EmptyCell key={index} />)}
          {games.sort((one, other) => Number(other.isOwned) - Number(one.isOwned) || SORTS.title.compare(one, other)).slice(0, 36).map(game => <GameCell key={game.uri} game={game} />)}
        </Shelf>
        {connect}
      </>
    )
  }
  return connect && <section class="shelf"><header><h2>Your games</h2></header>{connect}</section>
}

export const Home = () => {
  useTitle()
  const { data } = useLive(SHELVES, { inputs: LISTS.map(({ input }) => input) })
  return (
    <main>
      <h1 class="unseen">Home</h1>
      <YourGames />
      {LISTS.map(({ title, href }, index) => <StoreShelf key={title} title={title} href={href} shelf={data?.shelves[index]} />)}
    </main>
  )
}
