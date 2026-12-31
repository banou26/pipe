import type { Source } from '../../../src/sources/types.ts'

import { expect, test, vi } from 'vite-plus/test'

import { refusal } from '../../../src/sources/types.ts'
import { createAccounts } from '../../../src/worker/accounts.ts'

const source = (id: string, check?: NonNullable<Source['account']>['check']): Source => ({
  origin: { id, name: id, url: `https://${id}.test`, isStore: true },
  ...check && { account: { signInUrl: '', sessionUrl: '', domains: [], check } },
})
const setup = (...sources: Source[]) => createAccounts(sources, (_source, signal) => ({ signal }) as never)

test('nobody is asked about before a check, and a source without accounts has none', async () => {
  const check = vi.fn(async () => ({ name: 'Ada' }))
  const accounts = setup(source('gog', check), source('gamesdb'))
  expect(accounts.all()).toEqual([{ origin: 'gog', state: 'SIGNED_OUT' }])
  expect(check).not.toHaveBeenCalled()
  expect(await accounts.check('gamesdb')).toBeNull()
  expect(await accounts.check('gog')).toEqual({ origin: 'gog', state: 'SIGNED_IN', name: 'Ada' })
  expect(accounts.of('gog')).toEqual({ origin: 'gog', state: 'SIGNED_IN', name: 'Ada' })
})

test('nobody signed in, a refusal and a failure are told apart, and each step is heard', async () => {
  const accounts = setup(
    source('nobody', async () => null), source('refuses', async () => { throw refusal('SignedOut') }), source('fails', async () => { throw Error('down') }),
  )
  const heard: string[] = []
  accounts.onChange(({ origin, state }) => heard.push(`${origin} ${state}`))
  for (const { origin } of accounts.all()) await accounts.check(origin)
  expect(heard).toEqual(['nobody CHECKING', 'nobody SIGNED_OUT', 'refuses CHECKING', 'refuses SIGNED_OUT', 'fails CHECKING', 'fails FAILED'])
})

test('of two checks the later one counts, however late the first one answers', async () => {
  const answers: ((person: { name: string }) => void)[] = []
  const accounts = setup(source('gog', () => new Promise(resolve => { answers.push(resolve) })))
  const [first, second] = [accounts.check('gog'), accounts.check('gog')]
  answers[1]!({ name: 'Second' })
  await second
  answers[0]!({ name: 'First' })
  expect(await first).toMatchObject({ name: 'Second' })
  expect(accounts.of('gog')).toMatchObject({ name: 'Second' })
})
