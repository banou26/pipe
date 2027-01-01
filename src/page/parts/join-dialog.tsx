import type { Card } from '../games.ts'

import { useEffect, useState } from 'preact/hooks'

import { ask, useLive } from '../live.ts'
import { usePlaces } from '../places.ts'
import { GAME_PAGE, JOIN, SPLIT } from '../questions.ts'
import { StoreNotes } from './account.tsx'
import { Cover } from './cover.tsx'
import { Dialog } from './dialog.tsx'
import { Icon } from './icon.tsx'
import { PAUSE_MS } from './search-field.tsx'
import { StoreMark } from './store-mark.tsx'
import { say } from './toast.tsx'

const urisOf = ({ listings }: Pick<Card, 'listings'>) => listings.map(({ uri }) => uri)

/** Finds the same game in other stores, for when Pipe could not tell. */
export const JoinDialog = ({ game, onClose }: { game: Pick<Card, 'uri' | 'title' | 'listings'>, onClose: () => void }) => {
  const { nameOf } = usePlaces()
  const [text, setText] = useState(game.title)
  const [search, setSearch] = useState(game.title)
  const [picked, setPicked] = useState<Card[]>([])
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [text])
  const { data, isOld } = useLive(GAME_PAGE, { input: { search } }, search !== '')
  const sources = data?.gamePage.sources ?? []
  const own = urisOf(game)
  const found = data?.gamePage.games.filter(other => other && !own.includes(other.uri)) as Card[] | undefined ?? []
  const shown = [...picked, ...found.filter(({ uri }) => !picked.some(other => other.uri === uri))]
  const join = async () => {
    onClose()
    await ask(JOIN, { uris: [game.uri, ...picked.map(({ uri }) => uri)] })
    say('Joined', { label: 'Undo', run: async () => { for (const other of picked) await ask(SPLIT, { uris: urisOf(other) }) } })
  }
  return (
    <Dialog title="Join with" onClose={onClose}>
      <form class="search" role="search" onSubmit={event => { event.preventDefault(); setSearch(text.trim()) }}>
        <label>
          <Icon name="search" size={18} />
          {/* In a field of the type `search` Escape would empty it and leave the window open. Safari takes a selection back that is made at once. Chrome's `select` takes the keyboard too, from whatever has it a frame later. */}
          <input role="searchbox" enterkeyhint="search" aria-label="Search" autofocus value={text} onFocus={({ currentTarget }) => requestAnimationFrame(() => { if (document.activeElement === currentTarget) currentTarget.select() })} onInput={({ currentTarget }) => setText(currentTarget.value)} />
        </label>
      </form>
      <StoreNotes sources={sources.filter(({ state }) => state !== 'ANSWERED' && state !== 'PENDING')} />
      {!isOld && !shown.length && sources.some(({ state }) => state === 'ANSWERED') && !sources.some(({ state }) => state === 'PENDING') && <p class="dim" role="status">No games</p>}
      <ul class="picks">
        {shown.map(other => {
          const isPicked = picked.includes(other)
          return (
            <li key={other.uri}>
              <label>
                <input type="checkbox" checked={isPicked} onChange={() => setPicked(isPicked ? picked.filter(one => one !== other) : [...picked, other])} />
                <Cover game={other} />
                <span><b>{other.title}</b><br /><span class="dim">{other.developers[0]}</span></span>
                <span class="marks" role="img" aria-label={other.listings.map(({ origin }) => nameOf(origin)).join(', ')}>{other.listings.map(({ uri, origin }) => <StoreMark key={uri} origin={origin} size={20} />)}</span>
              </label>
            </li>
          )
        })}
      </ul>
      <footer class="buttons"><button onClick={onClose}>Cancel</button><button class="main" disabled={!picked.length} onClick={() => void join()}>Join</button></footer>
    </Dialog>
  )
}
