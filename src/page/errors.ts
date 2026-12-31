import { enter, getExtension } from './parts/account.tsx'
import { say } from './parts/toast.tsx'

/** Says what kept a store from answering, with the way out where there is one. */
export const sayWhy = (origin: string, name: string) => ({ message }: Error) => {
  if (message === 'NeedsExtension') return say(name, { label: 'Get the extension', run: getExtension })
  if (message === 'SignedOut') return say(name, { label: 'Sign in', run: () => void enter(origin, name) })
  say(`No answer from ${name}`)
}
