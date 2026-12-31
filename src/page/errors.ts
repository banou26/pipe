import { signIn } from '../worker.ts'
import { ask } from './live.ts'
import { getExtension } from './parts/account.tsx'
import { say } from './parts/toast.tsx'
import { CONNECT } from './questions.ts'

/** Says what kept a store from answering, with the way out where there is one. */
export const sayWhy = (origin: string, name: string) => ({ message }: Error) => {
  if (message === 'NeedsExtension') return say(name, { label: 'Get the extension', run: getExtension })
  if (message === 'SignedOut') return say(name, { label: 'Sign in', run: async () => { await signIn(origin); await ask(CONNECT, { origin }) } })
  say(`No answer from ${name}`)
}
