import { afterEach, expect, test, vi } from 'vite-plus/test'

import { createChoices } from '../../../src/page/choices.ts'
import * as browser from '../../../src/page/kept.ts'

const { say } = vi.hoisted(() => ({ say: vi.fn<(text: string) => void>() }))
vi.mock('../../../src/page/parts/toast.tsx', () => ({ say }))

afterEach(() => { vi.unstubAllGlobals() })

const connected = (on: boolean) => JSON.stringify({ version: 1, choices: { 'link gog': { on, at: 1 } } })
/** What the browser has for the site, where `isFull` says whether it takes more. */
const openStorage = () => {
  const kept = new Map<string, string>()
  const storage = { kept, isFull: false, room: Infinity }
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    removeItem: (name: string) => { kept.delete(name) },
    setItem: (name: string, text: string) => {
      const rest = [...kept].filter(([other]) => other !== name).reduce((sum, [name, text]) => sum + name.length + text.length, 0)
      if (storage.isFull || rest + name.length + text.length > storage.room) throw new DOMException('full', 'QuotaExceededError')
      kept.set(name, text)
    },
  })
  return storage
}

test('what the browser does not take holds until the page is closed, and is told when somebody has just chosen it', () => {
  const storage = openStorage()
  storage.isFull = true
  const choices = createChoices(browser)
  choices.become('a1', connected(false))
  choices.keep(connected(true))
  expect(say).not.toHaveBeenCalled()
  choices.keep(connected(true), true)
  expect(say.mock.calls).toEqual([['Your browser did not save this']])
  expect([choices.read(), choices.isConnected('gog'), choices.isConnected('steam'), choices.readOwner()]).toEqual([connected(true), true, false, 'a1'])
  storage.isFull = false
  choices.keep(connected(false), true)
  expect([choices.isConnected('gog'), say.mock.calls.length]).toEqual([false, 1])
  // Another tab.
  storage.kept.set('pipe.choices a1', connected(true))
  expect(choices.isConnected('gog')).toBe(true)
})

test('nobody\'s choices move to whoever takes them over, and stay with them when somebody else comes', () => {
  const { kept } = openStorage()
  const choices = createChoices(browser)
  choices.keep(connected(true))
  choices.become('a1', choices.read())
  expect(Object.fromEntries(kept)).toEqual({ 'pipe.choices a1': connected(true), 'pipe.account': 'a1' })
  // A tab that came late.
  kept.set('pipe.choices', connected(true))
  choices.makeRoom('b2', ['gog', 'steam'])
  expect(Object.fromEntries(kept)).toEqual({ 'pipe.choices a1': connected(true), 'pipe.account': 'b2', 'pipe.leaving gog': 'yes', 'pipe.leaving steam': 'yes' })
  expect(choices.isOutdated()).toBe(true)
  const his = createChoices(browser)
  expect([his.isOutdated(), his.readOwner(), his.read()]).toEqual([false, 'b2', ''])
  his.left('gog')
  expect(['gog', 'steam', 'itch'].map(his.isLeaving)).toEqual([false, true, false])
})

test('a browser with little room left keeps what somebody chose before they connect an account', () => {
  const storage = openStorage()
  const choices = createChoices(browser)
  choices.keep(connected(true))
  // Twenty letters more than it has now.
  storage.room = 'pipe.choices'.length + connected(true).length + 20
  choices.become('a1', connected(true))
  expect(createChoices(browser).read()).toBe(connected(true))
})

const openTab = () => {
  const { kept } = openStorage()
  let hear = (_event: { key: string | null, oldValue?: string | null, newValue?: string | null }) => {}
  vi.stubGlobal('window', { addEventListener: (_name: string, listener: typeof hear) => { hear = listener } })
  const [learn, adopt, startAnew] = [vi.fn(), vi.fn(async (_text: string) => connected(true)), vi.fn()]
  return {
    kept, learn, adopt, startAnew,
    hear: (...args: Parameters<typeof hear>) => hear(...args),
    open: () => { createChoices(browser).watch(learn, adopt, startAnew) },
    /** What another tab has done. */
    set: (key: string, newValue: string | null) => {
      const oldValue = kept.get(key) ?? null
      if (newValue === null) kept.delete(key)
      else kept.set(key, newValue)
      hear({ key, oldValue, newValue })
    },
  }
}

test('a tab learns what another one keeps for the same person, and starts anew when that is gone or somebody else is there', () => {
  const { kept, learn, adopt, startAnew, open, hear, set } = openTab()
  kept.set('pipe.account', 'a1')
  open()
  // Late, since it is hers already.
  hear({ key: 'pipe.account', oldValue: null, newValue: 'a1' })
  for (const key of ['pipe.choices a1', 'pipe.choices', 'pipe.choices b2']) set(key, connected(true))
  set('pipe.choices', null)
  expect([learn.mock.calls, startAnew.mock.calls]).toEqual([[[connected(true)]], []])
  // Somebody cleared it, or all that the browser keeps for the site.
  set('pipe.choices a1', null)
  hear({ key: null })
  expect(startAnew).toHaveBeenCalledTimes(2)
  kept.delete('pipe.account')
  set('pipe.account', 'b2')
  expect([learn.mock.calls.length, adopt.mock.calls.length, startAnew.mock.calls.length]).toEqual([1, 0, 3])
})

test('a tab that slept while somebody else was there starts anew, although its own person is back by then', () => {
  const { kept, startAnew, open, hear } = openTab()
  kept.set('pipe.account', 'a1')
  open()
  hear({ key: 'pipe.account', oldValue: 'a1', newValue: 'b2' })
  expect(startAnew).toHaveBeenCalledOnce()
})

test('a tab with nobody\'s choices goes on with those of the first person who connects an account in another one', async () => {
  const { kept, learn, adopt, startAnew, open, set } = openTab()
  open()
  set('pipe.choices', connected(false))
  // Nobody's are gone, and stand with that person's.
  set('pipe.choices', null)
  set('pipe.choices a1', connected(false))
  set('pipe.account', 'a1')
  await vi.waitFor(() => expect(kept.get('pipe.choices a1')).toBe(connected(true)))
  set('pipe.choices a1', connected(false))
  expect([learn.mock.calls, adopt.mock.calls, startAnew.mock.calls]).toEqual([[[connected(false)], [connected(false)]], [[connected(false)]], []])
  set('pipe.account', 'b2')
  expect(startAnew).toHaveBeenCalledOnce()
})

test('whoever had chosen nothing before they connect an account loses nothing that they choose in the same moment in another tab', async () => {
  const { kept, adopt, open, set } = openTab()
  adopt.mockImplementation(async text => text)
  open()
  set('pipe.account', 'a1')
  const first = connected(true)
  kept.set('pipe.choices a1', first)
  await new Promise(resolve => { setTimeout(resolve) })
  expect(kept.get('pipe.choices a1')).toBe(first)
  // A browser without locks can have both tabs at it at once.
  createChoices(browser).become('a1', '')
  expect(kept.get('pipe.choices a1')).toBe(first)
})

test('a tab with nobody\'s choices that hears of the first person once the second is there starts anew', () => {
  const { kept, adopt, startAnew, open, hear } = openTab()
  open()
  kept.set('pipe.account', 'b2')
  hear({ key: 'pipe.account', oldValue: null, newValue: 'a1' })
  hear({ key: 'pipe.account', oldValue: 'a1', newValue: 'b2' })
  expect([adopt.mock.calls.length, startAnew.mock.calls.length]).toEqual([0, 2])
})
