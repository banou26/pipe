// How somebody without the extension gets into a store, what Pipe offers where a captcha does not pass, and what a sign-out takes along.
import type { BrowserContext, Page } from '@playwright/test'

import { devices, expect, test } from '@playwright/test'

import { lookFaster, openFkn } from './fkn.ts'
import { FAKE, REAL } from './ports.ts'
import { openStores } from './stores.ts'

test.use({ baseURL: REAL })
test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const FORMS = { 'GOG': 'https://auth.gog.com/', 'Steam': 'https://store.steampowered.com/login/', 'itch.io': 'https://itch.io/login' }
/** What there is to press, beside the button that closes the dialog. */
const choices = (page: Page) => page.getByRole('dialog').locator('button:not([aria-label]), a')
const owned = (page: Page) => page.locator('main').getByRole('link')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** The words in the dialog that have no room. */
const cutOff = (page: Page) => page.getByRole('dialog').locator('h2, button, a').evaluateAll(parts => parts.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ textContent }) => textContent))

const begin = async (page: Page, context: BrowserContext) => {
  await lookFaster(page)
  const fkn = await openFkn(context)
  await page.goto('/library')
  /** Presses once, and has the window with the form of the store then. */
  const connect = async (store: keyof typeof FORMS, tab = page, does = 'Connect') => {
    const window = context.waitForEvent('page')
    await button(tab, `${does} ${store}`).click()
    await fkn.pageIn(await window, FORMS[store])
    return window
  }
  return {
    ...fkn,
    connect,
    /** The same at GOG, and then long enough at its captcha for Pipe to close the window of another store. */
    waitAtGog: async (does?: string) => {
      const window = await connect('GOG', page, does)
      await page.waitForTimeout(1_000)
      return window
    },
  }
}

test("one press opens GOG's own page with its form and its four buttons, a second one nothing, and one of those leads in with one card", async ({ page, context }) => {
  const { state, goBy } = await begin(page, context)
  const window = context.waitForEvent('page')
  await button(page, 'Connect GOG').click()
  // As that of somebody who is quick.
  await button(page, 'Connect GOG').click({ force: true })
  const gog = (await window).frameLocator('iframe')
  await expect(gog.locator('[type=password]')).toBeVisible()
  // Time enough for Pipe to change something there.
  await page.waitForTimeout(500)
  for (const way of ['Google', 'Steam', 'Discord', 'Xbox']) await expect(gog.getByText(way)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(context.pages()).toHaveLength(2)

  await goBy(await window, 'Google')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(context.pages()).toHaveLength(1)
  expect(state.cards).toEqual([{ isWindow: false, hosts: ['www.gog.com'] }])
  await expect.poll(() => state.kept).toEqual(['www.gog.com'])
})

test("GOG's window stays however long its captcha does not pass, and whoever closes it is offered what helps", async ({ page, context }) => {
  const { waitAtGog } = await begin(page, context)
  const window = await waitAtGog()
  await page.waitForTimeout(1_000)
  expect(window.isClosed()).toBe(false)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await window.close()
  await expect(page.getByRole('dialog', { name: "GOG's captcha did not pass" })).toBeVisible()
  await expect(choices(page)).toHaveText(['Get the extension', 'Get FKN Desktop'])
  await expect(page.getByRole('link', { name: 'Get FKN Desktop' })).toHaveAttribute('href', 'https://www.fkn.app/desktop/')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Connect GOG')).toBeFocused()
})

test("whoever comes in by one of GOG's four buttons after a while at its captcha is told nothing of that", async ({ page, context }) => {
  const { waitAtGog, goBy } = await begin(page, context)
  await goBy(await waitAtGog(), 'Discord')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('somebody whom GOG has signed out since is told of its captcha too', async ({ page, context }) => {
  const { state, connect, waitAtGog, goBy } = await begin(page, context)
  await goBy(await connect('GOG'), 'Xbox')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  state.jar = []
  await page.reload()
  await (await waitAtGog('Sign in')).close()
  await expect(page.getByRole('dialog', { name: "GOG's captcha did not pass" })).toBeVisible()
})

test("a captcha that passed stands in nobody's way", async ({ page, context }) => {
  const { state, connect, waitAtGog } = await begin(page, context)
  state.captcha = 'passed'
  await (await waitAtGog()).close()
  await expect(button(page, 'Connect GOG')).not.toHaveAttribute('aria-disabled', 'true')
  const itch = await connect('itch.io')
  await page.waitForTimeout(2_500)
  expect(itch.isClosed()).toBe(false)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a store with no other way in closes its window after a while at its captcha, and what works there is offered', async ({ page, context }) => {
  const { state, connect } = await begin(page, context)
  state.captcha = 'asks'
  const window = await connect('itch.io')
  await expect(page.getByRole('dialog', { name: "itch.io's captcha did not pass" })).toBeVisible()
  expect(window.isClosed()).toBe(true)
  await expect(choices(page)).toHaveText(['Get the extension', 'Get FKN Desktop'])
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await cutOff(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(button(page, 'Connect itch.io')).toBeFocused()
})

test('a captcha that does not pass while somebody is elsewhere in Pipe is told there', async ({ page, context }) => {
  const { state, connect, pageIn } = await begin(page, context)
  const window = await connect('itch.io')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  state.captcha = 'asks'
  await (await pageIn(window, FORMS['itch.io'])).evaluate(() => location.reload())
  await expect(page.getByRole('dialog', { name: "itch.io's captcha did not pass" })).toBeVisible()
})

test('a captcha that does not pass at one store ends nothing at another', async ({ page, context }) => {
  const { state, connect, pageIn, goBy } = await begin(page, context)
  const itch = await connect('itch.io')
  const gog = await connect('GOG')
  state.captcha = 'asks'
  await (await pageIn(itch, FORMS['itch.io'])).evaluate(() => location.reload())
  await expect(page.getByRole('dialog', { name: "itch.io's captcha did not pass" })).toBeVisible()
  await goBy(gog, 'Google')
  await expect.poll(() => gog.isClosed()).toBe(true)
  // The card of FKN stands under it.
  await page.keyboard.press('Escape')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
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

  test('a captcha that is told over the window of Join closes both before that card comes', async ({ page }) => {
    await openStores(page)
    await page.addInitScript(() => localStorage.setItem('fake.captcha', '2500'))
    await page.goto('/library')
    await button(page, 'Connect itch.io').click()
    await page.getByRole('link', { name: 'Browse' }).click()
    await page.locator('main').getByRole('link', { name: 'Moon Garden' }).first().click()
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Join with' }).click()
    await page.getByRole('dialog', { name: "itch.io's captcha did not pass" }).getByRole('button', { name: 'Get the extension' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.extension'))).toBe('yes')
  })

  test('the dialog is gone before the card for the extension comes, and then GOG opens at the first press', async ({ page }) => {
    await openStores(page, { library: [1] })
    await page.addInitScript(() => localStorage.setItem('fake.captcha', 'yes'))
    await page.goto('/library')
    await button(page, 'Connect GOG').click()
    await button(page, 'Get the extension').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.extension'))).toBe('yes')
    await page.evaluate(() => localStorage.removeItem('fake.captcha'))
    await button(page, 'Connect GOG').click()
    await expect(owned(page)).toHaveText([/Moon Garden/])
  })

  test('it is offered to nobody who got it while the window of the store stood', async ({ page }) => {
    await openStores(page)
    await page.addInitScript(() => localStorage.setItem('fake.captcha', '1000'))
    await page.goto('/library')
    await button(page, 'Connect GOG').click()
    await page.evaluate(() => localStorage.setItem('fake.extension', 'yes'))
    await expect(page.getByRole('status')).toHaveText("GOG's captcha did not pass")
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

test('the dialog comes where the button that was pressed is gone, and stays while the library behind it loads anew', async ({ page, context }) => {
  const { connect, waitAtGog, fillIn } = await begin(page, context)
  await button(page, 'Connect GOG').evaluate(pressed => { pressed.id = 'pressed' })
  const window = await waitAtGog()
  const other = await context.newPage()
  await other.goto('/settings')
  await fillIn(await connect('Steam', other), FORMS.Steam, 'https://store.steampowered.com/')
  await expect(owned(page)).toHaveText([/Lanterns/, /Moon Garden/])
  await expect(page.locator('#pressed')).toHaveCount(0)
  await window.close()
  const dialog = page.getByRole('dialog', { name: "GOG's captcha did not pass" })
  await expect(dialog).toBeVisible()
  await button(other, 'Disconnect Steam').click()
  await expect(page.getByText('No games')).toBeVisible()
  await expect(dialog).toBeVisible()
})

test.describe('on a Mac', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' })

  test('FKN Desktop is not offered, since there is none', async ({ page, context }) => {
    const { waitAtGog } = await begin(page, context)
    await (await waitAtGog()).close()
    await expect(page.getByRole('dialog', { name: "GOG's captcha did not pass" })).toBeVisible()
    await expect(choices(page)).toHaveText(['Get the extension'])
  })
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...iPhone } = devices['iPhone 15']
  test.use({ ...iPhone, viewport: { width: 320, height: 568 } })

  test('a captcha that did not pass is told without a dialog, since nothing helps there', async ({ page, context }) => {
    const { waitAtGog } = await begin(page, context)
    await (await waitAtGog()).close()
    await expect(page.getByRole('status')).toHaveText("GOG's captcha did not pass")
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

/** GOG's window is left open at its captcha, and somebody goes on in Settings. */
const leaveWindow = async (page: Page, context: BrowserContext) => {
  const fkn = await begin(page, context)
  const left = await fkn.waitAtGog()
  await page.getByRole('link', { name: 'Settings' }).click()
  return { ...fkn, left }
}

for (const where of ['this tab', 'another tab']) {
  test(`a window left behind signs nobody out once somebody came in by one of ${where}`, async ({ page, context }) => {
    const { state, left, connect, goBy } = await leaveWindow(page, context)
    const tab = where === 'this tab' ? page : await context.newPage()
    if (tab !== page) await tab.goto('/settings')
    await goBy(await connect('GOG', tab), 'Google')
    await expect(button(page, 'Disconnect GOG')).toBeVisible()
    await left.close()
    await page.waitForTimeout(1_000)
    // This tab knows that there is a newer one.
    if (tab === page) await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(state.jar).toEqual(['gog.com', 'google.com', 'youtube.com'])
  })
}

test('a window that closes while GOG lets somebody in by another one takes no cookies from them', async ({ page, context }) => {
  const { state, left, connect, goBy } = await leaveWindow(page, context)
  const held = Promise.withResolvers<void>()
  await context.route('https://www.gog.com/on_login_success', async route => {
    await held.promise
    return route.fallback()
  })
  await goBy(await connect('GOG'), 'Google')
  await expect.poll(() => state.jar).toContain('gog.com')
  await left.close()
  await page.waitForTimeout(1_000)
  held.resolve()
  await expect(button(page, 'Disconnect GOG')).toBeVisible()
  expect(state.jar).toEqual(['gog.com', 'google.com', 'youtube.com'])
})

test('a window that closes while somebody reads the card of FKN leaves the card, and their yes counts', async ({ page, context }) => {
  const { state, left, connect, goBy } = await leaveWindow(page, context)
  state.isReading = true
  await goBy(await connect('GOG'), 'Google')
  await expect.poll(() => state.cards).toHaveLength(1)
  await left.close()
  await page.waitForTimeout(1_000)
  await expect(page.getByText('No answer')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  state.isReading = false
  await expect(button(page, 'Disconnect GOG')).toBeVisible()
  await expect.poll(() => state.kept).toEqual(['www.gog.com'])
  expect(state.jar).toEqual(['gog.com', 'google.com', 'youtube.com'])
})

test('a sign-out at GOG goes on to the sites of its buttons, but not to a Steam that is connected', async ({ page, context }) => {
  const { state, connect, goBy, fillIn } = await begin(page, context)
  await page.getByRole('link', { name: 'Settings' }).click()
  await goBy(await connect('GOG'), 'Steam')
  await button(page, 'Disconnect GOG').click()
  await expect(button(page, 'Connect GOG')).toBeVisible()
  expect(state.jar).toEqual([])

  await fillIn(await connect('Steam'), FORMS.Steam, 'https://store.steampowered.com/')
  await expect(button(page, 'Disconnect Steam')).toBeVisible()
  await goBy(await connect('GOG'), 'Discord')
  await button(page, 'Disconnect GOG').click()
  await expect(button(page, 'Connect GOG')).toBeVisible()
  expect(state.jar).toEqual(['steampowered.com'])
  // And where they went to a site, but not on into GOG.
  state.jar.push('google.com')
  await (await connect('GOG')).close()
  await expect.poll(() => state.jar).toEqual(['steampowered.com'])
})

test('a window of GOG that closes takes no cookies from a sign-in at Steam that goes on in another tab', async ({ page, context }) => {
  const { state, connect, fillIn } = await begin(page, context)
  const gog = await connect('GOG')
  const other = await context.newPage()
  await other.goto('/settings')
  // They are in, and still read the card of FKN.
  state.isReading = true
  await fillIn(await connect('Steam', other), FORMS.Steam, 'https://store.steampowered.com/')
  await expect.poll(() => state.cards).toHaveLength(1)
  state.jar.push('google.com')
  await gog.close()
  await expect.poll(() => state.jar).toEqual(['steampowered.com'])
  state.isReading = false
  await expect(button(other, 'Disconnect Steam')).toBeVisible()
})

test('a sign-in whose page goes in the middle of it leaves nobody signed in, and the next start takes that away', async ({ page, context }) => {
  const { state, connect, goBy } = await begin(page, context)
  // They are in, and load the page anew instead of reading the card of FKN.
  state.isReading = true
  await goBy(await connect('GOG'), 'Google')
  await expect.poll(() => state.cards).toHaveLength(1)
  state.isReading = false
  await page.reload()
  await expect.poll(() => state.jar).toEqual([])
  await expect(button(page, 'Connect GOG')).toBeVisible()
  // Once, and nobody who is connected.
  await page.reload()
  await goBy(await connect('GOG'), 'Google')
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  await page.reload()
  await expect(owned(page)).toHaveText([/Knight 1/, /Moon Garden/])
  await page.waitForTimeout(1_000)
  expect(state).toMatchObject({ clears: 1, jar: ['gog.com', 'google.com', 'youtube.com'] })
})

test('a sign-in that begins while what an earlier one left is taken away goes too when its page does', async ({ page, context }) => {
  const { state, connect, goBy } = await begin(page, context)
  await page.evaluate(() => localStorage.setItem('pipe.begun gog', 'yes'))
  const earlier = Promise.withResolvers<void>()
  Object.assign(state, { clearsAfter: [earlier.promise], isReading: true })
  await page.reload()
  await expect.poll(() => state.clears).toBe(1)
  const gog = await connect('GOG')
  earlier.resolve()
  await goBy(gog, 'Google')
  await expect.poll(() => state.cards).toHaveLength(1)
  state.isReading = false
  await page.reload()
  await expect.poll(() => state.jar).toEqual([])
})

test('what a sign-in left is taken away also where the extension came while its window stood', async ({ page, context }) => {
  const { state, connect } = await begin(page, context)
  const gog = await connect('GOG')
  state.jar.push('google.com')
  await page.evaluate(() => { document.documentElement.dataset.fknExtension = 'true' })
  await gog.close()
  await expect.poll(() => state.jar).toEqual([])
})
