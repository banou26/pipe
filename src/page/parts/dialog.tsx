import type { ComponentChildren } from 'preact'

import { useLayoutEffect, useRef } from 'preact/hooks'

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
  // Before the browser draws, so that one dialog takes the place of another without a gap.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    dialog.current!.showModal()
    return () => before?.focus()
  }, [])
  return (
    <dialog ref={dialog} class={`dialog ${look}`} aria-label={title} onClose={onClose} closedby={closedby}>
      <div class="dialog-inside">
        <header><h2>{title}</h2>{extra}<button class="square plain" aria-label="Close" onClick={() => dialog.current!.close()}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  )
}
