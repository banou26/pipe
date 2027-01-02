// What a person sees of a sign-in or a sign-out that does not work, or not at once.
import type { BrowserContext, Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { lookFaster, openFkn } from './fkn.ts'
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

test('of two windows of one store the second can close, and whoever came in by the first stays', async ({ page, context }) => {
  await lookFaster(page)
  const { state, fillIn } = await openFkn(context)
  await page.goto('/library')
  const first = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect Steam' }).click()
  await (await first).waitForLoadState()
  await page.getByRole('link', { name: 'Settings' }).click()
  const second = context.waitForEvent('page')
  await page.getByRole('listitem').filter({ hasText: 'Steam' }).getByRole('button', { name: 'Connect' }).click()
  // Its form too has to be there first, or the second window would be signed in as well.
  await expect.poll(async () => (await second).frames().some(frame => frame.url().startsWith('https://store.steampowered.com/login/'))).toBe(true)
  await fillIn(await first, 'https://store.steampowered.com/login/', 'https://store.steampowered.com/')
  await expect(disconnect(page)).toBeVisible({ timeout: 12_000 })
  await (await second).close()
  await page.waitForTimeout(3_500)
  expect(state.jar).toEqual(['steampowered.com'])
})

test('a window that the browser does not open is told, and signs nobody out', async ({ page, context }) => {
  const { state } = await openFkn(context)
  await page.addInitScript(() => { window.open = () => null })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('status')).toHaveText('Your browser blocked the window')
  await expect(page.getByRole('button', { name: 'Connect GOG' })).toBeEnabled()
  expect(state.clears).toBe(0)
})

test('a sign-out that FKN could not do is told, and the store stays connected', async ({ page, context }) => {
  await connect(page, context)
  await answerWith(context, "clearCookies: () => tell('clear', { domains: query.get('domains').split(',') }),", "clearCookies: async () => { throw Error('frame.clearCookies: the frame is gone') },")
  await page.goto('/settings')
  await disconnect(page).click()
  await expect(page.getByRole('status')).toHaveText('Could not sign out of GOG')
  await expect(disconnect(page)).toBeEnabled()
})

/** A tab in which Steam is just letting somebody in again, and does not before `answer`. */
const startRenewal = async (page: Page, context: BrowserContext) => {
  const { state } = await openFkn(context)
  const nextDay = Promise.withResolvers<void>()
  Object.assign(state, { jar: ['steampowered.com'], isDayOver: true, nextDay: nextDay.promise })
  await page.goto('/privacy')
  await page.evaluate(() => localStorage.setItem('pipe.choices', '{"version":1,"choices":{"link steam":{"on":true,"at":1}}}'))
  await page.goto('/settings')
  await expect.poll(() => state.asked).toContain('store.steampowered.com/login/settoken')
  return { state, answer: nextDay.resolve }
}

test('Disconnect ends what the store is still asked in this tab, and a late answer lets nobody in', async ({ page, context }) => {
  const { state, answer } = await startRenewal(page, context)
  await disconnect(page).click()
  await expect(disconnect(page)).toHaveCount(0)
  answer()
  await page.waitForTimeout(500)
  expect(state).toMatchObject({ jar: [], clears: 1 })
})

test('a store that is disconnected in another tab is asked nothing more in this one, and a late answer lets nobody in', async ({ page, context }) => {
  const { state, answer } = await startRenewal(page, context)
  const other = await context.newPage()
  await other.goto('/privacy')
  await other.evaluate(() => localStorage.setItem('pipe.choices', '{"version":1,"choices":{"link steam":{"on":false,"at":2}}}'))
  await expect(page.getByRole('button', { name: 'Connect Steam' })).toBeVisible()
  answer()
  await page.waitForTimeout(500)
  expect(state.isDayOver).toBe(true)
})

test('Disconnect waits for another tab in which Steam is just letting somebody in again, and then nobody is', async ({ page, context }) => {
  const { state, answer } = await startRenewal(page, context)
  const other = await context.newPage()
  await other.goto('/settings')
  await disconnect(other).click()
  await other.waitForTimeout(1_000)
  expect(state.clears).toBe(0)
  answer()
  await expect(disconnect(other)).toHaveCount(0)
  expect(state).toMatchObject({ jar: [], clears: 1 })
})

test('Disconnect asks nothing, and signs out also whoever said no to the card of FKN', async ({ page, context }) => {
  await connect(page, context)
  // The next day the yes is over, FKN still has the sign-in, and this time it is a no.
  const { state } = await openFkn(context)
  Object.assign(state, { jar: ['gog.com'], allows: false })
  await page.goto('/settings')
  await expect.poll(() => state.cards.length).toBe(1)
  await disconnect(page).click()
  await expect(disconnect(page)).toHaveCount(0)
  expect(state).toMatchObject({ jar: [], cards: { length: 1 } })
})

test('Disconnect signs out at FKN also when the extension came later', async ({ page, context }) => {
  const { state } = await connect(page, context)
  // By this mark the extension shows itself. Nothing answers here in its place.
  await page.addInitScript(() => document.addEventListener('readystatechange', () => { document.documentElement.dataset.fknExtension = 'true' }, { once: true }))
  await page.goto('/settings')
  await expect(page.getByText('Installed')).toBeVisible()
  expect(state.jar).toEqual(['gog.com'])
  // A renewal waits for an answer to FKN's card there, and nobody has to wait for that.
  await page.evaluate(() => { void navigator.locks.request('pipe.renew gog', () => new Promise(() => {})) })
  await disconnect(page).click()
  await expect(disconnect(page)).toHaveCount(0)
  expect(state.jar).toEqual([])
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
