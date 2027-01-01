// What the page says of a store that keeps something back, and the way out that it offers.
import type { Page, Route } from '@playwright/test'

import { devices, expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'
import { openStores } from './stores.ts'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** Pipe looks at the window of a sign-in once a second. */
const lookFaster = (page: Page) => page.addInitScript(() => {
  const later = setTimeout
  Object.assign(window, { setTimeout: (run: () => void, ms?: number, ...args: unknown[]) => later(run, ms === 1_000 ? 50 : ms, ...args) })
})
const keep = (page: Page, name: string) => page.addInitScript(name => localStorage.setItem(name, 'yes'), name)
const itemOf = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name })
const remedy = (page: Page) => page.locator('.store-rows .remedy')
const look = (route: Route) => route.fulfill({ status: 403, headers: { 'cf-mitigated': 'challenge' }, contentType: 'text/html', body: '<title>Just a moment...</title>' })

/** The stores show a page of their own first, and their answers to the person's own browser. */
const lookAtFkn = (page: Page) => page.route(url => url.pathname === '/account', async route =>
  await page.evaluate(() => localStorage.getItem('fake.extension') !== null) ? route.fallback() : look(route))

test('what one lacks without the extension stands before the button for it', async ({ page }) => {
  await openStores(page)
  await page.goto('/search?q=pixel')
  await expect(itemOf(page, 'itch.io')).toHaveText('itch.ioNo accessGet the extension')
  await page.goto('/game/itch:pixel-works.pixel-1')
  await expect(remedy(page)).toHaveText('Files not shownGet the extension')
  await page.goto('/settings')
  await expect(itemOf(page, 'FKN')).toHaveText('FKNNot installedGet the extension')
})

test('a store that wants to look at somebody first is opened beside Pipe, and asked again', async ({ page, context }) => {
  await openStores(page)
  await keep(page, 'fake.extension')
  let looks = true
  await page.route(url => url.pathname === '/own', route => looks ? look(route) : route.fallback())
  await context.route('https://pixel-works.itch.io/**', route => route.fulfill({ body: 'The page of the game' }))
  await page.goto('/search?q=pixel')
  await expect(itemOf(page, 'itch.io')).toHaveText('itch.ioNeeds a visitOpen itch.ioRetry')
  await expect(itemOf(page, 'itch.io').getByRole('link', { name: 'Open itch.io' })).toHaveAttribute('href', 'https://itch.io')

  // The page of another store's game, which itch.io may have too.
  await page.goto('/game/gog:2')
  await expect(page.locator('main > .notes')).toHaveText('itch.ioNeeds a visitOpen itch.ioRetry')

  await page.goto('/game/itch:pixel-works.pixel-1')
  await expect(remedy(page)).toHaveText('Needs a visitOpen itch.ioRetry')
  const beside = page.waitForEvent('popup')
  await remedy(page).getByRole('link', { name: 'Open itch.io' }).click()
  await expect(await beside).toHaveURL('https://pixel-works.itch.io/pixel-1')
  looks = false
  await remedy(page).getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('.acts').getByRole('button', { name: 'Download' })).toBeVisible()
  await expect(remedy(page)).toHaveCount(0)
})

test('connecting a store that wants to look at somebody first leads there', async ({ page, context }) => {
  await openStores(page)
  for (const name of ['fake.extension', 'fake.session.itch']) await keep(page, name)
  await page.route(url => url.pathname === '/account', look)
  await context.route('https://itch.io/', route => route.fulfill({ body: 'The front page' }))
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  await expect(page.locator('main > .notes')).toHaveText('itch.ioNeeds a visitOpen itch.ioRetry')
  const beside = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Open itch.io' }).click()
  await expect(await beside).toHaveURL('https://itch.io/')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(itemOf(page, 'itch.io')).toHaveText('itch.ioNeeds a visitRetryDisconnect')
})

test('whoever is signed out at a connected store signs in again from the library', async ({ page }) => {
  await openStores(page, { library: [1] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.locator('main').getByRole('link')).toHaveText([/Moon Garden/])
  await page.evaluate(() => localStorage.removeItem('fake.session.gog'))
  await page.reload()
  await expect(itemOf(page, 'GOG')).toHaveText('GOGSign in')
  await itemOf(page, 'GOG').getByRole('button').click()
  await expect(itemOf(page, 'GOG').getByRole('button')).toHaveCount(0)
  await expect(page.locator('main').getByRole('link')).toHaveText([/Moon Garden/])
})

test('a library is not called empty while its store wants to look at somebody', async ({ page }) => {
  await openStores(page)
  await keep(page, 'fake.extension')
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('button', { name: 'GOG' })).toHaveCount(0)
  await expect(page.getByText('No games')).toBeVisible()
  await page.route(url => url.pathname === '/account', look)
  await page.reload()
  await expect(itemOf(page, 'GOG')).toHaveText('GOGNeeds a visitOpen GOGRetry')
  await expect(page.getByText('No games')).toHaveCount(0)
})

test('a file that the store keeps back is told, with the way to it', async ({ page, context }) => {
  await openStores(page)
  await keep(page, 'fake.extension')
  await context.route('https://itch.io/', route => route.fulfill({ body: 'The front page' }))
  await page.goto('/game/itch:pixel-works.pixel-1')
  const download = page.locator('.acts').getByRole('button', { name: 'Download' })
  await expect(download).toBeVisible()
  // Asking for a file is the only POST among them.
  await page.route(url => url.pathname === '/own', route => route.request().method() === 'POST' ? look(route) : route.fallback())
  await download.click()
  const told = page.getByRole('status')
  await expect(told).toHaveText('No file from itch.ioOpen')
  const beside = page.waitForEvent('popup')
  await told.getByRole('button').click()
  await expect(await beside).toHaveURL('https://itch.io/')
  await page.evaluate(() => localStorage.removeItem('fake.extension'))
  await download.click()
  await expect(told).toHaveText('No file from itch.ioGet the extension')
  await told.getByRole('button').click()
  // Now it is there, and only the visit is missing.
  await download.click()
  await expect(told).toHaveText('No file from itch.ioOpen')
})

for (const [what, address] of [['who is signed in', 'userData.json'], ['what they own', 'getFilteredProducts']] as const) {
  test(`Retry in the library asks a store again that did not say ${what}`, async ({ page }) => {
    await openStores(page, { library: [1, 100] })
    let isDown = false
    await page.route(url => url.pathname === '/account' && url.search.includes(address), route => isDown ? route.fulfill({ status: 500, body: '' }) : route.fallback())
    await page.goto('/library')
    await page.getByRole('button', { name: 'Connect GOG' }).click()
    const games = page.locator('main').getByRole('link')
    await expect(games).toHaveText([/Knight 1/, /Moon Garden/])
    isDown = true
    await page.reload()
    await expect(itemOf(page, 'GOG')).toHaveText('GOGNo answerRetry')
    isDown = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByText('No answer')).toHaveCount(0)
    await expect(games).toHaveText([/Knight 1/, /Moon Garden/])
  })
}

test('Get the extension in the library asks a store again that lets nobody in without it', async ({ page }) => {
  await openStores(page, { library: [1, 100] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  const games = page.locator('main').getByRole('link')
  await expect(games).toHaveText([/Knight 1/, /Moon Garden/])
  await lookAtFkn(page)
  await page.reload()
  await expect(itemOf(page, 'GOG')).toHaveText('GOGNo accessGet the extension')
  await page.getByRole('button', { name: 'Get the extension' }).click()
  await expect(page.getByText('No access')).toHaveCount(0)
  await expect(page.locator('main > .notes')).toHaveText('GOG')
  await expect(games).toHaveText([/Knight 1/, /Moon Garden/])
})

for (const name of ['GOG', 'FKN']) {
  test(`in Settings the extension that somebody gets at ${name} is there for every row`, async ({ page }) => {
    await openStores(page)
    await keep(page, 'fake.session.gog')
    await lookAtFkn(page)
    await page.goto('/settings')
    await itemOf(page, 'GOG').getByRole('button', { name: 'Connect' }).click()
    await expect(page.getByRole('button', { name: 'Get the extension' })).toHaveCount(2)
    await itemOf(page, name).getByRole('button', { name: 'Get the extension' }).click()
    await expect(page.getByRole('button', { name: 'Get the extension' })).toHaveCount(0)
    await expect(itemOf(page, 'FKN')).toHaveText('FKNInstalled')
  })
}

test('a way out of two lines keeps clear of the lines of its row', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/itch:pixel-works.pixel-1')
  await expect(remedy(page)).toBeVisible()
  const [row, way] = [(await page.locator('.store').boundingBox())!, (await remedy(page).boundingBox())!]
  expect(way.height).toBeGreaterThan(50)
  expect(way.y - row.y).toBeGreaterThanOrEqual(7)
})

test.describe('on a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 } })
  /** Where the longest line may end. */
  const edge = 320 - 16

  test('a toast has the whole width for its words', async ({ page }) => {
    await openStores(page)
    await keep(page, 'fake.extension')
    await page.goto('/game/itch:pixel-works.pixel-1')
    await expect(page.locator('.acts').getByRole('button', { name: 'Download' })).toBeVisible()
    await page.route(url => url.pathname === '/own', look)
    await page.locator('.acts').getByRole('button', { name: 'Download' }).click()
    const toast = page.getByRole('status').locator('p')
    await expect(toast).toHaveText('No file from itch.ioOpen')
    expect((await toast.boundingBox())!.height).toBeLessThan(62)
  })

  test.describe('with FKN itself', () => {
    test.use({ baseURL: REAL })

    test('the buttons of a store that wants the extension stay inside the window', async ({ page, context }) => {
      const { state, fillIn } = await openFkn(context)
      state.isChecked = true
      await page.goto('/library')
      const window = context.waitForEvent('page')
      await page.getByRole('button', { name: 'Connect itch.io' }).click()
      await fillIn(await window, 'https://itch.io/login', 'https://itch.io/my-feed')
      await expect(page.locator('main > .notes').getByRole('button', { name: 'Get the extension' })).toBeVisible()
      const ends = () => page.locator('main').getByRole('button').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().right))
      for (const end of await ends()) expect(end).toBeLessThanOrEqual(edge)
      await page.getByRole('link', { name: 'Settings' }).click()
      await expect(page.getByRole('button', { name: 'Get the extension' })).toHaveCount(2)
      for (const end of await ends()) expect(end).toBeLessThanOrEqual(edge)
    })
  })
})

test.describe('on an iPhone, which can add no extension', () => {
  const { defaultBrowserType: _, ...iPhone } = devices['iPhone 15']
  test.use(iPhone)

  test('a store that wants one is a link to it, and Settings has no word of it', async ({ page }) => {
    await openStores(page)
    await page.goto('/search?q=pixel')
    await expect(itemOf(page, 'itch.io')).toHaveText('itch.ioNo accessOpen itch.io')
    await expect(itemOf(page, 'itch.io').getByRole('link')).toHaveAttribute('href', 'https://itch.io')
    await page.goto('/game/itch:pixel-works.pixel-1')
    await expect(page.locator('.store-rows > li')).toContainText('itch.io')
    await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
    await expect(remedy(page)).toHaveCount(0)
    await page.goto('/settings')
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Stores'])
  })

  test.describe('with FKN itself', () => {
    test.use({ baseURL: REAL })

    test('connecting a store that wants one leads to it', async ({ page, context }) => {
      const { state, fillIn } = await openFkn(context)
      state.isChecked = true
      await page.goto('/library')
      const window = context.waitForEvent('page')
      await page.getByRole('button', { name: 'Connect itch.io' }).click()
      await fillIn(await window, 'https://itch.io/login', 'https://itch.io/my-feed')
      await expect(page.locator('main > .notes')).toHaveText('itch.ioNo accessOpen itch.io')
      await page.getByRole('link', { name: 'Settings' }).click()
      await expect(itemOf(page, 'itch.io')).toHaveText('itch.ioNo accessRetryDisconnect')
    })

    test('a captcha that does not pass is told', async ({ page, context }) => {
      const { state } = await openFkn(context)
      state.captcha = 'asks'
      await lookFaster(page)
      await page.goto('/library')
      const window = context.waitForEvent('page')
      await page.getByRole('button', { name: 'Connect itch.io' }).click()
      await expect(page.getByRole('status')).toHaveText("itch.io's captcha failed")
      expect((await window).isClosed()).toBe(true)
      await expect(page.getByRole('button', { name: 'Connect itch.io' })).toBeEnabled()
    })
  })
})
