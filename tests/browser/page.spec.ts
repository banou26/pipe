// What a person does with the page itself: its fields, windows, menus and rows.
import type { Locator, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { FAKE } from './ports.ts'
import { BOATS, DEAR, many, openStores } from './stores.ts'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const withExtension = (page: Page) => page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
const more = (page: Page) => page.getByRole('button', { name: 'More', exact: true })
const rowsOf = (page: Page) => page.locator('.store-rows > li')
const noAnswer = (page: Page, which: RegExp) =>
  page.route(url => /^\/(relay|own|account)$|^\/games/.test(url.pathname) && which.test(decodeURIComponent(url.href)), route => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'down' }))

/** Notes from the start each game that leaves its place in a shelf. */
const watchShelves = async (page: Page) => {
  const moves: string[] = []
  await page.exposeFunction('note', (move: string) => { moves.push(move) })
  await page.addInitScript(() => {
    const places = new Map<string, number>()
    const { note } = globalThis as unknown as { note: (move: string) => void }
    const look = () => {
      for (const row of document.querySelectorAll('.shelf-row')) {
        const shelf = row.closest('section')!.getAttribute('aria-label')
        const cells = [...row.children].map(cell => cell.getAttribute('href'))
        cells.forEach((href, place) => { if (href && !places.has(`${shelf} ${href}`)) places.set(`${shelf} ${href}`, place) })
        for (const [game, place] of places) {
          if (!game.startsWith(`${shelf} /`) || `${shelf} ${cells[place]}` === game) continue
          places.delete(game)
          note(game)
        }
      }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  return moves
}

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

test('a text shows the pictures of its store, and none from a site that the privacy page does not name', async ({ page }) => {
  await openStores(page)
  const asked: string[] = []
  page.on('request', request => asked.push(new URL(request.url()).hostname))
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Show more' }).click()
  const about = page.locator('.prose')
  await expect(about.getByRole('paragraph').last()).toHaveText('It grows.')
  await expect(about.locator('img')).toHaveCount(1)
  await about.locator('img').scrollIntoViewIfNeeded()
  await expect.poll(() => asked).toContain('items.gog.com')
  expect(asked).not.toContain('elsewhere.test')
})

test('a store that does not answer is named, and nothing is called empty or unknown for it', async ({ page }) => {
  await openStores(page)
  await noAnswer(page, /gog\.com/)
  await page.goto('/game/itch:hollow-kettle.moon-garden')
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
    // Pipe hears of it by an event some milliseconds after the browser closed the window, and keys pressed before that are lost.
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(more(page)).toBeFocused()
  }
  await press('Enter', 'Tab', 'Tab', 'Tab')
  await expect(page.getByRole('button', { name: 'Join with' })).toBeHidden()
  await more(page).focus()
  await press('Enter', 'Tab', 'Enter')
  await expect(page.getByRole('status')).toContainText('Hidden')
  await expect(more(page)).toBeFocused()
})

test('whoever goes on at once after a window keeps the keyboard where they went', async ({ page }) => {
  await page.clock.install({ time: '2027-01-02T12:00:00Z' })
  await openStores(page)
  await page.goto('/game/gog:2')
  await more(page).click()
  await page.getByRole('button', { name: 'Join with' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  // As on a slow device, where it takes long until the page is drawn again.
  await page.clock.pauseAt('2027-01-02T12:05:00Z')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  for (const key of ['Enter', 'Tab']) await page.keyboard.press(key)
  await expect(page.getByRole('button', { name: 'Hide' })).toBeFocused()
  await page.clock.runFor(1_000)
  await expect(page.getByRole('button', { name: 'Hide' })).toBeFocused()
})

test('whoever leaves the field of a window at once keeps the keyboard where they went', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  await more(page).click()
  await page.getByRole('button', { name: 'Join with' }).click()
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await cancel.evaluate(async cancel => {
    cancel.focus()
    document.querySelector<HTMLElement>('dialog input')!.focus()
    cancel.focus()
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame)
  })
  await expect(cancel).toBeFocused()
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

test('Separate takes away the store it stands at, also the one the address names, and Undo brings it back', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/itch:hollow-kettle.moon-garden')
  await expect(rowsOf(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'More at itch.io' }).click()
  await page.getByRole('button', { name: 'Separate' }).click()
  await expect(rowsOf(page)).toHaveCount(2)
  await expect(rowsOf(page).filter({ hasText: 'itch.io' })).toHaveCount(0)
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(rowsOf(page)).toHaveCount(3)
})

test('a slow store holds up no shelf, moves no game and brings none twice', async ({ page }) => {
  // What is popular at Steam is on sale there too, and Steam is slow to say what is popular.
  const bargains = (['gog', 'itch', 'steam'] as const).flatMap((store, index) => many(`Bargain at ${store}`, 500 + 100 * index, 30, () => ({ [store]: [1, 2] })))
  const { release } = await openStores(page, { more: bargains, hold: /IStoreQueryService(?!.*price_filters)/ })
  const moves = await watchShelves(page)
  await page.goto('/')
  const [popular, onSale] = ['Popular', 'On sale'].map(name => page.getByRole('region', { name })) as [Locator, Locator]
  await expect(popular.getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  await expect(onSale.getByRole('link', { name: 'Bargain at itch 1', exact: false }).first()).toBeVisible()
  await expect(popular.locator('.cell-empty')).toHaveCount(12)
  release()
  await expect(popular.getByRole('link', { name: 'Lanterns' })).toBeVisible()
  await expect(page.locator('.cell-empty')).toHaveCount(0)
  const games = await page.locator('.shelf .cell').evaluateAll(cells => cells.map(cell => cell.getAttribute('href')))
  expect(games).toEqual([...new Set(games)])
  // The shelves below run out of made-up games.
  expect(moves.filter(move => /^(Popular|On sale) /.test(move))).toEqual([])
})

test('a shelf that no store fills says so, and fills when they are asked again', async ({ page }) => {
  await openStores(page)
  let isDown = true
  await page.route(url => url.hostname !== 'localhost' || url.pathname === '/relay', route => isDown ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'down' }) : route.fallback())
  await page.goto('/')
  const popular = page.getByRole('region', { name: 'Popular' })
  await expect(popular).toContainText('No answer')
  isDown = false
  await popular.getByRole('button', { name: 'Retry' }).click()
  await expect(popular.getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  await expect(popular).not.toContainText('No answer')
  // What is on sale here stands in the shelf above.
  await expect(page.locator('.cell-empty')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'On sale' })).toHaveCount(0)
})

test('a shelf stands where it was when one comes back, and one with room to spare has no arrows', async ({ page }) => {
  await openStores(page, { more: [DEAR] })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'On sale' }).getByRole('link', { name: 'Dear Game' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'On sale' }).getByRole('button')).toHaveCount(0)
  // The first shelf has its games at once when one comes back, and the others a moment later.
  const [popular, fresh] = ['Popular', 'New'].map(name => page.getByRole('region', { name })) as [Locator, Locator]
  const left = (shelf: Locator) => shelf.locator('.shelf-row').evaluate(row => row.scrollLeft)
  const before: number[] = []
  for (const shelf of [popular, fresh]) {
    await shelf.getByRole('button', { name: 'Next' }).click()
    await expect.poll(() => left(shelf)).toBeGreaterThan(1_000)
    await page.waitForTimeout(500)
    before.push(await left(shelf))
  }
  await popular.getByRole('link').nth(9).click()
  await expect(page.getByRole('heading', { name: 'Stores' })).toBeVisible()
  await page.goBack()
  await expect(popular).toBeVisible()
  for (const [index, shelf] of [popular, fresh].entries()) await expect.poll(() => left(shelf)).toBe(before[index])
})

test('a shelf begins with its first game, also when that one comes last', async ({ page }) => {
  const abbey = { id: 7, title: 'Abbey', maker: 'Tin Kestrel', steam: [5] as [number] }
  const { release } = await openStores(page, { library: Array.from({ length: 20 }, (_, index) => 100 + index), steam: [9007], more: [abbey], hold: /dynamicstore/ })
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await page.getByRole('button', { name: 'Connect Steam' }).click()
  await page.getByRole('link', { name: 'Home' }).click()
  const own = page.getByRole('region', { name: 'Your games' })
  await expect(own.getByRole('link', { name: /^Knight 1 / })).toBeInViewport()
  // Where the pointer is a shelf snaps.
  await page.mouse.move(0, 0)
  release()
  await expect(own.getByRole('link', { name: 'Abbey' })).toBeInViewport({ ratio: 1 })
})

test('a shelf has arrows only where its window cuts it off', async ({ page }) => {
  await openStores(page, { library: [1, 100, 101, 102, 103, 104] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.getByRole('button', { name: 'Owned 6' })).toBeVisible()
  await page.getByRole('link', { name: 'Home' }).click()
  const own = page.getByRole('region', { name: 'Your games' })
  await expect(own.locator('.cell')).toHaveCount(6)
  for (const [width, arrows] of [[1920, 0], [1280, 2]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await expect(own.getByRole('button')).toHaveCount(arrows)
  }
})

for (const isMouse of [false, true]) {
  test(`whoever comes back to a list with the keyboard is at the game they left it by${isMouse ? ', also in Firefox' : ', and finds no place empty'}`, async ({ page }) => {
    // There the click that a key makes looks like one of a mouse.
    if (isMouse) await page.addInitScript(() => { Object.defineProperty(UIEvent.prototype, 'detail', { get: () => 1 }) })
    await openStores(page)
    await page.goto('/browse')
    await expect(page.locator('.grid').getByRole('link')).toHaveCount(72)
    const knight = page.locator('.grid').getByRole('link', { name: /^Knight 7 / })
    await knight.focus()
    await page.evaluate(() => {
      document.body.dataset['empty'] = '0'
      new MutationObserver(() => { if (document.querySelector('.cell-empty')) document.body.dataset['empty'] = '1' }).observe(document.body, { childList: true, subtree: true })
    })
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Knight 7')
    await page.goBack()
    await expect(knight).toBeFocused()
    await expect(knight).toBeInViewport()
    await expect(page.locator('.grid')).toHaveAttribute('aria-busy', 'false')
    await expect(knight).toBeFocused()
    expect(await page.evaluate(() => document.body.dataset['empty'])).toBe('0')
    // Whoever goes on with the mouse has no such place.
    await page.locator('.grid').getByRole('link', { name: /^Pixel 7 / }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pixel 7')
    await page.goBack()
    await expect(knight).toBeInViewport()
    await page.waitForTimeout(200)
    await expect(knight).not.toBeFocused()
  })
}

test('a list that is left in the moment it moves stands there when one comes back', async ({ page }) => {
  await openStores(page)
  await page.goto('/browse')
  await expect(page.locator('.grid').getByRole('link')).toHaveCount(72)
  await page.evaluate(() => { scrollTo({ top: 900, behavior: 'instant' }); document.querySelector<HTMLElement>('.grid a:nth-child(20)')!.click() })
  await expect(page.getByRole('heading', { name: 'Stores' })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.grid').getByRole('link')).toHaveCount(72)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(900)
})

test('a list that is loaded again stands where it was, and another one at the same address starts at its top', async ({ page }) => {
  await openStores(page)
  await page.goto('/browse?store=gog,itch')
  const cells = page.locator('.grid').getByRole('link')
  const top = () => page.evaluate(() => scrollY)
  await expect(cells).toHaveCount(71)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(cells).toHaveCount(122)
  // Whoever loads the page again right after they scrolled is faster than the event of it.
  await page.evaluate(() => {
    addEventListener('scroll', event => event.stopImmediatePropagation(), { capture: true })
    scrollTo(0, 3_000)
  })
  await expect.poll(top).toBe(3_000)
  await page.reload()
  await expect(cells).toHaveCount(122)
  await expect.poll(top).toBe(3_000)
  // Playwright's own press scrolls first to a link that is in sight already.
  await page.getByRole('banner').getByRole('link', { name: 'Browse' }).dispatchEvent('click')
  await expect(page).toHaveURL(/\/browse$/)
  await expect.poll(top).toBe(0)
  await page.goBack()
  await expect.poll(top).toBe(3_000)
})

test('a list that is loaded again shows the same games, also when a slow store leaves most of its places empty', async ({ page }) => {
  // GOG has all of these too, and six of them for nothing, which are other products.
  await openStores(page, { more: many('Knight', 2_000, 30, () => ({ steam: [19] })) })
  let steam = Promise.withResolvers<void>()
  await page.route(/api\.steampowered/, async route => { await steam.promise; return route.fallback() })
  await page.goto('/browse?store=gog,steam')
  const cells = page.locator('.grid').getByRole('link')
  await expect(cells).toHaveCount(36)
  steam.resolve()
  await expect(cells).toHaveCount(43)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(cells).toHaveCount(69)
  await page.evaluate(() => scrollTo(0, 1_200))
  const seen = () => page.evaluate(() => `${scrollY} ${[...document.querySelectorAll('.grid .cell')].find(cell => cell.getBoundingClientRect().top > 60)?.getAttribute('href')}`)
  await expect.poll(seen).toMatch(/^1200 /)
  const before = await seen()
  steam = Promise.withResolvers()
  await page.reload()
  await expect(cells).toHaveCount(62)
  await expect.poll(seen).toMatch(/^1200 /)
  steam.resolve()
  await expect(cells).toHaveCount(69)
  await expect(page.locator('.cell-empty')).toHaveCount(0)
  await expect.poll(seen).toBe(before)
})

test('whoever moves while a list is loaded again goes their own way', async ({ page }) => {
  await openStores(page)
  await page.goto('/search?q=knight')
  const last = page.locator('.grid').getByRole('link').nth(35)
  const top = () => page.evaluate(() => scrollY)
  await expect(last).toBeAttached()
  await page.evaluate(() => scrollTo(0, 900))
  await expect.poll(top).toBe(900)
  const held = Promise.withResolvers<void>()
  await page.route(url => url.hostname !== 'localhost' || url.pathname === '/relay', async route => { await held.promise; return route.fallback() })
  await page.reload()
  await expect(page.locator('.busy')).toBeAttached()
  await page.mouse.move(600, 500)
  await page.mouse.wheel(0, -100)
  await page.waitForTimeout(200)
  held.resolve()
  await expect(last).toBeAttached()
  await page.waitForTimeout(200)
  // A store's line comes in above the list, which moves what one sees along.
  expect(await top()).toBeLessThan(800)
})

test('whoever goes down a list is told there that the next games did not come', async ({ page }) => {
  await openStores(page)
  let isDown = true
  await page.route(url => /[?&]page=2\b|"start":36/.test(decodeURIComponent(url.href)), route => isDown ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'down' }) : route.fallback())
  await page.goto('/browse')
  const cells = page.locator('.grid').getByRole('link')
  const toEnd = () => page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(cells).toHaveCount(72)
  await toEnd()
  await expect(page).toHaveURL(/pages=2/)
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 20_000 })
  await toEnd()
  const retry = page.getByRole('button', { name: 'Retry' }).last()
  await expect(retry).toBeInViewport()
  isDown = false
  await retry.click()
  await expect(cells).toHaveCount(123)
})

test('a shelf that is left in the moment it moves is no fault', async ({ page }) => {
  await openStores(page)
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Popular' }).getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  await page.evaluate(() => { document.querySelector('.shelf-row')!.scrollLeft = 300; document.querySelector<HTMLElement>('header a[href="/browse"]')!.click() })
  await expect(page.locator('.grid').getByRole('link').first()).toBeVisible()
})

test('an address with words that Pipe does not know shows the whole list', async ({ page }) => {
  await openStores(page)
  await page.goto('/browse?sort=rating&price=low&system=amiga')
  await expect(page.locator('.grid').getByRole('link')).toHaveCount(72)
})

test('a picture that somebody looks at stays when another store brings its own', async ({ page }) => {
  const { release } = await openStores(page, { hold: /api\.gog\.com/ })
  await page.goto('/game/steam:9001')
  await page.getByRole('button', { name: 'Screenshot 1', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const picture = dialog.getByRole('img', { name: 'Screenshot 1' })
  const before = await picture.getAttribute('src')
  release()
  await expect(page.locator('.pictures img[src*="gog-statics"]').first()).toBeAttached()
  await expect(picture).toHaveAttribute('src', before!)
  await expect(dialog).toContainText('2 / 2')
})

test('whoever follows a game before a store is connected still finds the stores to connect', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  const connect = page.getByRole('button', { name: /^Connect/ })
  await page.getByRole('link', { name: 'Library' }).click()
  await expect(page.locator('main').getByRole('link', { name: 'Harbor' })).toBeVisible()
  await expect(connect).toHaveCount(3)
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Your games' }).getByRole('link', { name: 'Harbor' })).toBeVisible()
  await expect(connect).toHaveCount(3)
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(connect).toHaveCount(0)
})

test('on the first page the games that somebody owns stand before those they follow', async ({ page }) => {
  await openStores(page, { library: [100] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.locator('main').getByRole('link', { name: 'Knight 1' })).toBeVisible()
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('region', { name: 'Your games' }).locator('.cell')).toHaveText([/Knight 1/, /Harbor/])
})

test('what somebody clears in the browser stays cleared, though a page of Pipe is open', async ({ page, context }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  const follow = page.getByRole('button', { name: 'Follow' })
  const kept = () => page.evaluate(() => localStorage.getItem('pipe.choices'))
  await follow.click()
  await expect.poll(kept).toContain('Harbor')
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await (await context.newCDPSession(page)).send('Storage.clearDataForOrigin', { origin: FAKE, storageTypes: 'all' })
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  expect(await kept()).toBeNull()
})

test('Settings offers no Connect for a connected store while it is looked at', async ({ page }) => {
  await openStores(page, { library: [1] })
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(page.locator('main').getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  const held = Promise.withResolvers<void>()
  await page.route(url => url.pathname === '/account', async route => { await held.promise; return route.fallback() })
  await page.goto('/settings')
  const store = page.getByRole('listitem').filter({ hasText: 'GOG' })
  await expect(store).toHaveText('GOGDisconnect GOG')
  held.resolve()
  await expect(store).toHaveText('GOGanaDisconnect GOG')
})

test('the library shows the games of one store alone, and a page the needs of one system', async ({ page }) => {
  await openStores(page)
  for (const game of ['gog:2', 'steam:9003']) {
    await page.goto(`/game/${game}`)
    await page.getByRole('button', { name: 'Follow' }).click()
    await expect(page.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'true')
  }
  await page.goto('/library')
  const games = page.locator('main .grid').getByRole('link')
  await expect(games).toHaveText([/Harbor/, /Lanterns/])
  await page.getByRole('group', { name: 'Stores' }).getByRole('button', { name: 'Steam' }).click()
  await expect(games).toHaveText([/Lanterns/])
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Windows' }).click()
  await expect(page.locator('.needs')).toContainText('Windows 7 / 8 / 10')
  await page.getByRole('button', { name: 'macOS' }).click()
  await expect(page.locator('.needs')).toContainText('OS X 10.10 or later')
})

test('no page is wider than its window', async ({ page }) => {
  await openStores(page, { more: many('Bargain', 500, 30, () => ({ itch: [1, 2] })) })
  const pages = { '/': 'Bargain 12', '/browse?price=on_sale': 'Bargain 30', '/game/gog:2': 'Requirements', '/library': 'Connect GOG', '/settings': 'Connect GOG', '/privacy': 'Who is asked' }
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

test('in rows the prices stand below each other, and whole', async ({ page }) => {
  await openStores(page, { more: [DEAR] })
  const follow = page.getByRole('button', { name: 'Follow' })
  await openDear(page)
  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/game/gog:2')
  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'Library' }).click()
  await page.getByRole('button', { name: 'Rows' }).click()
  const facts = page.locator('.line .fact')
  await expect(facts).toHaveText(['$10059.99 was $10119.99', '$20'])
  await expect(page.locator('.line .mark')).toHaveCount(3)
  await expect(facts.locator('s')).toBeInViewport({ ratio: 1 })
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    const [one, other] = await facts.evaluateAll(facts => facts.map(fact => fact.getBoundingClientRect().left))
    expect(one).toBe(other)
  }
})

test('where a maker asks for support the price leads to the page for it, and the file still comes at one press', async ({ page, context }) => {
  await openStores(page, { more: [BOATS] })
  await withExtension(page)
  await context.route('https://tin-kestrel.itch.io/**', route => route.fulfill({ body: 'The page to pay' }))
  await page.goto('/game/itch:tin-kestrel.paper-boats')
  const ways = page.locator('.cost, .store').getByRole('link', { name: 'Name your price at itch.io', exact: true })
  await expect(ways).toHaveCount(2)
  const beside = page.waitForEvent('popup')
  await ways.first().click()
  await expect(await beside).toHaveURL('https://tin-kestrel.itch.io/paper-boats/purchase')
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.acts').getByRole('button', { name: 'Download' }).click()])
  expect(download.url()).toBe('https://files.test/6.zip')
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const [words, button] = await page.locator('.store').evaluate(store => ['.price a', '.buttons button'].map(query => store.querySelector(query)!.getBoundingClientRect().toJSON()))
    expect(words.right <= button.left || words.bottom <= button.top, `clear of the button at ${width}`).toBe(true)
  }
})

test('on a phone the buttons keep their place when a price gets longer', async ({ page }) => {
  await openStores(page, { more: [BOATS] })
  await withExtension(page)
  const held = Promise.withResolvers<void>()
  await page.route(url => url.pathname === '/own' && decodeURIComponent(url.search).endsWith('/paper-boats'), async route => { await held.promise; return route.fallback() })
  // Wide enough for "Free" beside the buttons.
  await page.setViewportSize({ width: 430, height: 844 })
  await page.goto('/game/itch:tin-kestrel.paper-boats')
  const cost = page.locator('.cost')
  /** In their row, which itself moves down when the words above it get longer. */
  const places = () => page.locator('.acts').evaluate(row => [...row.querySelectorAll(':scope > :not(.cost)')].map(button => {
    const { x, y, width } = button.getBoundingClientRect()
    return [x, y - row.getBoundingClientRect().y, width]
  }))
  await expect(cost).toHaveText('Free')
  const before = await places()
  held.resolve()
  await expect(cost).toHaveText('Name your price at itch.io')
  expect(await places()).toEqual(before)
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

  test('the head leads to every page', async ({ page }) => {
    await openStores(page)
    await page.goto('/game/gog:2')
    const head = page.getByRole('banner')
    for (const name of ['pipe', 'Browse', 'Library', 'Search', 'Settings']) await expect(head.getByRole('link', { name })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('long prices stay inside the window and their cells', async ({ page }) => {
    await openStores(page, { more: [DEAR] })
    await page.goto('/browse?price=on_sale')
    const cell = page.locator('.cell').filter({ hasText: 'Dear Game' })
    await expect(cell.locator('.mark')).toHaveCount(2)
    const [fact, whole] = await cell.evaluate(cell => [cell.querySelector('.fact')!, cell].map(element => element.getBoundingClientRect().toJSON()))
    expect(fact.right).toBeLessThanOrEqual(whole.right)
    expect(fact.bottom).toBeLessThanOrEqual(whole.bottom)
    // The new price is whole, and the old one is not there at all.
    expect(await cell.locator('.fact').evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0)
    await expect(cell.locator('s')).not.toBeInViewport()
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
