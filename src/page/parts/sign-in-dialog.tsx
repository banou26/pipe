import { useEffect, useState } from 'preact/hooks'

import { signIn, signInAt } from '../../worker.ts'
import { canAddExtension } from '../extension.ts'
import { listen } from '../live.ts'
import { usePlaces } from '../places.ts'
import { SIGN_IN } from '../questions.ts'
import { Dialog } from './dialog.tsx'
import { follow, Outward } from './outward.tsx'

export type SigningIn = ReturnType<typeof signIn | typeof signInAt>

/** What kept somebody out. It stands in the dialog until they close it, since they may be in another tab. */
export type Problem = {
  title: string
  /** The one at the store's own form did not pass, so that one is not offered again. */
  isCaptcha?: true
  /** The store has no account for theirs there. */
  provider?: string
}

/** The ways into a store for somebody without FKN's extension. Each closes this dialog first, since a card of FKN stands under it. */
export const SignInDialog = ({ origin, problem: before, onSignIn, onExtension, onClose }: {
  origin: string
  problem?: Problem | undefined
  onSignIn: (signingIn: SigningIn, provider?: string) => void
  onExtension: () => void
  onClose: () => void
}) => {
  const { nameOf, providersOf, providersUrlOf } = usePlaces()
  const name = nameOf(origin)
  const [problem, setProblem] = useState(before)
  const [provider, setProvider] = useState<string>()
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!provider) return
    const leave = listen(SIGN_IN, { origin, provider }, ({ data, error }) => {
      const { url, endUrl } = data?.signIn ?? {}
      if (endUrl) {
        leave()
        onClose()
        onSignIn(signInAt(origin, endUrl), provider)
      } else if (url) {
        setUrl(url)
        // A browser opens a tab only for some seconds after a press.
        if (navigator.userActivation.isActive) follow(url, true)
      } else {
        leave()
        setProblem({ title: error ? `No answer from ${name}` : `${name} stopped waiting` })
        setProvider(undefined)
        setUrl(undefined)
      }
    })
    return leave
  }, [provider])

  if (provider) {
    return (
      <Dialog title={`Connect ${name}`} look="dialog-sign-in" onClose={onClose}>
        <p role="status">Waiting for {provider}</p>
        {url ? <Outward class="button" href={url}>Open {provider}</Outward> : <button disabled>Open {provider}</button>}
      </Dialog>
    )
  }
  return (
    <Dialog title={problem?.title ?? `Connect ${name}`} look="dialog-sign-in" onClose={onClose}>
      {problem?.isCaptcha && canAddExtension() && (
        <div class="ways">
          <button onClick={() => { onClose(); onExtension() }}>Get the extension</button>
          <Outward class="button" href="https://www.fkn.app/desktop/">Get FKN Desktop</Outward>
        </div>
      )}
      {problem?.provider && <Outward class="button" href={providersUrlOf(origin)}>Connect {problem.provider} at {name}</Outward>}
      {providersOf(origin).length > 0 && (
        <div class="ways">
          <h3>Sign in with</h3>
          {providersOf(origin).map(provider => <button key={provider} onClick={() => setProvider(provider)}>{provider}</button>)}
          {!problem?.isCaptcha && <button class="wide" onClick={() => { onClose(); onSignIn(signIn(origin)) }}>Email and password</button>}
        </div>
      )}
    </Dialog>
  )
}
