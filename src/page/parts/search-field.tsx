import { useEffect, useRef, useState } from 'preact/hooks'
import { useLocation, useSearchParams } from 'wouter-preact'

import { Icon } from './icon.tsx'

/** How long nobody has to type before the stores are asked. */
export const PAUSE_MS = 300

/** One field for everything. It stands in the header, or on the search page where the header has no room for it. */
export const SearchField = ({ isOnPage = false }: { isOnPage?: boolean }) => {
  const [path, navigate] = useLocation()
  const [params] = useSearchParams()
  const isHere = path === '/search'
  const asked = isHere ? params.get('q') ?? '' : ''
  const [text, setText] = useState(asked)
  const field = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // The address can change without this field. What the field itself asked for is no news: somebody may have typed on since.
  const own = useRef(asked)
  useEffect(() => {
    if (asked !== own.current) setText(asked)
    own.current = asked
  }, [asked])
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (isOnPage && !asked) field.current!.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.altKey || !field.current!.checkVisibility()) return
      event.preventDefault()
      field.current!.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const search = (text: string) => {
    clearTimeout(timer.current)
    own.current = text.trim()
    if (isHere) scrollTo({ top: 0, behavior: 'instant' })
    if (text.trim() || isHere) navigate(text.trim() ? `/search?q=${encodeURIComponent(text.trim())}` : '/search', { replace: isHere })
  }
  return (
    <form class={isOnPage ? 'search on-phones' : 'search'} role="search" onSubmit={event => { event.preventDefault(); search(text) }}>
      <label>
        <Icon name="search" size={18} />
        <input ref={field} type="search" aria-label="Search" placeholder="Search" autocomplete="off" spellcheck={false} value={text} onInput={({ currentTarget }) => {
          setText(currentTarget.value)
          clearTimeout(timer.current)
          timer.current = setTimeout(search, PAUSE_MS, currentTarget.value)
        }} />
      </label>
    </form>
  )
}
