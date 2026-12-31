// What a person sees of a sign-in or a sign-out that does not work, or not at once.
import type { BrowserContext, Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'

test.use({ baseURL: REAL })
test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** The stand-in for FKN's frames with another answer to one of its calls. */
const answerWith = async (context: BrowserContext, from: string, to: string) => {
  const script = readFileSync(new URL('../fakes/fkn.app/frame.js', import.meta.url), 'utf8')
  expect(script).toContain(from)
  await context.route('https://fkn.app/frame.js', route => route.fulfill({ contentType: 'text/javascript', body: script.replace(from, to) }))
}
const connect = async (page: Page, context: BrowserContext) => {
  const fkn = await openFkn(context)
  await page.goto('/library')
  const window = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await fkn.fillIn(await window, 'https://auth.gog.com/', 'https://www.gog.com/on_login_success')
  await expect(page.locator('main').getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  return fkn
}
const disconnect = (page: Page) => page.getByRole('button', { name: 'Disconnect' })

test('a sign-in page that does not come is told', async ({ page, context }) => {
  await openFkn(context)
  await answerWith(context, 'goto: load,', "goto: async () => { throw Error('frame.goto: the site did not answer') },")
  await page.goto('/library')
  const window = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('status')).toHaveText('No answer from GOG')
  await expect(page.getByRole('button', { name: 'Connect GOG' })).toBeEnabled()
  expect((await window).isClosed()).toBe(true)
})

test('a window that the browser does not open is told', async ({ page, context }) => {
  await openFkn(context)
  await page.addInitScript(() => { window.open = () => null })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('status')).toHaveText('Your browser blocked the window')
  await expect(page.getByRole('button', { name: 'Connect GOG' })).toBeEnabled()
})

test('a no to the card of FKN is asked for once', async ({ page, context }) => {
  const { state, fillIn } = await openFkn(context)
  state.allows = false
  await page.goto('/library')
  const window = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await fillIn(await window, 'https://auth.gog.com/', 'https://www.gog.com/on_login_success')
  await expect(page.getByRole('button', { name: 'Sign in to GOG' })).toBeEnabled()
  expect(state.cards).toHaveLength(1)
})

test('a sign-out that FKN could not do is told, and the store stays connected', async ({ page, context }) => {
  await connect(page, context)
  await answerWith(context, "clearCookies: () => tell('clear'),", "clearCookies: async () => { throw Error('frame.clearCookies: the frame is gone') },")
  await page.goto('/settings')
  await disconnect(page).click()
  await expect(page.getByRole('status')).toHaveText('Could not sign out of GOG')
  await expect(disconnect(page)).toBeEnabled()
})

test('Disconnect asks nothing, and signs out also whoever said no to the card of FKN', async ({ page, context }) => {
  await connect(page, context)
  // The next day the yes is over, FKN still has the sign-in, and this time it is a no.
  const { state } = await openFkn(context)
  Object.assign(state, { isSignedIn: true, allows: false })
  await page.goto('/settings')
  await expect.poll(() => state.cards.length).toBe(1)
  await disconnect(page).click()
  await expect(disconnect(page)).toHaveCount(0)
  expect(state).toMatchObject({ isSignedIn: false, cards: { length: 1 } })
})

test('Disconnect signs out at FKN also when the extension came later', async ({ page, context }) => {
  const { state } = await connect(page, context)
  // By this mark the extension shows itself. Nothing answers here in its place.
  await page.addInitScript(() => document.addEventListener('readystatechange', () => { document.documentElement.dataset.fknExtension = 'true' }, { once: true }))
  await page.goto('/settings')
  await expect(page.getByText('Installed')).toBeVisible()
  expect(state.isSignedIn).toBe(true)
  await disconnect(page).click()
  await expect(disconnect(page)).toHaveCount(0)
  expect(state.isSignedIn).toBe(false)
})

test('the button for the extension waits for nothing else on the page', async ({ page, context }) => {
  await openFkn(context)
  await context.route('https://fkn.app/api', async route => {
    await new Promise(resolve => { setTimeout(resolve, 12_000) })
    await route.fallback().catch(() => {})
  })
  await page.goto('/settings', { waitUntil: 'commit' })
  await expect(page.getByRole('button', { name: 'Get the extension' })).toBeEnabled({ timeout: 6_000 })
})
