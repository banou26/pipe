import { useEffect, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { hasExtension } from '../fkn.ts'
import { ConnectButton, disconnect, getExtension, useAccounts } from '../parts/account.tsx'
import { StoreMark } from '../parts/store-mark.tsx'
import { usePlaces } from '../places.ts'
import { useTitle } from '../title.ts'

const WORDS = { SIGNED_IN: 'Connected', CHECKING: '', FAILED: 'No answer', SIGNED_OUT: '', NEEDS_EXTENSION: '' } as const

const Extension = () => {
  const [isHere, setHere] = useState<boolean>()
  useEffect(() => { void hasExtension().then(setHere) }, [])
  return (
    <section>
      <h2>Extension</h2>
      <ul class="notes">
        <li><b>FKN</b>{isHere ? <span>Installed</span> : <button disabled={isHere === undefined} onClick={async () => setHere(await getExtension())}>Get the extension</button>}</li>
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
                <span>{isLinked && (name ?? WORDS[state])}</span>
                {!(isLinked && state === 'SIGNED_IN') && <ConnectButton account={account} />}
                {isLinked && <button onClick={() => void disconnect(origin)}>Disconnect</button>}
              </li>
            )
          })}
        </ul>
      </section>
      <Extension />
      <p><Link href="/privacy">Privacy</Link></p>
    </main>
  )
}
