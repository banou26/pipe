import type { ComponentChildren } from 'preact'

import { useEffect, useRef } from 'preact/hooks'

import { Icon } from './icon.tsx'

/** Over the page until it is closed: by its button, with Escape or with a press beside it. */
export const Dialog = ({ title, look = '', extra, closedby = 'any', onClose, children }: {
  title: string
  look?: string
  /** What else the head has, before the button that closes it. */
  extra?: ComponentChildren
  /** `closerequest` where a press beside it would end something that the person waits for. */
  closedby?: 'any' | 'closerequest'
  onClose: () => void
  children: ComponentChildren
}) => {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    dialog.current!.showModal()
    // Preact calls this once the page is drawn without the window. The browser has given the keyboard back by then, and it may be further on.
    return () => { if (document.activeElement === document.body) before?.focus() }
  }, [])
  return (
    <dialog ref={dialog} class={`dialog ${look}`} aria-label={title} onClose={onClose} closedby={closedby}>
      <div class="dialog-inside">
        {/* A screen reader tells of a dialog only when it opens, and this one can come to say something else. */}
        <header><h2 aria-live="polite">{title}</h2>{extra}<button class="square plain" aria-label="Close" onClick={() => dialog.current!.close()}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  )
}
