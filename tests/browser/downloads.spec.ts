import type { BrowserContext, Locator, Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { openStores } from './stores.ts'

const fixture = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url), 'utf8')
const askedFor = (way: string, address: string) => (url: URL) => url.pathname === `/${way}` && decodeURIComponent(url.search.slice(1)).startsWith(address)

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** Moon Garden, owned at GOG, with the installer of another game: for Windows alone, in four parts. */
const openParts = async (page: Page, context: BrowserContext) => {
  await openStores(page, { library: [1] })
  await page.route(askedFor('relay', 'https://api.gog.com/products/1?expand=downloads'), route =>
    route.fulfill({ json: { ...JSON.parse(fixture('gog/v1-a-plague-tale.json')), id: 1, title: 'Moon Garden', slug: 'moon_garden' } }))
  await context.route('https://www.gog.com/downloads/**', route => route.fulfill({ headers: { 'content-disposition': 'attachment' }, body: 'a part' }))
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await page.locator('main').getByRole('link', { name: 'Moon Garden' }).click()
}

/** The texts that show less than they say. */
const cutOff = (parts: Locator) => parts.evaluateAll(parts => parts.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ textContent }) => textContent))

for (const [name, place] of [['the big button', '.acts'], ['the one in the row of its store', '.store .buttons']] as const) {
  test(`each part of a file has a button of its own, and ${name} leads there`, async ({ page, context }) => {
    await openParts(page, context)
    const came = new Set<string>()
    const hear = (tab: Page) => tab.on('download', download => came.add(new URL(download.url()).pathname))
    hear(page)
    context.on('page', hear)
    await page.locator(place).getByRole('button', { name: 'Download for Windows' }).click()
    const parts = page.locator('.file').first().getByRole('button')
    await expect(parts).toHaveText(['Part 1', 'Part 2', 'Part 3', 'Part 4'])
    await expect(parts.first()).toBeFocused()
    await expect(parts.nth(1)).toHaveAccessibleName('Part 2 of A Plague Tale: Requiem, Windows, English')
    expect(came.size).toBe(0)
    for (const [index, part] of ['en1installer0', 'en1installer1', 'en1installer2', 'en1installer10'].entries()) {
      await parts.nth(index).click()
      await expect.poll(() => [...came].at(-1)).toBe(`/downloads/moon_garden/${part}`)
    }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Moon Garden')
  })
}

test('somebody who is not signed in at GOG meets its sign-in beside Pipe', async ({ page, context }) => {
  await openStores(page, { library: [2] })
  await context.route('https://www.gog.com/downloads/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Sign in</title>' }))
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await page.locator('main').getByRole('link', { name: 'Harbor' }).click()
  const beside = page.waitForEvent('popup')
  await page.locator('.acts').getByRole('button', { name: 'Download' }).click()
  await expect(await beside).toHaveURL('https://www.gog.com/downloads/harbor/en3installer0')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Harbor')
})

/** Celeste, bought at itch.io. `onPage` is what its page shows its owner above the rest. */
const openBought = async (page: Page, context: BrowserContext, onPage: string) => {
  const celeste = 'https://maddymakesgamesinc.itch.io/celeste'
  await openStores(page)
  await page.addInitScript(() => { for (const name of ['extension', 'session.itch']) localStorage.setItem(`fake.${name}`, 'yes') })
  await page.route(askedFor('account', 'https://itch.io/my-purchases'), route => route.fulfill({ json: decodeURIComponent(route.request().url()).includes('page=1')
    ? { num_items: 1, content: `<div class="game_cell" data-game_id="216996"><a class="title game_link" href="${celeste}/download/key">Celeste</a></div>` }
    : { num_items: 0, content: '' } }))
  await page.route(askedFor('account', celeste), route => route.fulfill({ contentType: 'text/html', body: onPage + fixture('itch/page-celeste.html') }))
  await page.route(askedFor('own', celeste), route => route.fulfill({ contentType: 'text/html', body: fixture('itch/page-celeste.html') }))
  await page.route(askedFor('own', `${celeste}/download_url`), route => route.fulfill({ json: { errors: ['you must buy this game to download'] } }))
  await page.route(`${celeste}/data.json`, route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: JSON.parse(fixture('itch/data.json')).celeste }))
  await context.route(celeste, route => route.fulfill({ contentType: 'text/html', body: '<title>Celeste</title>' }))
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect itch.io' }).click()
  await page.locator('main').getByRole('link', { name: 'Celeste' }).click()
  await expect(page.locator('.cost')).toHaveText('Owned')
  return celeste
}

test('a game bought at itch.io is downloaded from the page of the purchase', async ({ page, context }) => {
  const celeste = await openBought(page, context, '<div class="purchase_banner"><a href="https://maddymakesgamesinc.itch.io/celeste/download/key" class="button">Download</a></div>')
  await page.route(askedFor('account', `${celeste}/download/key`), route => route.fulfill({ contentType: 'text/html', body: ['Linux', 'OSX', 'Windows (XNA)']
    .map((name, id) => `<div class="upload"><a data-upload_id="${id}" class="button download_btn">Download</a><strong class="name">Celeste ${name}</strong></div>`).join('') }))
  await page.route(askedFor('account', `${celeste}/file/`), route => {
    const { pathname, search } = new URL(decodeURIComponent(new URL(route.request().url()).search.slice(1)))
    return route.fulfill({ json: { url: `https://files.test/${pathname.split('/').at(-1)}.zip${search}`, external: false } })
  })
  await context.route('https://files.test/**', route => route.fulfill({ headers: { 'content-disposition': 'attachment' }, body: 'a file' }))
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.acts').getByRole('button', { name: 'Download' }).click()])
  expect(download.url()).toBe('https://files.test/0.zip?source=game_download&key=key')
})

test('where itch.io shows no purchase, a game that was bought there is had on its page, beside Pipe', async ({ page, context }) => {
  const celeste = await openBought(page, context, '')
  const beside = page.waitForEvent('popup')
  await page.locator('.acts').getByRole('button', { name: 'Download' }).click()
  await expect(await beside).toHaveURL(celeste)
})

test('a file is asked for once at a time, and a store that fails at it is named', async ({ page }) => {
  await openStores(page)
  await page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
  const held = Promise.withResolvers<void>()
  await page.route(url => url.pathname === '/own' && decodeURIComponent(url.search).includes('/file/'), async route => { await held.promise; return route.fulfill({ status: 500, body: 'down' }) })
  await page.goto('/game/itch:pixel-works.pixel-1')
  await page.getByRole('button', { name: 'Files' }).click()
  const button = page.locator('.file').filter({ hasText: 'Linux' }).getByRole('button', { name: 'Download' })
  await button.click()
  await expect(button).toBeDisabled()
  held.resolve()
  await expect(page.getByRole('status')).toHaveText('No answer from itch.io')
  await expect(button).toBeEnabled()
})

test('an address that came too late for the press waits for another one', async ({ page, context }) => {
  const { release } = await openStores(page, { hold: /\/file\/5829966/ })
  await context.route('https://drive.test/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Drive</title>' }))
  await page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
  await page.goto('/game/itch:pixel-works.pixel-1')
  await page.getByRole('button', { name: 'Files' }).click()
  await page.locator('.file').filter({ hasText: 'macOS' }).getByRole('button', { name: 'Download' }).click()
  // A press counts for 5 seconds, and whatever Playwright looks up in the page counts as one.
  await page.waitForTimeout(5_500)
  release()
  await page.waitForTimeout(500)
  const beside = page.waitForEvent('popup')
  await page.getByRole('status').getByRole('button', { name: 'Open' }).click()
  await expect(await beside).toHaveURL('https://drive.test/300')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pixel 1')
})

test('on a phone the row of a store keeps its systems and the size of its file', async ({ page }) => {
  await openStores(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/game/gog:2')
  await expect(page.locator('.store')).toContainText('GOG')
  await expect(page.locator('.store').getByText('616 MB')).toBeVisible()
  await expect(page.locator('.store').getByText('Windows, macOS, Linux')).toBeVisible()
})

test('on a phone the facts of a file are whole, and clear of its button', async ({ page }) => {
  await openStores(page, { library: [2] })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await page.locator('main').getByRole('link', { name: 'Harbor' }).click()
  await page.getByRole('button', { name: 'Files' }).click()
  const file = page.locator('.file').first()
  const button = (await file.getByRole('button', { name: 'Download Stardew Valley, Windows, English' }).boundingBox())!
  expect(await cutOff(page.locator('.file *'))).toEqual([])
  for (const fact of ['Windows', 'English', '1.6.15.24357.8705766150', '616 MB']) {
    const { x, width } = (await file.getByText(fact, { exact: true }).boundingBox())!
    expect(x + width).toBeLessThan(button.x)
  }
})

test('on a small phone no button is cut off, or takes the place of the words beside it', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openParts(page, context)
  await expect(page.locator('.acts').getByRole('button', { name: 'Download for Windows' })).toBeVisible()
  expect(await cutOff(page.locator('.acts button, .store button'))).toEqual([])
  const word = (await page.locator('.store').getByText('Owned').boundingBox())!
  expect(word.height).toBeLessThan(24)
})
