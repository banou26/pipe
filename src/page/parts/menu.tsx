import type { ComponentChildren } from 'preact'

import { useEffect, useRef, useState } from 'preact/hooks'

import { Icon } from './icon.tsx'

/** What else can be done, behind one button. It closes with a choice, with Escape or with a press beside it. */
export const Menu = ({ label, isBig = false, children }: { label: string, isBig?: boolean, children: ComponentChildren }) => {
  const [isOpen, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isOpen) return
    const left = new AbortController()
    const onPress = ({ target }: Event) => { if (!menu.current?.contains(target as Node)) setOpen(false) }
    const onKey = ({ key }: KeyboardEvent) => {
      if (key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onPress, { signal: left.signal })
    document.addEventListener('keydown', onKey, { signal: left.signal })
    return () => left.abort()
  }, [isOpen])
  return (
    <div class="menu" ref={menu}>
      <button class={isBig ? 'square big' : 'square'} ref={button} aria-label={label} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}><Icon name="more" /></button>
      {isOpen && <div class="menu-items" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  )
}
