import { afterEach, expect, test, vi } from 'vite-plus/test'

import { isConnected, keepChoices, readChoices } from '../../../src/page/choices.ts'

afterEach(() => { vi.unstubAllGlobals() })

const connected = (on: boolean) => JSON.stringify({ version: 1, choices: { 'link gog': { on, at: 1 } } })

test('what the browser does not take holds until the page is closed', async () => {
  const kept = new Map<string, string>()
  let isFull = true
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, text: string) => {
      if (isFull) throw new DOMException('full', 'QuotaExceededError')
      kept.set(name, text)
    },
  })
  await keepChoices(connected(true))
  expect([readChoices(), isConnected('gog'), isConnected('steam')]).toEqual([connected(true), true, false])
  isFull = false
  await keepChoices(connected(false))
  expect([readChoices(), isConnected('gog')]).toEqual([connected(false), false])
  // Another tab.
  kept.set('pipe.choices', connected(true))
  expect(isConnected('gog')).toBe(true)
})
