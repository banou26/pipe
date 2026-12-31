import type { GamePageInput, GameSort, PriceFilter, System } from '../../generated/graphql.ts'

import { useRef } from 'preact/hooks'
import { useSearchParams } from 'wouter-preact'

import { SYSTEM_NAMES } from '../formats.ts'
import { matching } from '../games.ts'
import { useLive } from '../live.ts'
import { StoreNotes } from '../parts/account.tsx'
import { EmptyCell, GameCell } from '../parts/cell.tsx'
import { Choice, StoreChoice, storesOf } from '../parts/choice.tsx'
import { useNear } from '../parts/near.ts'
import { SearchField } from '../parts/search-field.tsx'
import { Shelf } from '../parts/shelf.tsx'
import { usePlaces } from '../places.ts'
import { GAME_PAGE, LIBRARY } from '../questions.ts'
import { useTitle } from '../title.ts'

const SORTS = [['', 'Popular'], ['top_sellers', 'Top sellers'], ['new', 'New'], ['top_rated', 'Top rated']] as const
const PRICES = [['', 'Any price'], ['free', 'Free'], ['on_sale', 'On sale']] as const
const SYSTEMS = [['', 'All systems'], ...Object.entries(SYSTEM_NAMES).map(([id, name]) => [id.toLowerCase(), name] as const)] as const

/** The person's own games with these words, before what the stores have. */
const Mine = ({ search }: { search: string }) => {
  const games = matching(useLive(LIBRARY, {}).data?.library.games.filter(({ isHidden }) => !isHidden) ?? [], search)
  return games.length > 0 && <Shelf title="Your games" href="/library">{games.slice(0, 36).map(game => <GameCell key={game.uri} game={game} />)}</Shelf>
}

/** The games of all stores, or those a search finds. The address says which. */
const Games = ({ input }: { input: GamePageInput }) => {
  const [params, setParams] = useSearchParams()
  const pages = Number(params.get('pages')) || 1
  const { data, isOld } = useLive(GAME_PAGE, { input: { ...input, pages } })
  const end = useRef<HTMLDivElement>(null)
  const { games, sources, hasMore } = data?.gamePage ?? { games: Array<null>(24).fill(null), sources: [], hasMore: false }
  const isBusy = isOld || sources.some(({ state }) => state === 'PENDING')
  useNear(end, () => {
    if (hasMore && !isOld) setParams(params => { params.set('pages', String(pages + 1)); return params }, { replace: true })
  }, [pages, hasMore, isOld])
  return (
    <>
      <StoreNotes sources={sources} />
      <div class="grid" aria-busy={isBusy}>{games.map((game, index) => game ? <GameCell key={game.uri} game={game} /> : <EmptyCell key={index} />)}</div>
      <div role="status">{!isBusy && !games.length && sources.some(({ state }) => state === 'ANSWERED') && <p class="none">No games</p>}</div>
      <div ref={end} />
      {pages > 1 && <StoreNotes sources={sources.filter(({ state }) => state === 'FAILED')} />}
      {isBusy && <div class="busy" />}
    </>
  )
}

export const Browse = () => {
  useTitle('Browse')
  const { genres } = usePlaces()
  const [params] = useSearchParams()
  /** The word of the address, where it is one of the options. */
  const wordOf = <Value extends string>(name: string, options: readonly (readonly [id: string, name: string])[]) =>
    options.find(([id]) => id && id === params.get(name))?.[0].toUpperCase() as Value | undefined
  return (
    <main>
      <h1 class="unseen">Browse</h1>
      <div class="choices">
        <StoreChoice />
        <Choice name="sort" label="Sort" options={SORTS} />
        <Choice name="price" label="Price" options={PRICES} />
        <Choice name="system" label="System" options={SYSTEMS} />
        <Choice name="genre" label="Genre" options={[['', 'All genres'], ...genres.map(({ id, name }) => [id, name] as const)]} />
      </div>
      <Games input={{
        sort: wordOf<GameSort>('sort', SORTS) ?? 'POPULAR', price: wordOf<PriceFilter>('price', PRICES), system: wordOf<System>('system', SYSTEMS),
        genre: params.get('genre') ?? undefined, origins: storesOf(params),
      }} />
    </main>
  )
}

export const Search = () => {
  const [params] = useSearchParams()
  const search = params.get('q')?.trim()
  useTitle(search ?? 'Search')
  return (
    <main>
      <h1 class="unseen">Search</h1>
      <SearchField isOnPage />
      {search && <Mine search={search} />}
      {search && <div class="choices"><StoreChoice /></div>}
      {search && <Games input={{ search, origins: storesOf(params) }} />}
    </main>
  )
}
