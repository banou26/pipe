import { useLayoutEffect } from 'preact/hooks'
import { useLocation, useSearch } from 'wouter-preact'

import { keep, recall } from './kept.ts'

/** The entry of the history that the page stands at. */
export const entry = () => navigation.currentEntry!.key

const TOPS = 'pipe.tops'
/** How far down each entry was left. The browser's own memory comes before the page is drawn again. */
const tops = new Map<string, number>(JSON.parse(recall(TOPS, 'sessionStorage') ?? '[]'))
/** The link each entry was left by, where a key pressed it. */
const links = new Map<string, string | null>()

/** A new page starts at its top. One that somebody goes back to or loads again stands where they left it, and the keyboard with it. */
export const useScrollMemory = () => {
  const [path] = useLocation()
  useSearch() // Another list can stand at the same path.
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual'
    addEventListener('scroll', () => tops.set(entry(), scrollY), { passive: true })
    addEventListener('click', ({ detail, target }) => {
      // Whoever leaves in the moment they scrolled is faster than the event of it.
      tops.set(entry(), scrollY)
      links.set(entry(), detail ? null : (target as Element).closest('a')?.getAttribute('href') ?? null)
    }, { capture: true })
    // Comes before a reload, and before a browser puts a tab away.
    document.addEventListener('visibilitychange', () => keep(TOPS, JSON.stringify([...tops]), 'sessionStorage'))
  }, [])
  useLayoutEffect(() => {
    const link = links.get(entry())
    // By the next frame every shelf stands.
    if (link) requestAnimationFrame(() => document.querySelector<HTMLElement>(`main a[href="${link}"]`)?.focus({ preventScroll: true }))

    const top = tops.get(entry()) ?? 0
    const reach = () => {
      scrollTo({ top, behavior: 'instant' })
      return scrollY > top - 1
    }
    if (reach()) return
    // After a reload the games come later. Whoever moves until then goes their own way.
    const growing = new ResizeObserver(() => { if (reach()) growing.disconnect() })
    growing.observe(document.body)
    const leave = () => growing.disconnect()
    for (const move of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(move, leave, { once: true })
    return leave
  }, [path, entry()])
}
