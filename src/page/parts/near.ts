import type { RefObject } from 'preact'

import { useEffect } from 'preact/hooks'

/** Calls `onNear` each time the element comes within a screen's height of being seen. */
export const useNear = (element: RefObject<HTMLElement | null>, onNear: () => void, deps: unknown[] = []) => {
  useEffect(() => {
    if (!element.current) return
    const observer = new IntersectionObserver(entries => { if (entries.some(({ isIntersecting }) => isIntersecting)) onNear() }, { rootMargin: '100% 0px' })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, deps)
}
