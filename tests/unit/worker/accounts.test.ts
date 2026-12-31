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
  expect(accounts.all()).toEqual([{ origin: 'gog', state: 'SIGNED_OUT', isLinked: false }])
  expect(check).not.toHaveBeenCalled()
  expect(await accounts.check('gamesdb')).toBeNull()
  expect(await accounts.check('gog')).toEqual({ origin: 'gog', state: 'SIGNED_IN', name: 'Ada', isLinked: false })
  expect(accounts.of('gog')).toEqual({ origin: 'gog', state: 'SIGNED_IN', name: 'Ada', isLinked: false })
})

test('nobody signed in, a refusal and a failure are told apart, and each step is heard', async () => {
  const accounts = setup(
    source('nobody', async () => null), source('refuses', async () => { throw refusal('SignedOut') }), source('fails', async () => { throw Error('down') }),
    source('closed', async () => { throw refusal('NeedsExtension') }), source('looks', async () => { throw refusal('NeedsVisit') }),
  )
  const heard: string[] = []
  accounts.onChange(({ origin, state }) => heard.push(`${origin} ${state}`))
  for (const { origin } of accounts.all()) await accounts.check(origin)
  expect(heard).toEqual(['nobody CHECKING', 'nobody SIGNED_OUT', 'refuses CHECKING', 'refuses SIGNED_OUT', 'fails CHECKING', 'fails FAILED', 'closed CHECKING', 'closed NEEDS_EXTENSION', 'looks CHECKING', 'looks NEEDS_VISIT'])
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

test('a look says who is signed in, and nobody hears of it', async () => {
  const accounts = setup(source('gog', async () => ({ name: 'Ada' })))
  const heard = vi.fn()
  accounts.onChange(heard)
  expect(await accounts.look('gog', AbortSignal.timeout(1_000))).toEqual({ state: 'SIGNED_IN', name: 'Ada' })
  expect(heard).not.toHaveBeenCalled()
  expect(accounts.of('gog')!.state).toBe('SIGNED_OUT')
})

test('a linked account is looked at by itself, once, and one that is taken out is forgotten', async () => {
  const check = vi.fn(async () => ({ name: 'Ada' }))
  const accounts = setup(source('gog', check), source('gamesdb'))
  accounts.link('gamesdb', true)
  accounts.link('gog', true)
  accounts.link('gog', true)
  await vi.waitFor(() => expect(accounts.of('gog')).toEqual({ origin: 'gog', state: 'SIGNED_IN', name: 'Ada', isLinked: true }))
  expect(check).toHaveBeenCalledTimes(1)
  accounts.link('gog', false)
  expect(accounts.of('gog')).toEqual({ origin: 'gog', state: 'SIGNED_OUT', name: null, isLinked: false })
})

test('linking somebody who is signed in already asks nobody again', async () => {
  const check = vi.fn(async () => ({ name: 'Ada' }))
  const accounts = setup(source('gog', check))
  await accounts.check('gog')
  accounts.link('gog', true)
  expect(accounts.of('gog')).toMatchObject({ state: 'SIGNED_IN', isLinked: true })
  expect(check).toHaveBeenCalledTimes(1)
})

test('an answer that comes after the account was taken out says nothing', async () => {
  let answer = (_person: { name: string }) => {}
  const accounts = setup(source('gog', () => new Promise(resolve => { answer = resolve })))
  accounts.link('gog', true)
  accounts.link('gog', false)
  answer({ name: 'Ada' })
  await new Promise(resolve => setTimeout(resolve, 5))
  expect(accounts.of('gog')).toMatchObject({ state: 'SIGNED_OUT', name: null })
})

test('saying again that an account is not wanted does not end a look at it', async () => {
  const accounts = setup(source('gog', async () => ({ name: 'Ada' })))
  const looked = accounts.check('gog')
  accounts.link('gog', false)
  expect(await looked).toMatchObject({ state: 'SIGNED_IN' })
})
