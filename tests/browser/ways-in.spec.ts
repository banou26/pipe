// How somebody without the extension gets into a store other than by its form, and what Pipe offers when the captcha there fails.
import type { BrowserContext, Page } from '@playwright/test'

import { devices, expect, test } from '@playwright/test'

import { lookFaster, openFkn } from './fkn.ts'
import { FAKE, REAL } from './ports.ts'
import { connectGog, openStores } from './stores.ts'

test.use({ baseURL: REAL })
test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const WAYS = ['Google', 'Steam', 'Discord', 'Xbox']
const INIT = /^https:\/\/external-accounts\.gog\.com\/login\/providers\/google\/init\?/
/** What there is to press, beside the button that closes the dialog. */
const choices = (page: Page) => page.getByRole('dialog').locator('button:not([aria-label]), a')
const owned = (page: Page) => page.locator('main').getByRole('link')

const begin = async (page: Page, context: BrowserContext) => {
  const { state } = await openFkn(context)
  await page.goto('/library')
  const connect = page.getByRole('button', { name: 'Connect GOG' })
  return { state, connect, dialog: page.getByRole('dialog', { name: 'Connect GOG' }) }
}

test('an account of another site leads into GOG by a tab of its own, and takes one card', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  await connect.click()
  await expect(dialog).toBeVisible()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  const beside = context.waitForEvent('page')
  await choices(page).getByText('Google').click()
  await expect(await beside).toHaveURL(INIT)
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Google')
  await expect.poll(() => state.processAsks.slice(0, 3)).toEqual(['POST /login_process/google', 'GET /login_process/1', 'GET /login_process/1'])
  expect(state).toMatchObject({ cards: [], asked: [], isSignedIn: false })
  expect(context.pages()).toHaveLength(2)

  Object.assign(state.processes[0]!, { token: 'a&b', hasAccount: true })
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
  await expect(dialog).toHaveCount(0)
  expect(state.cards).toEqual([{ isWindow: false, hosts: ['www.gog.com'] }])
  await expect.poll(() => state.kept).toEqual(['www.gog.com'])
  // No window of FKN was there, and nothing asks on.
  expect(context.pages()).toHaveLength(2)
  const asked = state.processAsks.length
  await page.waitForTimeout(2_500)
  expect(state.processAsks).toHaveLength(asked)
  expect(state.entered).toEqual(['a&b'])
})

test('a closed dialog asks no more, and the next press begins a sign-in of its own', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  await connect.click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.waitForTimeout(300)
  const asked = state.processAsks.length
  await page.waitForTimeout(2_500)
  expect(state.processAsks).toHaveLength(asked)

  await connect.click()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processAsks.at(-1)).toBe('GET /login_process/2')
})

test('where GOG answers too late for the press, a link leads to it', async ({ page, context }) => {
  // A tab that comes without a press is one that the browser says it has blocked.
  await page.addInitScript(() => addEventListener('click', ({ target, isTrusted }) => { if (target instanceof HTMLAnchorElement && !isTrusted) document.documentElement.dataset.pressed = target.href }, true))
  const { state, connect, dialog } = await begin(page, context)
  const held = Promise.withResolvers<void>()
  await context.route('https://fkn.app/relay', async route => {
    if (route.request().postDataJSON().method === 'POST') await held.promise
    return route.fallback()
  })
  await connect.click()
  await choices(page).getByText('Google').focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Open Google' })).toBeDisabled()
  // A press counts for 5 seconds, and whatever Playwright looks up in the page counts as one.
  await page.waitForTimeout(5_500)
  held.resolve()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  expect(context.pages()).toHaveLength(1)
  const beside = context.waitForEvent('page')
  // The pressed button is gone, and the keyboard goes on from its place.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(await beside).toHaveURL(INIT)
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Google')
  await expect(page.locator('html')).not.toHaveAttribute('data-pressed')
})

test('somebody whose other account GOG does not know is led to where GOG links it, without a card', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  await connect.click()
  await choices(page).getByText('Steam').click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  Object.assign(state.processes[0]!, { token: 'nobody' })
  await expect(dialog).toHaveCount(0)
  await expect(connect).toBeDisabled()
  const unknown = page.getByRole('dialog', { name: 'No GOG account with Steam' })
  await expect(unknown).toBeVisible({ timeout: 10_000 })
  await expect(choices(page)).toHaveText(['Connect Steam at GOG', ...WAYS, 'Email and password'])
  await expect(unknown.getByRole('link')).toHaveAttribute('href', 'https://www.gog.com/account/settings/security')
  expect(state).toMatchObject({ cards: [], kept: [], asked: [] })

  // It waits for them as long as they are at GOG, and then the same way leads in.
  await choices(page).getByText('Steam', { exact: true }).click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/2')
  Object.assign(state.processes[1]!, { token: 'ana', hasAccount: true })
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a sign-in that GOG does not begin, or waits for no longer, is told where it can begin anew', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  let isDown = true
  await context.route('https://fkn.app/relay', route => isDown && route.request().postDataJSON().method === 'POST' ? route.fulfill({ status: 500, json: {} }) : route.fallback())
  await connect.click()
  await choices(page).getByText('Xbox').click()
  await expect(page.getByRole('dialog', { name: 'No answer from GOG' })).toBeVisible()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])

  isDown = false
  await choices(page).getByText('Xbox').click()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  state.processes[0]!.isForgotten = true
  await expect(page.getByRole('dialog', { name: 'GOG stopped waiting' })).toBeVisible()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  await choices(page).getByText('Xbox').click()
  await expect.poll(() => state.processAsks.at(-1)).toBe('GET /login_process/2')
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
})

test("when GOG's captcha fails its window closes, and the ways around it stand in Pipe", async ({ page, context }) => {
  const { state } = await begin(page, context)
  state.captcha = 'asks'
  const window = context.waitForEvent('page')
  await connectGog(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.waitForTimeout(2_500)
  // The person may still be writing there.
  expect((await window).isClosed()).toBe(false)
  state.captcha = 'failed'
  await (await window).frames().find(frame => frame.url().startsWith('https://auth.gog.com/'))!.evaluate(() => location.reload())
  await expect(page.getByRole('dialog', { name: "GOG's captcha failed" })).toBeVisible()
  expect((await window).isClosed()).toBe(true)
  await expect(choices(page)).toHaveText(['Get the extension', 'Get FKN Desktop', ...WAYS])
  await expect(page.getByRole('link', { name: 'Get FKN Desktop' })).toHaveAttribute('href', 'https://www.fkn.app/desktop/')

  state.captcha = undefined
  await choices(page).getByText('Discord').click()
  await expect(page.getByRole('dialog', { name: 'Connect GOG' }).getByRole('status')).toHaveText('Waiting for Discord')
  await expect.poll(() => state.processes).toHaveLength(1)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
})

test('a store with no other way in offers what works there when its captcha fails', async ({ page, context }) => {
  const { state } = await begin(page, context)
  state.captcha = 'asks'
  await lookFaster(page)
  await page.reload()
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  await expect(page.getByRole('dialog', { name: "itch.io's captcha failed" })).toBeVisible()
  await expect(choices(page)).toHaveText(['Get the extension', 'Get FKN Desktop'])
  await expect(page.getByText('Sign in with')).toHaveCount(0)
})

test.describe('with the extension to come', () => {
  test.use({ baseURL: FAKE })

  test('the dialog is gone before the card for the extension comes, and then GOG opens at the first press', async ({ page }) => {
    await openStores(page, { library: [1] })
    await page.addInitScript(() => localStorage.setItem('fake.captcha', 'yes'))
    await page.goto('/library')
    await connectGog(page)
    await page.getByRole('button', { name: 'Get the extension' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.extension'))).toBe('yes')
    await page.evaluate(() => localStorage.removeItem('fake.captcha'))
    await page.getByRole('button', { name: 'Connect GOG' }).click()
    await expect(owned(page)).toHaveText([/Moon Garden/])
  })
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...iPhone } = devices['iPhone 15']
  test.use({ ...iPhone, viewport: { width: 320, height: 568 } })

  test('the ways around a captcha are those that need no extension, and the words of all have room', async ({ page, context }) => {
    const { state, connect, dialog } = await begin(page, context)
    const cutOff = () => page.getByRole('dialog').locator('h2, h3, button, a').evaluateAll(parts => parts.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ textContent }) => textContent))
    await connect.click()
    await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
    expect(await cutOff()).toEqual([])
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    state.captcha = 'failed'
    await connectGog(page)
    await expect(page.getByRole('dialog', { name: "GOG's captcha failed" })).toBeVisible()
    await expect(choices(page)).toHaveText(WAYS)
    expect(await cutOff()).toEqual([])
  })
})
