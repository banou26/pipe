import type { AccountsSubscription, AnswerState } from '../../generated/graphql.ts'
import type { Problem, SigningIn } from './sign-in-dialog.tsx'

import { useState } from 'preact/hooks'

import { leave, signIn, signOut, signOutUnlessBusy, whileSigningIn } from '../../worker.ts'
import { choices } from '../choices.ts'
import { canAddExtension, canGetDesktop } from '../extension.ts'
import { addExtension, isExtensionHere } from '../fkn.ts'
import { ask, askAgain, useLive } from '../live.ts'
import { usePlaces } from '../places.ts'
import { ACCOUNTS, CONNECT, DISCONNECT } from '../questions.ts'
import { Outward } from './outward.tsx'
import { openSignIn } from './sign-in-dialog.tsx'
import { StoreMark } from './store-mark.tsx'
import { say } from './toast.tsx'

type Account = AccountsSubscription['accounts'][number]

export const useAccounts = () => useLive(ACCOUNTS, {}).data?.accounts ?? []

/** Shows FKN's card for its extension, and asks every store again once it is there. */
export const getExtension = async () => {
  // The card stands under any open window of Pipe, where nobody reaches it.
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
  const isAdded = await addExtension('Search itch.io and show the games you own')
  if (isAdded) askAgain()
  return isAdded
}

/** The newest sign-in of each store. Nobody is told how an older one ends, such as a window they left open. */
const newest = new Map<string, object>()

/**
 * Links the account of whoever is signed in there, once `signingIn` is over where that is still to come. Somebody who closed
 * its window at the form is asked nothing more. `onCard` comes before FKN's card does.
 */
const enter = async ({ origin }: Account, signingIn?: SigningIn, onCard?: () => void) => {
  const turn = {}
  newest.set(origin, turn)
  const { status, found } = await whileSigningIn(origin, async () => {
    const status = signingIn ? await signingIn : 'authed'
    if (status !== 'authed') return { status }
    onCard?.()
    return { status, found: (await ask(CONNECT, { origin })).connect }
  })
  // Only a connected store has a Disconnect, so nothing stays of a sign-in that did not connect one.
  if (status !== 'blocked' && !found?.isLinked && !choices.isConnected(origin) && !isExtensionHere()) await signOutUnlessBusy(origin).catch(() => {})
  return { status, found, isNewest: newest.get(origin) === turn }
}

export const ConnectButton = ({ account, isBig = false }: { account: Account, isBig?: boolean }) => {
  const { origin, state, isLinked } = account
  const { nameOf, providersOf } = usePlaces()
  const name = nameOf(origin)
  const [isBusy, setBusy] = useState(false)
  const hasOtherWays = providersOf(origin).length > 0
  const needsExtension = state === 'NEEDS_EXTENSION' && canAddExtension() && !isExtensionHere()
  /** Somebody is signed in there, so asking again takes no window. */
  const isIn = isLinked && state !== 'SIGNED_OUT'
  const connect = async (signingIn?: SigningIn, provider?: string, closeDialog?: () => void) => {
    setBusy(true)
    const at = Date.now()
    try {
      const { status, found, isNewest } = await enter(account, signingIn, closeDialog)
      // Without a card it stood until here, and what went wrong takes its place.
      closeDialog?.()
      const problem: Problem | undefined = !isNewest ? undefined : status === 'stopped' ? { title: `${name}'s captcha failed`, isCaptcha: true }
        : status === 'failed' || status === 'unsupported' ? { title: `No answer from ${name}` }
          : provider && (status === 'unknown' || found?.state === 'SIGNED_OUT') ? { title: `No ${name} account with ${provider}`, provider }
            : undefined
      if (status === 'blocked') say('Your browser blocked the window')
      // Whoever goes by a tab of their own may still be there, where they would miss a line that is soon gone.
      if (problem && (provider || (problem.isCaptcha && (hasOtherWays || canAddExtension() || canGetDesktop())))) offer(problem)
      else if (problem) say(problem.title)
      // For ten seconds after a no FKN gives it again by itself, faster than anybody reads the question.
      if (state === 'NOT_ALLOWED' && found?.state === state && Date.now() - at < 1_000) say('Try again in a few seconds')
    } finally { setBusy(false) }
  }
  const offer = (problem?: Problem) => openSignIn({ origin, problem, onSignIn: connect, onExtension: getExtension })
  /** Whoever was here before is still signed in there. */
  const makeWay = async () => {
    setBusy(true)
    const isFree = await leave(origin).then(() => true, () => false)
    setBusy(false)
    if (isFree) press()
    else say(`Could not sign out of ${name}`)
  }
  const press = () => {
    if (isBusy) return
    if (needsExtension) void getExtension()
    else if (choices.isLeaving(origin)) void makeWay()
    else if (isIn) void connect()
    else if (hasOtherWays && !isExtensionHere()) offer()
    // Nothing is awaited before the window, which a browser opens for a press alone.
    else void connect(signIn(origin))
  }
  const does = needsExtension ? 'Get the extension' : state === 'NOT_ALLOWED' ? 'Allow' : isIn ? 'Retry' : isLinked ? 'Sign in' : 'Connect'
  return (
    // Not `disabled`, which would take the keyboard away from it, and then nothing could give it back.
    <button class={isBig ? 'connect' : undefined} aria-disabled={isBusy} onClick={press}>
      {isBig && <StoreMark origin={origin} size={20} />}{does}{isBig ? ` ${name}` : <span class="unseen"> {name}</span>}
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
  return <button disabled={isBusy} onClick={() => void disconnect()}>Disconnect<span class="unseen"> {nameOf(origin)}</span></button>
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
