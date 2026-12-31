import { useLayoutEffect } from 'preact/hooks'

/** How far down each entry of the history was left. The browser's own memory comes before the page is drawn again. */
const tops = new Map<string, number>()
export const entry = () => navigation.currentEntry!.key

/** A new page starts at its top, and one that somebody goes back to where they left it. */
export const useScrollMemory = (path: string) => {
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual'
    const onScroll = () => tops.set(entry(), scrollY)
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])
  useLayoutEffect(() => scrollTo({ top: tops.get(entry()) ?? 0, behavior: 'instant' }), [path])
}
