import type { GamePageInput } from '../../generated/graphql.ts'

import { useState } from 'preact/hooks'

import { SORTS } from '../games.ts'
import { useLive } from '../live.ts'
import { ConnectStores, useAccounts } from '../parts/account.tsx'
import { EmptyCell, GameCell } from '../parts/cell.tsx'
import { Shelf, StoreShelf } from '../parts/shelf.tsx'
import { LIBRARY } from '../questions.ts'
import { useTitle } from '../title.ts'

const SHELVES: { title: string, href: string, input: GamePageInput }[] = [
  { title: 'Popular', href: '/browse', input: { sort: 'POPULAR' } },
  { title: 'On sale', href: '/browse?price=on_sale', input: { sort: 'POPULAR', price: 'ON_SALE' } },
  { title: 'New', href: '/browse?sort=new', input: { sort: 'NEW' } },
  { title: 'Free', href: '/browse?price=free', input: { sort: 'POPULAR', price: 'FREE' } },
  { title: 'Top rated', href: '/browse?sort=top_rated', input: { sort: 'TOP_RATED' } },
]

const YourGames = () => {
  const { data } = useLive(LIBRARY, {})
  const accounts = useAccounts()
  const games = data?.library.games.filter(({ isHidden }) => !isHidden) ?? []
  const isAsking = !data || data.library.sources.some(({ state }) => state === 'PENDING')
  if (games.length || isAsking) {
    return (
      <Shelf title="Your games" href="/library">
        {!games.length && Array.from({ length: 8 }, (_, index) => <EmptyCell key={index} />)}
        {games.sort((one, other) => Number(other.isOwned) - Number(one.isOwned) || SORTS.title.compare(one, other)).slice(0, 36).map(game => <GameCell key={game.uri} game={game} />)}
      </Shelf>
    )
  }
  if (!accounts.length || accounts.some(({ isLinked }) => isLinked)) return null
  return (
    <section class="shelf">
      <header><h2>Your games</h2></header>
      <ConnectStores />
    </section>
  )
}

export const Home = () => {
  useTitle()
  const [shown, setShown] = useState<Record<string, string[]>>({})
  return (
    <main>
      <h1 class="unseen">Home</h1>
      <YourGames />
      {SHELVES.map((shelf, index) => (
        <StoreShelf key={shelf.title} {...shelf} above={SHELVES.slice(0, index).flatMap(({ title }) => shown[title] ?? [])} onShow={uris => setShown(shown => ({ ...shown, [shelf.title]: uris }))} />
      ))}
    </main>
  )
}
