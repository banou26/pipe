// What stands on the page while its worker is on the way, and where the browser keeps nothing.
import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'
import { openStores } from './stores.ts'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** Keeps the worker's script, the one that is called index, back until `release`, or loses it once. */
const holdWorker = async (page: Page, isLost = false) => {
  const held = Promise.withResolvers<void>()
  await page.route(/\/assets\/index-[\w-]+\.js$/, async route => {
    if (isLost) return route.abort()
    await held.promise
    return route.continue()
  }, { times: 1 })
  return held.resolve
}
const topOf = async (page: Page, part: string) => (await page.locator(part).boundingBox())!.y

test('the page stands before its worker has come, and nothing moves when it does', async ({ page }) => {
  await openStores(page)
  await page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
  const release = await holdWorker(page)
  await page.goto('/search?q=moon')
  await expect(page.getByRole('link', { name: 'Library' })).toBeVisible()
  await expect(page.locator('.cell-empty')).toHaveCount(24)
  const top = await topOf(page, '.grid')
  release()
  await expect(page.locator('.grid').getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Stores' }).getByRole('button', { name: 'GOG' })).toBeVisible()
  expect(await topOf(page, '.grid')).toBe(top)
})

for (const width of [1280, 390]) {
  test(`at ${width} the first page of somebody new keeps its places when the worker comes`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openStores(page)
    const release = await holdWorker(page)
    await page.goto('/')
    const popular = page.getByRole('region', { name: 'Popular' })
    await expect(popular).toBeVisible()
    const top = (await popular.boundingBox())!.y
    release()
    await expect(page.getByRole('button', { name: /^Connect/ })).toHaveCount(3)
    await expect(popular.getByRole('link', { name: 'Moon Garden' })).toBeVisible()
    expect((await popular.boundingBox())!.y).toBe(top)
  })
}

test('a genre in the address is chosen once the worker has named it', async ({ page }) => {
  await openStores(page)
  const release = await holdWorker(page)
  await page.goto('/browse?genre=puzzle')
  await expect(page.locator('.cell-empty')).toHaveCount(24)
  release()
  await expect(page.getByRole('combobox', { name: 'Genre' }).locator('option:checked')).toHaveText('Puzzle')
})

test('Settings has nothing to choose before the worker has named the stores', async ({ page }) => {
  await openStores(page)
  const release = await holdWorker(page)
  await page.goto('/settings')
  await expect(page.locator('main')).toHaveText('Settings')
  release()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Stores', 'Extension'])
})

test('a worker that does not come is told, with a way to try again', async ({ page }) => {
  await openStores(page)
  await holdWorker(page, true)
  await page.goto('/browse')
  await expect(page.locator('main')).toHaveText('Pipe did not start Reload')
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.locator('.grid').getByRole('link').first()).toBeVisible()
})

test('"Your games" keep their place on the first page until they are there', async ({ page }) => {
  const { release } = await openStores(page, { library: [1], hold: /getFilteredProducts/ })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  const own = page.getByRole('region', { name: 'Your games' })
  await expect(own.locator('.cell-empty')).toHaveCount(8)
  release()
  await expect(own.getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  await expect(own.locator('.cell-empty')).toHaveCount(0)
})

test('what another tab keeps while this one starts is heard', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect(page.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'true')
  const choices = await page.evaluate(() => {
    const text = localStorage.getItem('pipe.choices')!
    localStorage.clear()
    return text
  })
  // The other tab writes right after this one has read.
  await page.addInitScript(text => {
    const read = Reflect.get(Storage.prototype, 'getItem') as (name: string) => string | null
    Storage.prototype.getItem = function (name) {
      if (name === 'pipe.choices') queueMicrotask(() => dispatchEvent(new StorageEvent('storage', { key: name, newValue: text })))
      return read.call(this, name)
    }
  }, choices)
  await page.goto('/library')
  await expect(page.locator('main').getByRole('link', { name: 'Harbor' })).toBeVisible()
})

test('a choice for which the browser has no room is told', async ({ page }) => {
  await openStores(page)
  await page.addInitScript(() => localStorage.setItem('fill', 'x'.repeat(5 * 1024 * 1024 - 100)))
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect(page.getByRole('status')).toHaveText('Your browser did not save this')
})

test.describe('with the real FKN library', () => {
  test.use({ baseURL: REAL })
  test('a browser that keeps nothing for the site shows the games all the same', async ({ page, context }) => {
    await openFkn(context)
    // As Chrome has it for a site whose data somebody blocks.
    await page.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, name, { get: () => { throw new DOMException('Access is denied for this document.', 'SecurityError') } })
      }
    })
    await page.goto('/browse')
    await page.locator('.grid').getByRole('link', { name: 'Harbor' }).click()
    await page.getByRole('button', { name: 'Follow' }).click()
    await expect(page.getByRole('status')).toHaveText('Your browser did not save this')
    await page.getByRole('link', { name: 'Library' }).click()
    await page.getByRole('button', { name: 'Rows' }).click()
    await expect(page.locator('.lines').getByRole('link', { name: 'Harbor' })).toBeVisible()
  })
})
