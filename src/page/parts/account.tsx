import type { AccountsSubscription, AnswerState } from '../../generated/graphql.ts'

import { useState } from 'preact/hooks'

import { signIn, signOut } from '../../worker.ts'
import { canAddExtension } from '../extension.ts'
import { addExtension, isExtensionHere } from '../fkn.ts'
import { ask, askAgain, useLive } from '../live.ts'
import { usePlaces } from '../places.ts'
import { ACCOUNTS, CONNECT, DISCONNECT } from '../questions.ts'
import { Outward } from './outward.tsx'
import { StoreMark } from './store-mark.tsx'
import { say } from './toast.tsx'

type Account = AccountsSubscription['accounts'][number]

export const useAccounts = () => useLive(ACCOUNTS, {}).data?.accounts ?? []

/** Shows FKN's card for its extension, and asks every store again once it is there. */
export const getExtension = async () => {
  const isAdded = await addExtension('Search itch.io and show the games you own')
  if (isAdded) askAgain()
  return isAdded
}

/**
 * Opens the store's sign-in and links the account of whoever comes back signed in. Nothing is awaited before the window,
 * which a browser opens for a press alone. Somebody who closed it at the form is asked nothing more.
 */
const enter = async ({ origin, isLinked }: Account, name: string) => {
  const status = await signIn(origin)
  if (status === 'blocked') say('Your browser blocked the window')
  if (status === 'stopped') say(`${name}'s captcha failed`)
  if (status === 'failed' || status === 'unsupported') say(`No answer from ${name}`)
  const found = status === 'authed' ? (await ask(CONNECT, { origin })).connect : undefined
  // Only a connected store has a Disconnect, so nothing stays of a sign-in that did not connect one.
  if (!isLinked && !found?.isLinked && !isExtensionHere()) await signOut(origin).catch(() => {})
  return found
}

export const ConnectButton = ({ account, isBig = false }: { account: Account, isBig?: boolean }) => {
  const { origin, state, isLinked } = account
  const name = usePlaces().nameOf(origin)
  const [isBusy, setBusy] = useState(false)
  const needsExtension = state === 'NEEDS_EXTENSION' && canAddExtension() && !isExtensionHere()
  /** Somebody is signed in there, so asking again takes no window. */
  const isIn = isLinked && state !== 'SIGNED_OUT'
  const connect = async () => {
    setBusy(true)
    const at = Date.now()
    try {
      const found = isIn ? (await ask(CONNECT, { origin })).connect : await enter(account, name)
      // For ten seconds after a no FKN gives it again by itself, faster than anybody reads the question.
      if (state === 'NOT_ALLOWED' && found?.state === state && Date.now() - at < 1_000) say('Try again in a few seconds')
    } finally { setBusy(false) }
  }
  const does = needsExtension ? 'Get the extension' : state === 'NOT_ALLOWED' ? 'Allow' : isIn ? 'Retry' : isLinked ? 'Sign in' : 'Connect'
  return (
    <button class={isBig ? 'connect' : undefined} disabled={isBusy} onClick={() => void (needsExtension ? getExtension() : connect())}>
      {isBig && <StoreMark origin={origin} size={20} />}{does}{isBig && ` ${name}`}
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
  if ((state === 'SIGNED_OUT' || state === 'NOT_ALLOWED') && account?.isLinked) return <p class="remedy">{state === 'NOT_ALLOWED' && <span>No access</span>}<ConnectButton account={account} /></p>
  return null
}

/** The stores that keep something back from a list. */
export const StoreNotes = ({ sources }: { sources: readonly { origin: string, state: AnswerState }[] }) => {
  const { nameOf } = usePlaces()
  return <ul class="notes" aria-live="polite">{sources.map(({ origin, state }) => <li key={origin}><StoreMark origin={origin} size={20} /><b>{nameOf(origin)}</b><Remedy origin={origin} state={state} /></li>)}</ul>
}
