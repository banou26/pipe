/** fkn.app shows Pipe in a frame, and that one may neither go to another site nor start a program. */
export const isFramed = () => parent !== window

export const Outward = ({ href, class: name, children }: { href: string, class?: string, children: preact.ComponentChildren }) => (
  // A program's own address opens no page, so it needs no tab.
  <a class={name} href={href} {...href.startsWith('http') && { target: '_blank', rel: 'noopener' }}>{children}</a>
)

/** Presses a link. It stands in the document for that moment, since fkn.app opens a tab for no other. */
export const follow = (url: string, isTab: boolean) => {
  const link = document.createElement('a')
  link.href = url
  if (isTab) Object.assign(link, { target: '_blank', rel: 'noopener' })
  document.body.append(link)
  link.click()
  link.remove()
}
