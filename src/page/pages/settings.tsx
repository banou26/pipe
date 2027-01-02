import type { FknAccount } from '../fkn-account.ts'

import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { Link } from 'wouter-preact'

import { syncFkn, watchFkn } from '../../worker.ts'
import { canAddExtension } from '../extension.ts'
import { within } from '../fkn-account.ts'
import { account as fkn, hasExtension, isExtensionHere, loadFiles } from '../fkn.ts'
import { ConnectButton, DisconnectButton, getExtension, useAccounts } from '../parts/account.tsx'
import { StoreMark } from '../parts/store-mark.tsx'
import { say } from '../parts/toast.tsx'
import { usePlaces } from '../places.ts'
import { useTitle } from '../title.ts'

const WORDS = {
  SIGNED_IN: 'Connected', CHECKING: '', FAILED: 'No answer', SIGNED_OUT: '', LOCKED: 'Locked',
  NEEDS_EXTENSION: 'No access', NEEDS_VISIT: 'Needs a visit', NOT_ALLOWED: 'No access',
} as const

type Way = { does: string, run?: () => Promise<unknown>, failure?: string }
const LEAVE: Way = { does: 'Disconnect', run: () => within(fkn.logout()), failure: 'Could not sign out of FKN' }
const WAYS: Record<FknAccount['state'], Way[]> = {
  SIGNED_OUT: [{ does: 'Connect', run: fkn.login }],
  SIGNED_IN: [LEAVE],
  LOCKED: [{ does: 'Unlock', run: async () => (await loadFiles()).unlock() }, LEAVE],
  FAILED: [{ does: 'Retry' }, LEAVE],
}

const Account = () => {
  const [known, setKnown] = useState<FknAccount>()
  const [isSure, setSure] = useState(false)
  const [isBusy, setBusy] = useState(false)
  useLayoutEffect(() => watchFkn(next => {
    setSure(next !== undefined)
    // What FKN said last stays until it answers anew, and so does the button that has the keyboard.
    if (next) setKnown(next)
  }), [])
  const press = async ({ run, failure = 'No answer from FKN' }: Way) => {
    setBusy(true)
    try {
      await run?.()
      await syncFkn()
    } catch {
      say(failure)
    } finally { setBusy(false) }
  }
  return (
    <li>
      <b>Account</b>
      <span>{known && (known.name ?? WORDS[known.state])}</span>
      {known && WAYS[known.state].map((way, at) => (
        // The second press of a double click would undo the first.
        <button key={at} aria-disabled={isBusy || !isSure} onClick={({ detail }) => { if (!isBusy && isSure && detail < 2) void press(way) }}>
          {way.does}<span class="unseen"> FKN account</span>
        </button>
      ))}
    </li>
  )
}

const Extension = () => {
  const isHere = isExtensionHere()
  const [isLooked, setLooked] = useState(false)
  useEffect(() => { void hasExtension().then(() => setLooked(true)) }, [])
  return (
    <li>
      <b>Extension</b>
      <span>{isHere ? 'Installed' : isLooked && 'Not installed'}</span>
      {!isHere && <button disabled={!isLooked} onClick={getExtension}>Get the extension</button>}
    </li>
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
      <section>
        <h2>FKN</h2>
        <ul class="notes">
          <Account />
          {canAddExtension() && <Extension />}
        </ul>
      </section>
      <p><Link href="/privacy">Privacy</Link></p>
    </main>
  )
}
