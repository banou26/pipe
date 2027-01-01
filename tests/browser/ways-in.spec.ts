// How somebody without the extension gets into a store other than by its form, and what Pipe offers when the captcha there fails.
import type { BrowserContext, Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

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
/** The words in the dialog that have no room. */
const cutOff = (page: Page) => page.getByRole('dialog').locator('h2, h3, button, a').evaluateAll(parts => parts.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ textContent }) => textContent))
/** Counts the frames in which no dialog is open, from the next one on. */
const countGaps = (page: Page) => page.evaluate(() => {
  const counted = Object.assign(window, { gaps: 0 })
  const look = () => {
    if (!document.querySelector('dialog[open]')) counted.gaps++
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})
const gapsIn = (page: Page) => page.evaluate(() => (window as unknown as { gaps: number }).gaps)
/** GOG's answer to the token waits until it is let go. */
const holdToken = async (context: BrowserContext) => {
  const held = Promise.withResolvers<void>()
  await context.route(/\/on_login_success_external\?/, async route => {
    await held.promise
    return route.fallback()
  })
  return held.resolve
}
/** Three minutes pass for the worker, which asks GOG. */
const wait3Minutes = (page: Page) => Promise.all(page.workers().map(worker => worker.evaluate(() => {
  const now = Date.now.bind(Date)
  Date.now = () => now() + 181_000
})))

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
  await expect(dialog.getByRole('status')).toHaveText('Waiting for GOG')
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
  // Pipe waits ten seconds for somebody to come home from GOG.
  await page.addInitScript(() => {
    const later = setTimeout
    Object.assign(window, { setTimeout: (run: () => void, ms?: number, ...args: unknown[]) => later(run, ms === 10_000 ? 2_000 : ms, ...args) })
  })
  const { state, connect, dialog } = await begin(page, context)
  await connect.click()
  await choices(page).getByText('Steam').click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  await countGaps(page)
  Object.assign(state.processes[0]!, { token: 'nobody' })
  await expect(dialog.getByRole('status')).toHaveText('Waiting for GOG')
  const unknown = page.getByRole('dialog', { name: 'No GOG account with Steam' })
  await expect(unknown).toBeVisible({ timeout: 15_000 })
  expect(await gapsIn(page)).toBe(0)
  await expect(choices(page)).toHaveText(['Connect Steam at GOG', ...WAYS, 'Email and password'])
  await expect(unknown.getByRole('link')).toHaveAttribute('href', 'https://www.gog.com/account/settings/security')
  // The longest title, on the smallest phone.
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await cutOff(page)).toEqual([])
  await expect(page.getByRole('button', { name: 'Close' })).toHaveCSS('width', '44px')
  expect(state).toMatchObject({ cards: [], kept: [], asked: [] })

  // It waits for them as long as they are at GOG, and then the same way leads in.
  await choices(page).getByText('Steam', { exact: true }).click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/2')
  Object.assign(state.processes[1]!, { token: 'ana', hasAccount: true })
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('somebody whom GOG has signed out since is told of an account that it does not know, too', async ({ page, context }) => {
  const { state, connect } = await begin(page, context)
  await connect.click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(1)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
  state.isSignedIn = false
  await page.reload()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await choices(page).getByText('Steam').click()
  await expect.poll(() => state.processes).toHaveLength(2)
  Object.assign(state.processes[1]!, { token: 'nobody' })
  await expect(page.getByRole('dialog', { name: 'No GOG account with Steam' })).toBeVisible({ timeout: 15_000 })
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
  await countGaps(page)
  await wait3Minutes(page)
  const over = page.getByRole('dialog', { name: 'GOG stopped waiting' })
  await expect(over).toBeVisible()
  // A screen reader tells of what changes there.
  await expect(over.getByRole('heading', { level: 2 })).toHaveAttribute('aria-live', 'polite')
  expect(await gapsIn(page)).toBe(0)
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  await choices(page).getByText('Xbox').click()
  await expect.poll(() => state.processAsks.at(-1)).toBe('GET /login_process/2')
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
  // That one is going well.
  await dialog.getByRole('button', { name: 'Back' }).click()
  await expect(dialog).toBeVisible()
})

test('how a way ended is told until the next one begins', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  const script = readFileSync(new URL('../fakes/fkn.app/frame.js', import.meta.url), 'utf8')
  const withoutPages = script.replace('goto: load,', "goto: async () => { throw Error('frame.goto: the site did not answer') },")
  expect(withoutPages).not.toBe(script)
  await context.route('https://fkn.app/frame.js', route => route.fulfill({ contentType: 'text/javascript', body: withoutPages }))
  await connect.click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(1)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(page.getByRole('dialog', { name: 'No answer from GOG' })).toBeVisible()
  await choices(page).getByText('Xbox').click()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
  await dialog.getByRole('button', { name: 'Back' }).click()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  await expect(dialog).toBeVisible()
})

test('by keyboard a second Enter ends nothing, and Escape leads back to the button that was pressed', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  const enterTwice = async () => {
    await page.keyboard.press('Enter')
    await page.waitForTimeout(120)
    await page.keyboard.press('Enter')
  }
  await connect.press('Enter')
  await choices(page).getByText('Google').focus()
  await enterTwice()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Google')
  await dialog.getByRole('button', { name: 'Back' }).focus()
  await enterTwice()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  expect(state.processes).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(connect).toBeFocused()
})

test('only its own buttons and Escape end the waiting, and one leads back', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const { state, connect, dialog } = await begin(page, context)
  await connect.click()
  await choices(page).getByText('Xbox').click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  await page.mouse.click(5, 790)
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
  expect(state.processes).toHaveLength(1)

  await dialog.getByRole('button', { name: 'Back' }).click()
  await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
  await page.waitForTimeout(300)
  const asked = state.processAsks.length
  await page.waitForTimeout(2_500)
  expect(state.processAsks).toHaveLength(asked)
})

for (const [width, height] of [[1280, 720], [390, 800], [360, 740]] as const) {
  test(`the second press of a double click does nothing at what came up under it, ${width} wide`, async ({ page, context }) => {
    await page.setViewportSize({ width, height })
    const { state, dialog } = await begin(page, context)
    const back = dialog.getByRole('button', { name: 'Back' })
    await page.goto('/settings')
    await page.getByRole('listitem').filter({ hasText: 'GOG' }).getByRole('button', { name: 'Connect' }).dblclick()
    await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
    // Under the lower part of this one comes the link to open it again, for whoever is slow with the second press, and under the last one Back.
    await choices(page).getByText('Steam').click({ position: { x: 20, y: 38 } })
    await expect(dialog.getByRole('link', { name: 'Open Steam' })).toBeVisible()
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
    await back.dblclick()
    await page.waitForTimeout(500)
    await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
    await choices(page).getByText('Xbox').dblclick()
    await expect.poll(() => state.processAsks).toContain('GET /login_process/2')
    await expect(dialog.getByRole('status')).toHaveText('Waiting for Xbox')
    // Each of the two came up once, and nothing else did.
    expect(state.processes).toMatchObject([{ provider: 'steam' }, { provider: 'xbox' }])
    expect(context.pages()).toHaveLength(3)
  })
}

test('whoever closes the dialog while GOG lets them in gets in, and no second one stands over the card of FKN', async ({ page, context }) => {
  const { state, connect, dialog } = await begin(page, context)
  const letGo = await holdToken(context)
  await connect.click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(1)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(dialog.getByRole('status')).toHaveText('Waiting for GOG')
  await page.keyboard.press('Escape')
  // Out of the document too, which comes a moment after it is closed.
  await expect(page.locator('dialog')).toHaveCount(0)
  await page.waitForTimeout(800)
  await connect.click({ force: true })
  await page.waitForTimeout(300)
  expect(await page.locator('dialog').count()).toBe(0)
  letGo()
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/], { timeout: 12_000 })
})

test('a window that is left behind takes nothing from whoever came in another way', async ({ page, context }) => {
  await lookFaster(page)
  const { state } = await begin(page, context)
  state.captcha = 'asks'
  const window = context.waitForEvent('page')
  await connectGog(page)
  await expect.poll(async () => (await window).frames().some(frame => frame.url().startsWith('https://auth.gog.com/'))).toBe(true)
  await page.waitForTimeout(1_500)
  state.captcha = undefined
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('listitem').filter({ hasText: 'GOG' }).getByRole('button', { name: 'Connect' }).click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(1)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 12_000 })
  await (await window).close()
  await page.waitForTimeout(1_000)
  expect(state.isSignedIn).toBe(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

/** The form of GOG stands in a window of FKN, and somebody goes to Settings to come in with Google. */
const leaveWindow = async (page: Page, context: BrowserContext) => {
  await lookFaster(page)
  const { state, dialog } = await begin(page, context)
  const window = context.waitForEvent('page')
  await connectGog(page)
  await expect.poll(async () => (await window).frames().some(frame => frame.url().startsWith('https://auth.gog.com/'))).toBe(true)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('listitem').filter({ hasText: 'GOG' }).getByRole('button', { name: 'Connect' }).click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(1)
  return { state, dialog, window: await window, disconnect: page.getByRole('button', { name: 'Disconnect' }) }
}

test('a window that closes while GOG lets somebody in another way takes no cookies from them', async ({ page, context }) => {
  const { state, dialog, window, disconnect } = await leaveWindow(page, context)
  const letGo = await holdToken(context)
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect(dialog.getByRole('status')).toHaveText('Waiting for GOG')
  await window.close()
  await page.waitForTimeout(1_000)
  letGo()
  await expect(disconnect).toBeVisible({ timeout: 12_000 })
  expect(state.isSignedIn).toBe(true)
})

test('a window that closes while somebody reads the card of FKN leaves the card, and their yes counts', async ({ page, context }) => {
  const { state, window, disconnect } = await leaveWindow(page, context)
  state.isReading = true
  Object.assign(state.processes[0]!, { token: 'ana', hasAccount: true })
  await expect.poll(() => state.cards).toHaveLength(1)
  await window.close()
  await page.waitForTimeout(1_000)
  await expect(page.getByText('No answer')).toHaveCount(0)
  state.isReading = false
  await expect(disconnect).toBeVisible()
  await expect.poll(() => state.kept).toEqual(['www.gog.com'])
  expect(state.isSignedIn).toBe(true)
})

test('a window that closes after the store was connected in another tab signs nobody out', async ({ page, context }) => {
  const { state, window } = await leaveWindow(page, context)
  await page.keyboard.press('Escape')
  const other = await context.newPage()
  await other.goto('/settings')
  await other.getByRole('listitem').filter({ hasText: 'GOG' }).getByRole('button', { name: 'Connect' }).click()
  await choices(other).getByText('Google').click()
  await expect.poll(() => state.processes).toHaveLength(2)
  Object.assign(state.processes[1]!, { token: 'ana', hasAccount: true })
  await expect(other.getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 12_000 })
  await window.close()
  await page.waitForTimeout(1_000)
  expect(state.isSignedIn).toBe(true)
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
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Connect itch.io' })).toBeFocused()
})

test('a captcha that fails while somebody is elsewhere in Pipe is told there', async ({ page, context }) => {
  const { state } = await begin(page, context)
  state.captcha = 'asks'
  await lookFaster(page)
  await page.reload()
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: "itch.io's captcha failed" })).toBeVisible()
})

test('a captcha that fails at one store ends no waiting for another', async ({ page, context }) => {
  await lookFaster(page)
  const { state, connect, dialog } = await begin(page, context)
  const window = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  const form = () => window.then(window => window.frames().find(frame => frame.url().startsWith('https://itch.io/login')))
  await expect.poll(async () => Boolean(await form())).toBe(true)
  await connect.click()
  await choices(page).getByText('Google').click()
  await expect.poll(() => state.processAsks).toContain('GET /login_process/1')
  state.captcha = 'asks'
  await (await form())!.evaluate(() => location.reload())
  await expect(page.getByText("itch.io's captcha failed")).toBeVisible()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for Google')
})

test('a captcha that passed stands in nobody\'s way', async ({ page, context }) => {
  await lookFaster(page)
  const { state } = await begin(page, context)
  state.captcha = 'passed'
  const gog = context.waitForEvent('page')
  await connectGog(page)
  await expect.poll(async () => (await gog).frames().some(frame => frame.url().startsWith('https://auth.gog.com/'))).toBe(true)
  await page.waitForTimeout(2_000)
  await (await gog).close()
  await expect(page.getByRole('button', { name: 'Connect GOG' })).toBeEnabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const itch = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  await page.waitForTimeout(3_500)
  expect((await itch).isClosed()).toBe(false)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test.describe('with the extension to come', () => {
  test.use({ baseURL: FAKE })

  test('the window of Join closes before the card for the extension comes', async ({ page }) => {
    await openStores(page)
    await page.goto('/game/gog:2')
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Join with' }).click()
    await page.getByRole('dialog', { name: 'Join with' }).getByRole('button', { name: 'Get the extension' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.extension'))).toBe('yes')
  })

  test('a captcha that fails over the window of Join closes both before that card comes', async ({ page }) => {
    await openStores(page)
    await page.addInitScript(() => localStorage.setItem('fake.captcha', '2500'))
    await page.goto('/library')
    await page.getByRole('button', { name: 'Connect itch.io' }).click()
    await page.getByRole('link', { name: 'Browse' }).click()
    await page.locator('main').getByRole('link', { name: 'Moon Garden' }).first().click()
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Join with' }).click()
    await page.getByRole('dialog', { name: "itch.io's captcha failed" }).getByRole('button', { name: 'Get the extension' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.extension'))).toBe('yes')
  })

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

test.describe('with two tabs of Pipe', () => {
  test.use({ baseURL: FAKE })

  test('the dialog waits on while the library behind it loads anew', async ({ page, context }) => {
    await openStores(page, { library: [1, 100], steam: [9001] })
    let answer: object = { status: 'in_progress' }
    await page.route(({ pathname, search }) => pathname === '/relay' && decodeURIComponent(search).startsWith('?https://login.gog.com/login_process/'), route =>
      route.fulfill({ json: route.request().method() === 'POST' ? { process_id: '1', process_init_url: 'https://external-accounts.gog.com/login/providers/google/init' } : answer }))
    await context.route('https://external-accounts.gog.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Google</title>' }))
    await page.goto('/library')
    const connect = page.getByRole('button', { name: 'Connect GOG' })
    await connect.evaluate(button => { button.id = 'pressed' })
    await connect.click()
    await choices(page).getByText('Google').click()
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Open Google' })).toBeVisible()
    const other = await context.newPage()
    await openStores(other, { library: [1, 100], steam: [9001] })
    await other.goto('/settings')
    await other.getByRole('listitem').filter({ hasText: 'Steam' }).getByRole('button', { name: 'Connect' }).click()
    await expect(other.getByRole('button', { name: 'Disconnect' })).toBeVisible()
    await expect(page.locator('#pressed')).toHaveCount(0)
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Waiting for Google')
    answer = { status: 'finished', login_token: 'ana' }
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(other.getByRole('button', { name: 'Disconnect' })).toHaveCount(2)
  })
})

test.describe('on a Mac', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' })

  test('FKN Desktop is not offered, since there is none', async ({ page, context }) => {
    const { state } = await begin(page, context)
    state.captcha = 'failed'
    await connectGog(page)
    await expect(page.getByRole('dialog', { name: "GOG's captcha failed" })).toBeVisible()
    await expect(choices(page)).toHaveText(['Get the extension', ...WAYS])
  })
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...iPhone } = devices['iPhone 15']
  test.use({ ...iPhone, viewport: { width: 320, height: 568 } })

  test('the ways around a captcha are those that need no extension, and the words of all have room', async ({ page, context }) => {
    const { state, connect, dialog } = await begin(page, context)
    await connect.click()
    await expect(choices(page)).toHaveText([...WAYS, 'Email and password'])
    expect(await cutOff(page)).toEqual([])
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    state.captcha = 'failed'
    await connectGog(page)
    await expect(page.getByRole('dialog', { name: "GOG's captcha failed" })).toBeVisible()
    await expect(choices(page)).toHaveText(WAYS)
    expect(await cutOff(page)).toEqual([])
  })
})
