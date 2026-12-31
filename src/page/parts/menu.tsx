import type { ComponentChildren } from 'preact'

import { useId } from 'preact/hooks'

import { Icon } from './icon.tsx'

/** What else can be done, behind one button. It closes with a choice, with Escape, and with a press or a step beside it. */
export const Menu = ({ label, isBig = false, children }: { label: string, isBig?: boolean, children: ComponentChildren }) => {
  const id = useId()
  return (
    <div class="menu">
      <button class={isBig ? 'square big' : 'square'} aria-label={label} popovertarget={id}><Icon name="more" /></button>
      <div class="menu-items" id={id} popover="auto" onClick={({ currentTarget }) => currentTarget.hidePopover()}
        onFocusOut={({ currentTarget, relatedTarget }) => { if (relatedTarget && !currentTarget.contains(relatedTarget as Node)) currentTarget.hidePopover() }}>{children}</div>
    </div>
  )
}
