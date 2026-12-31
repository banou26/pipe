// What a person does with the page itself: its fields, windows, menus and rows.
import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { DEAR, many, openStores } from './stores.ts'

const withExtension = (page: Page) => page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
const more = (page: Page) => page.getByRole('button', { name: 'More', exact: true })
const rowsOf = (page: Page) => page.locator('.store-rows > li')
const noAnswer = (page: Page, which: RegExp) =>
  page.route(url => /^\/(relay|own|account)$|^\/games/.test(url.pathname) && which.test(decodeURIComponent(url.href)), route => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'down' }))

const openJoin = async (page: Page) => {
  await page.goto('/game/gog:2')
  await more(page).click()
  await page.getByRole('button', { name: 'Join with' }).click()
  return page.getByRole('dialog', { name: 'Join with' })
}

/** The page of a game with the longest line of prices. */
const openDear = async (page: Page) => {
  await page.goto('/browse?price=on_sale')
  await page.locator('.grid').getByRole('link', { name: 'Dear Game' }).click()
  await expect(rowsOf(page)).toHaveCount(2)
}

test('a search keeps every letter, also those typed while the address changes', async ({ page }) => {
  await openStores(page)
  await page.goto('/')
  await page.locator('.top .search .icon').click()
  // The next letter comes right after the address has changed, and the one behind it soon.
  await page.evaluate(() => {
    const push = history.pushState.bind(history)
    history.pushState = (...change) => {
      push(...change)
      setTimeout(() => document.execCommand('insertText', false, 'n'))
      setTimeout(() => document.execCommand('insertText', false, 's'), 150)
    }
  })
  await page.keyboard.type('moo')
  await expect(page).toHaveURL(/q=moons$/)
  await expect(page.getByRole('searchbox')).toHaveValue('moons')
  await page.goBack()
  await expect(page.getByRole('searchbox')).toHaveValue('')
})

test('a new search starts at its first result, and says when it found nothing', async ({ page }) => {
  await openStores(page)
  await withExtension(page)
  await page.goto('/search?q=knight')
  const found = page.locator('.grid').getByRole('link')
  await expect(found.first()).toContainText('Knight')
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(700)
  await page.getByRole('searchbox').fill('pixel')
  await expect(found.first()).toContainText('Pixel')
  await expect(found.first()).toBeInViewport()
  await page.getByRole('searchbox').fill('nothing like it')
  await expect(page.getByRole('status').filter({ hasText: 'No games' })).toBeVisible()
})

test('a store that does not answer is named, and nothing is called empty or unknown for it', async ({ page }) => {
  await openStores(page)
  await noAnswer(page, /gog\.com/)
  await page.goto('/game/itch:ana-reis.moon-garden')
  await expect(rowsOf(page)).toHaveText([/itch\.io/, /Steam/])
  await expect(page.locator('main > .notes')).toHaveText(/^GOGNo answerRetry$/)
  await page.goto('/game/gog:2')
  await expect(page.locator('main > .notes')).toHaveText(/^GOGNo answerRetry$/)
  await expect(page.getByText('No such game')).toHaveCount(0)
  await page.goto('/browse?store=gog')
  await expect(page.getByText('No answer')).toBeVisible()
  await expect(page.getByText('No games')).toHaveCount(0)
})

test('two presses go two pictures on, however long a picture takes', async ({ page }) => {
  await openStores(page)
  const isPicture = (url: URL) => url.hostname.endsWith('gog-statics.com')
  await page.route(isPicture, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"/>' }))
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Screenshot 1', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect.poll(() => dialog.getByRole('img', { name: 'Screenshot 1' }).evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(1600)
  // From here on none comes any more. The page has shown the first one before, and never the second in this size.
  await page.route(isPicture, () => {})
  const { x, y, width, height } = (await dialog.getByRole('button', { name: 'Next' }).boundingBox())!
  for (const at of ['3 / 3', '1 / 3']) {
    await page.mouse.click(x + width / 2, y + height / 2)
    await expect(dialog).toContainText(at)
  }
})

test('the window to join in searches while one types, and says what it could not ask or find', async ({ page }) => {
  await openStores(page)
  const dialog = await openJoin(page)
  await expect(dialog.getByRole('searchbox')).toBeFocused()
  await dialog.getByRole('searchbox').fill('Knight 7')
  await expect(dialog.getByRole('checkbox', { name: 'Knight 7' })).toBeVisible()
  await dialog.getByRole('searchbox').fill('Pixel 7')
  await expect(dialog.getByRole('listitem').filter({ hasText: 'itch.io' })).toContainText('Get the extension')
  await expect(dialog.getByRole('status')).toHaveText('No games')

  // Drawing over the words, and letting go beside the window.
  const { x, y, height } = (await dialog.getByRole('searchbox').boundingBox())!
  await page.mouse.move(x + 60, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x - 200, y + height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(dialog).toBeVisible()
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.mouse.click(20, 400)
  await expect(dialog).toHaveCount(0)
})

test('the keyboard comes back to where it was after a menu and a window', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  const press = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key) }
  await more(page).focus()
  for (const leave of [() => press('Escape'), () => page.getByRole('button', { name: 'Cancel' }).press('Enter')]) {
    await press('Enter', 'Tab', 'Tab', 'Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await leave()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(more(page)).toBeFocused()
  }
  await press('Enter', 'Tab', 'Tab', 'Tab')
  await expect(page.getByRole('button', { name: 'Join with' })).toBeHidden()
  await more(page).focus()
  await press('Enter', 'Tab', 'Enter')
  await expect(page.getByRole('status')).toContainText('Hidden')
  await expect(more(page)).toBeFocused()
})

test('a menu opens upwards where the window ends', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  const button = page.getByRole('button', { name: 'More at GOG' })
  const { y, height } = (await button.boundingBox())!
  for (const room of [200, 10]) {
    await page.setViewportSize({ width: 1280, height: Math.ceil(y + height + room) })
    await button.click()
    await expect(page.getByRole('link', { name: 'Open on GOG' })).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
  }
})

test('Undo stays for as long as somebody is on it', async ({ page }) => {
  await page.clock.install()
  await openStores(page)
  await page.goto('/game/gog:2')
  await more(page).click()
  await page.getByRole('button', { name: 'Hide' }).click()
  const undo = page.getByRole('button', { name: 'Undo' })
  await undo.focus()
  // Not `fastForward`: it would reach the end of the line before the frame in which Preact takes that end away.
  await page.clock.runFor(20_000)
  await expect(undo).toBeFocused()
  await more(page).focus()
  await page.clock.runFor(7_000)
  await expect(undo).toHaveCount(0)
})

test('a hidden game is none of "Your games"', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:100')
  await more(page).click()
  await page.getByRole('button', { name: 'Hide' }).click()
  await expect(page.getByRole('status')).toContainText('Hidden')
  await page.goto('/search?q=knight%201')
  await expect(page.locator('.grid').getByRole('link', { name: /^Knight 10 / })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your games' })).toHaveCount(0)
})

test('Undo brings back a store that was separated, also the one the address names', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/itch:ana-reis.moon-garden')
  await expect(rowsOf(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'More at itch.io' }).click()
  await page.getByRole('button', { name: 'Separate' }).click()
  await expect(rowsOf(page)).toHaveCount(1)
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(rowsOf(page)).toHaveCount(3)
})

test('a shelf stands where it was when one comes back, and one with room to spare has no arrows', async ({ page }) => {
  await openStores(page, { more: [DEAR] })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'On sale' }).getByRole('link', { name: 'Dear Game' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'On sale' }).getByRole('button')).toHaveCount(0)
  const popular = page.getByRole('region', { name: 'Popular' })
  const left = () => popular.locator('.shelf-row').evaluate(row => row.scrollLeft)
  await popular.getByRole('button', { name: 'Next' }).click()
  await expect.poll(left).toBeGreaterThan(1_000)
  await page.waitForTimeout(500)
  const before = await left()
  await popular.getByRole('link').nth(9).click()
  await expect(page.getByRole('heading', { name: 'Stores' })).toBeVisible()
  await page.goBack()
  await expect(popular).toBeVisible()
  await expect.poll(left).toBe(before)
})

test('no page is wider than its window', async ({ page }) => {
  await openStores(page, { more: many('Bargain', 500, 30, () => ({ itch: [1, 2] })) })
  const pages = { '/': 'Bargain 30', '/browse?price=on_sale': 'Bargain 30', '/game/gog:2': 'Requirements', '/library': 'Connect GOG', '/settings': 'Connect', '/privacy': 'Who is asked' }
  for (const [path, text] of Object.entries(pages)) {
    await page.goto(path)
    await expect(page.getByText(text, { exact: true }).first()).toBeAttached()
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0)
    }
  }
})

test('a long library is drawn as one goes down', async ({ page }) => {
  await openStores(page, { library: [1, 2, ...Array.from({ length: 60 }, (_, index) => 100 + index)] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('button', { name: 'Owned 62' })).toBeVisible()
  const cells = page.locator('main .grid').getByRole('link')
  await expect(cells).toHaveCount(60)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(cells).toHaveCount(62)
})

test('a cover that does not load leaves its place to the title', async ({ page }) => {
  await openStores(page)
  await page.route(url => url.hostname === 'img.itch.zone', route => route.fulfill({ status: 404, body: '' }))
  await page.goto('/browse?store=itch')
  const cell = page.getByRole('link', { name: /^Pixel 2 / })
  await expect(cell.locator('.cover-none')).toHaveText('Pixel 2')
})

for (const width of [768, 1440]) {
  test(`at ${width} a line of prices ends before its buttons, and buttons keep their place without one`, async ({ page }) => {
    await openStores(page, { more: [DEAR] })
    await page.setViewportSize({ width, height: 900 })
    await openDear(page)
    const right = (query: string) => page.locator(query).first().evaluate(element => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return Math.round(range.getBoundingClientRect().right)
    })
    const left = await page.locator('.store .buttons > *').first().evaluate(button => button.getBoundingClientRect().left)
    await expect(page.locator('.store .price').first()).toContainText('until Jan 5')
    expect(await right('.store .price')).toBeLessThanOrEqual(left)
    const way = (await page.getByRole('button', { name: 'Get the extension' }).boundingBox())!
    expect(way.x + way.width).toBeLessThan((await page.locator('.store .price').first().boundingBox())!.x)

    const end = await right('.store .buttons')
    await page.route(url => decodeURIComponent(url.href).includes('api.gog.com/products/2/prices'), route => route.fulfill({ status: 404, body: '' }))
    await page.goto('/game/gog:2')
    await expect(rowsOf(page)).toHaveCount(1)
    await expect(page.locator('.store .price')).toHaveCount(0)
    expect(await right('.store .buttons')).toBe(end)
  })
}

test.describe('a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

  test('long prices stay inside the window and their cells', async ({ page }) => {
    await openStores(page, { more: [DEAR] })
    await page.goto('/browse?price=on_sale')
    const cell = page.locator('.cell').filter({ hasText: 'Dear Game' })
    await expect(cell.locator('.mark')).toHaveCount(2)
    const [fact, whole] = await cell.evaluate(cell => [cell.querySelector('.fact')!, cell].map(element => element.getBoundingClientRect().toJSON()))
    expect(fact.right).toBeLessThanOrEqual(whole.right)
    expect(fact.bottom).toBeLessThanOrEqual(whole.bottom)
    await cell.click()
    await expect(page.locator('.cost')).toContainText('until Jan 5')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('a store that was turned off does not look on', async ({ page }) => {
    await openStores(page)
    await page.goto('/browse')
    const [gog, itch] = ['GOG', 'itch.io'].map(name => page.getByRole('button', { name }))
    const look = (button = gog!) => button.evaluate(button => getComputedStyle(button).backgroundColor)
    await gog!.tap()
    await expect(gog!).toHaveAttribute('aria-pressed', 'true')
    await gog!.tap()
    await expect(gog!).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => look()).toBe(await look(itch))
  })
})
