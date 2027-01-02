import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'
import { connectGog } from './stores.ts'

// The real build with the real FKN library, whose other end is played by tests/fakes/fkn.app.
test.use({ baseURL: REAL })

const GOG = ['https://auth.gog.com/', 'https://www.gog.com/on_login_success'] as const
const ITCH = ['https://itch.io/login', 'https://itch.io/my-feed'] as const

const start = async (page: Page, context: BrowserContext) => {
  page.on('pageerror', error => { throw error })
  const fkn = await openFkn(context)
  await page.goto('/library')
  return {
    ...fkn,
    press: async (name: string) => {
      const window = context.waitForEvent('page')
      await (name === 'Connect GOG' ? connectGog(page) : page.getByRole('button', { name }).click())
      return window
    },
  }
}
const owned = (page: Page) => page.locator('main').getByRole('link')

test('signing in at GOG takes one card, on Pipe itself and for GOG alone, and is kept', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  const window = await press('Connect GOG')
  await fillIn(window, ...GOG)
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  expect(window.isClosed()).toBe(true)
  expect(state.cards).toEqual([{ isWindow: false, hosts: ['www.gog.com'] }])
  await expect.poll(() => state.kept).toEqual(['www.gog.com'])

  // At a later start nobody has to do anything.
  await page.reload()
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  await expect.poll(() => state.kept).toEqual(['www.gog.com', 'www.gog.com'])

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect.poll(() => state.isSignedIn).toBe(false)
})

test('itch.io, whose form stands beside its library, is done when its head shows somebody', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  const window = await press('Connect itch.io')
  await page.waitForTimeout(2_500)
  expect(window.isClosed()).toBe(false)
  expect(state.asked).toEqual([])
  await fillIn(window, ...ITCH)
  await expect.poll(() => window.isClosed()).toBe(true)
  await expect.poll(() => state.kept).toEqual(['itch.io'])
  expect(state.cards).toEqual([{ isWindow: false, hosts: ['itch.io'] }])
})

test('Steam, whose form also stands beside its library, brings the games of whoever signs in', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  const window = await press('Connect Steam')
  await page.waitForTimeout(2_500)
  expect(window.isClosed()).toBe(false)
  await fillIn(window, 'https://store.steampowered.com/login/', 'https://store.steampowered.com/subscriber_agreement/english/')
  await expect(owned(page)).toHaveText([/Lanterns/, /Moon Garden/])
  expect(state.cards).toEqual([{ isWindow: false, hosts: ['store.steampowered.com'] }])
  await expect.poll(() => state.kept).toEqual(['store.steampowered.com'])
})

test('Steam, whose store forgets everybody after a day, lets them in again without a press and without a further card', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  await fillIn(await press('Connect Steam'), 'https://store.steampowered.com/login/', 'https://store.steampowered.com/subscriber_agreement/english/')
  await expect(owned(page)).toHaveText([/Lanterns/, /Moon Garden/])
  state.isDayOver = true
  await page.goto('/settings')
  await expect(page.getByRole('listitem').filter({ hasText: 'Steam' })).toHaveText('SteamConnectedDisconnect Steam')
  expect(state).toMatchObject({ isDayOver: false, cards: [{ hosts: ['store.steampowered.com'] }] })
})

test('after a no to the card the store stays connected, and Allow asks again', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  const allow = page.getByRole('button', { name: 'Allow' })
  state.allows = false
  const window = await press('Connect GOG')
  await fillIn(window, ...GOG)
  await expect(page.locator('main > .notes')).toHaveText('GOGNo accessAllow GOG')
  expect(window.isClosed()).toBe(true)
  state.isResting = true
  await allow.click()
  await expect(page.getByRole('status')).toHaveText('Try again in a few seconds')

  // At a later start FKN gives the same no by itself.
  state.isResting = false
  await page.goto('/settings')
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeEnabled()
  await expect(allow).toBeEnabled()
  expect(state).toMatchObject({ asked: [], cards: { length: 1 } })
  state.allows = true
  await allow.click()
  await expect.poll(() => state.cards.length).toBe(2)
  await page.goto('/library')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
})

test('somebody who closes the window is asked nothing more', async ({ page, context }) => {
  const { state, press } = await start(page, context)
  const window = await press('Connect GOG')
  await window.waitForLoadState()
  // They were in before Pipe saw it, and a store that is not connected has no Disconnect.
  state.isSignedIn = true
  await window.close()
  await expect(page.getByRole('button', { name: 'Connect GOG' })).toBeEnabled()
  await page.waitForTimeout(500)
  expect(state).toMatchObject({ cards: [], asked: [], isSignedIn: false })
})

test('a store that wants to look at its visitor first asks for the extension', async ({ page, context }) => {
  const { state, press, fillIn } = await start(page, context)
  state.isChecked = true
  await fillIn(await press('Connect itch.io'), ...ITCH)
  await expect(page.locator('main > .notes')).toHaveText('itch.ioNo accessGet the extension')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'itch.io' })).toHaveText('itch.ioNo accessGet the extension itch.ioDisconnect itch.io')
})
