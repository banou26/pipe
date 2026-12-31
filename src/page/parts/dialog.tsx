import type { ComponentChildren } from 'preact'

import { useEffect, useRef } from 'preact/hooks'

import { Icon } from './icon.tsx'

/** Over the page until it is closed: by its button, with Escape or with a press beside it. */
export const Dialog = ({ title, look = '', extra, onClose, children }: {
  title: string
  look?: string
  /** What else the head has, before the button that closes it. */
  extra?: ComponentChildren
  onClose: () => void
  children: ComponentChildren
}) => {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current!.showModal() }, [])
  return (
    <dialog ref={dialog} class={`dialog ${look}`} aria-label={title} onClose={onClose} onClick={({ target }) => { if (target === dialog.current) dialog.current!.close() }}>
      <div class="dialog-inside">
        <header><h2>{title}</h2>{extra}<button class="square plain" aria-label="Close" onClick={() => dialog.current!.close()}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  )
}
