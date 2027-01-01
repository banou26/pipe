import { useEffect, useState } from 'preact/hooks'

import { signIn, signInAt } from '../../worker.ts'
import { canAddExtension, canGetDesktop } from '../extension.ts'
import { listen } from '../live.ts'
import { usePlaces } from '../places.ts'
import { SIGN_IN } from '../questions.ts'
import { Dialog } from './dialog.tsx'
import { follow, Outward } from './outward.tsx'
import { say } from './toast.tsx'

export type SigningIn = ReturnType<typeof signIn | typeof signInAt>

/** What kept somebody out. It stands in the dialog until they close it, since they may be in another tab. */
export type Problem = {
  title: string
  /** The one at the store's own form did not pass, so that one is not offered again. */
  isCaptcha?: true
  /** The store has no account for theirs there. */
  provider?: string
}

type Opening = {
  origin: string
  problem?: Problem | undefined
  /** `closeDialog` is for a sign-in that the dialog still waits for. */
  onSignIn: (signingIn: SigningIn, provider?: string, closeDialog?: () => void) => void
  onExtension: () => void
}

/** The ways into a store for somebody without FKN's extension. It is closed before a card of FKN comes, which would stand under it. */
const SignInDialog = ({ origin, problem, onSignIn, onExtension, onClose }: Opening & { onClose: () => void }) => {
  const { nameOf, providersOf, providersUrlOf } = usePlaces()
  const name = nameOf(origin)
  const [way, setWay] = useState<{ provider: string, url?: string, isThrough?: true }>()
  /** How the last way ended, until the next one begins. */
  const [end, setEnd] = useState(problem?.title)
  const provider = way?.provider
  // The way is over when what went wrong at the store comes back here.
  useEffect(() => {
    setWay(undefined)
    setEnd(problem?.title)
  }, [problem])
  useEffect(() => {
    if (!provider) return
    setEnd(undefined)
    const leave = listen(SIGN_IN, { origin, provider }, ({ data, error }) => {
      const { url, endUrl } = data?.signIn ?? {}
      if (endUrl) {
        leave()
        setWay({ provider, isThrough: true })
        onSignIn(signInAt(origin, endUrl), provider, onClose)
      } else if (url) {
        setWay({ provider, url })
        // A browser opens a tab only for some seconds after a press.
        if (navigator.userActivation.isActive) follow(url, true)
      } else {
        leave()
        setWay(undefined)
        setEnd(error ? `No answer from ${name}` : `${name} stopped waiting`)
      }
    })
    return leave
  }, [provider])

  if (way) {
    return (
      <Dialog title={`Connect ${name}`} look="dialog-sign-in" closedby="closerequest" onClose={onClose}>
        <p role="status">Waiting for {way.isThrough ? name : provider}</p>
        {way.url ? <Outward class="button" href={way.url}>Open {provider}</Outward> : <button disabled>Open {provider}</button>}
        <button disabled={way.isThrough} onClick={() => setWay(undefined)}>Back</button>
      </Dialog>
    )
  }
  return (
    <Dialog title={end ?? `Connect ${name}`} look="dialog-sign-in" closedby="closerequest" onClose={onClose}>
      {problem?.isCaptcha && (canAddExtension() || canGetDesktop()) && (
        <div class="ways">
          {canAddExtension() && <button onClick={onExtension}>Get the extension</button>}
          {canGetDesktop() && <Outward class="button" href="https://www.fkn.app/desktop/">Get FKN Desktop</Outward>}
        </div>
      )}
      {problem?.provider && <Outward class="button" href={providersUrlOf(origin)}>Connect {problem.provider} at {name}</Outward>}
      {providersOf(origin).length > 0 && (
        <div class="ways">
          <h3>Sign in with</h3>
          {providersOf(origin).map(provider => <button key={provider} onClick={() => setWay({ provider })}>{provider}</button>)}
          {!problem?.isCaptcha && <button class="wide" onClick={() => { onClose(); onSignIn(signIn(origin)) }}>Email and password</button>}
        </div>
      )}
    </Dialog>
  )
}

let show = (_opening: Opening) => {}
/** It stands in the app, since the button that was pressed can be gone before somebody is in. */
export const openSignIn = (opening: Opening) => show(opening)

export const SignIns = () => {
  const [opening, setOpening] = useState<Opening>()
  show = next => setOpening(now => {
    // The one that stands may be waiting for somebody.
    if (now && next.problem) say(next.problem.title)
    return now ?? next
  })
  return opening ? (
    // The second press of a double click falls on whatever came up under it.
    <div onClickCapture={event => { if (event.detail > 1) { event.preventDefault(); event.stopPropagation() } }}>
      <SignInDialog {...opening} onClose={() => setOpening(now => now === opening ? undefined : now)} />
    </div>
  ) : null
}
