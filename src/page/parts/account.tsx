import type { AccountsSubscription, AnswerState } from '../../generated/graphql.ts'

import { useState } from 'preact/hooks'

import { signIn, signOut } from '../../worker.ts'
import { canAddExtension } from '../extension.ts'
import { addExtension, isExtensionHere } from '../fkn.ts'
import { ask, askAgain, useLive } from '../live.ts'
import { usePlaces } from '../places.ts'
import { ACCOUNTS, CONNECT, DISCONNECT } from '../questions.ts'
import { follow, Outward } from './outward.tsx'
import { StoreMark } from './store-mark.tsx'
import { say } from './toast.tsx'

type Account = AccountsSubscription['accounts'][number]

export const useAccounts = () => useLive(ACCOUNTS, {}).data?.accounts ?? []

/** Shows FKN's card for its extension, and asks every store again once it is there. */
export const getExtension = async () => {
  const isAdded = await addExtension('Read stores that answer only your own browser')
  if (isAdded) askAgain()
  return isAdded
}

/**
 * Opens the store's sign-in and links the account of whoever comes back signed in. Nothing is awaited before the window,
 * which a browser opens for a press alone. Somebody who closed it is asked nothing more: only with the extension Pipe sees
 * without a further question whether they were done.
 */
const enter = async (origin: string, name: string) => {
  const status = await signIn(origin)
  if (status === 'blocked') say('Your browser blocked the window')
  if (status === 'failed' || status === 'unsupported') say(`No answer from ${name}`)
  return status === 'authed' || (status === 'closed' && isExtensionHere()) ? (await ask(CONNECT, { origin })).connect : undefined
}

/**
 * Links a store's account. With FKN's extension the browser's own session is asked first, and only somebody who has none
 * there needs the store's sign-in.
 */
export const ConnectButton = ({ account: { origin, state, isLinked }, isBig = false }: { account: Account, isBig?: boolean }) => {
  const { nameOf, urlOf } = usePlaces()
  const name = nameOf(origin)
  const [isNobody, setNobody] = useState(false)
  const [isBusy, setBusy] = useState(false)
  const needsExtension = state === 'NEEDS_EXTENSION' && canAddExtension() && !isExtensionHere()
  const needsSignIn = isNobody || (isLinked && state === 'SIGNED_OUT')
  const connect = async () => {
    setBusy(true)
    try {
      const found = needsSignIn || !isExtensionHere() ? await enter(origin, name) : (await ask(CONNECT, { origin })).connect
      setNobody(found?.state === 'SIGNED_OUT')
      if (found?.state === 'NEEDS_VISIT') say(`${name} needs a visit`, { label: 'Open', run: () => follow(urlOf(origin), true) })
      if (found?.state === 'FAILED' || (found?.state === 'NEEDS_EXTENSION' && !canAddExtension())) say(`No answer from ${name}`)
    } finally { setBusy(false) }
  }
  const press = async () => { if (!needsExtension || await getExtension()) await connect() }
  const [does, where] = needsExtension ? ['Get the extension', ` for ${name}`] : needsSignIn ? ['Sign in', ` to ${name}`] : ['Connect', ` ${name}`]
  return (
    <button class={isBig ? 'connect' : undefined} disabled={isBusy || state === 'CHECKING'} onClick={() => void press()}>
      {isBig && <StoreMark origin={origin} size={20} />}{does}{isBig && where}
    </button>
  )
}

/** A way into every store that is not connected yet. */
export const ConnectStores = () => {
  const accounts = useAccounts().filter(({ isLinked }) => !isLinked)
  return <p class="buttons">{accounts.map(account => <ConnectButton key={account.origin} account={account} isBig />)}</p>
}

/** A store stays connected for as long as its sign-in could not be taken away. */
export const DisconnectButton = ({ origin }: { origin: string }) => {
  const { nameOf } = usePlaces()
  const [isBusy, setBusy] = useState(false)
  const disconnect = async () => {
    setBusy(true)
    try {
      await signOut(origin)
      await ask(DISCONNECT, { origin })
    } catch {
      say(`Could not sign out of ${nameOf(origin)}`)
    } finally { setBusy(false) }
  }
  return <button disabled={isBusy} onClick={() => void disconnect()}>Disconnect</button>
}

/** What to do about a store that keeps something back, where there is anything. `page` is the store's own for the one game it is about. */
export const Remedy = ({ origin, state, page }: { origin: string, state: AnswerState, page?: string }) => {
  const { nameOf, urlOf } = usePlaces()
  const account = useAccounts().find(account => account.origin === origin)
  const visit = <Outward class="button" href={page ?? urlOf(origin)}>Open<span class="unseen"> {nameOf(origin)}</span></Outward>
  if (state === 'FAILED') return <p class="remedy"><span>No answer</span><button onClick={askAgain}>Retry</button></p>
  if (state === 'NEEDS_VISIT') return <p class="remedy"><span>Needs a visit</span>{visit}<button onClick={askAgain}>Retry</button></p>
  if (state === 'NEEDS_EXTENSION' && canAddExtension()) return <p class="remedy"><span>{page ? 'Files not shown' : 'No access'}</span><button onClick={getExtension}>Get the extension</button></p>
  if (state === 'NEEDS_EXTENSION' && !page) return <p class="remedy"><span>No access</span>{visit}</p>
  if (state === 'SIGNED_OUT' && account?.isLinked) return <p class="remedy"><ConnectButton account={account} /></p>
  return null
}

/** The stores that keep something back from a list. */
export const StoreNotes = ({ sources }: { sources: readonly { origin: string, state: AnswerState }[] }) => {
  const { nameOf } = usePlaces()
  return <ul class="notes" aria-live="polite">{sources.map(({ origin, state }) => <li key={origin}><StoreMark origin={origin} size={20} /><b>{nameOf(origin)}</b><Remedy origin={origin} state={state} /></li>)}</ul>
}
