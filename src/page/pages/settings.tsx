import { useEffect, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { canAddExtension } from '../extension.ts'
import { hasExtension, isExtensionHere } from '../fkn.ts'
import { ConnectButton, DisconnectButton, getExtension, useAccounts } from '../parts/account.tsx'
import { StoreMark } from '../parts/store-mark.tsx'
import { usePlaces } from '../places.ts'
import { useTitle } from '../title.ts'

const WORDS = { SIGNED_IN: 'Connected', CHECKING: '', FAILED: 'No answer', SIGNED_OUT: '', NEEDS_EXTENSION: 'No access', NEEDS_VISIT: 'Needs a visit', NOT_ALLOWED: 'No access' } as const

const Extension = () => {
  const isHere = isExtensionHere()
  const [isLooked, setLooked] = useState(false)
  useEffect(() => { void hasExtension().then(() => setLooked(true)) }, [])
  return (
    <section>
      <h2>Extension</h2>
      <ul class="notes">
        <li>
          <b>FKN</b>
          <span>{isHere ? 'Installed' : isLooked && 'Not installed'}</span>
          {!isHere && <button disabled={!isLooked} onClick={getExtension}>Get the extension</button>}
        </li>
      </ul>
    </section>
  )
}

export const Settings = () => {
  useTitle('Settings')
  const { nameOf } = usePlaces()
  const accounts = useAccounts()
  if (!accounts.length) return <main class="settings"><h1>Settings</h1><div class="busy" /></main>
  return (
    <main class="settings">
      <h1>Settings</h1>
      <section>
        <h2>Stores</h2>
        <ul class="notes">
          {accounts.map(account => {
            const { origin, state, name, isLinked } = account
            return (
              <li key={origin}>
                <StoreMark origin={origin} size={24} />
                <b>{nameOf(origin)}</b>
                <span>{name ?? WORDS[state]}</span>
                {!(isLinked && (state === 'SIGNED_IN' || state === 'CHECKING')) && <ConnectButton account={account} />}
                {isLinked && <DisconnectButton origin={origin} />}
              </li>
            )
          })}
        </ul>
      </section>
      {canAddExtension() && <Extension />}
      <p><Link href="/privacy">Privacy</Link></p>
    </main>
  )
}
