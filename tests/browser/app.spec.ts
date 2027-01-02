import { expect, test } from '@playwright/test'

import { DEAR, openStores } from './stores.ts'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

test('the shelves fill from every store, and a game that all of them have stands there once', async ({ page }) => {
  await openStores(page, { more: [DEAR] })
  await page.goto('/')
  const popular = page.getByRole('region', { name: 'Popular' })
  const shared = popular.getByRole('link', { name: 'Moon Garden' })
  await expect(shared).toHaveCount(1)
  await expect(shared).toHaveAccessibleName(/itch\.io \$4\.99, GOG \$9\.99, Steam \$12\.99 \$4\.99 was \$14\.99$/)
  await expect(popular.getByRole('link', { name: 'Knight 2' }).first()).toContainText('$19.99')
  await expect(popular.getByRole('link', { name: 'Pixel 1' }).first()).toContainText('Free')
  // Moon Garden and Lanterns are on sale too, but stand in the shelf above.
  await expect(page.getByRole('region', { name: 'On sale' }).locator('.cell')).toHaveText([/Dear Game/])
})

test('the page of a game compares its stores, opens its files, and lets one of them go and come back', async ({ page }) => {
  await openStores(page)
  await page.goto('/')
  await page.getByRole('region', { name: 'Popular' }).getByRole('link', { name: 'Moon Garden' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Moon Garden')
  await expect(page).toHaveTitle('Moon Garden - Pipe')
  const rows = page.locator('.store-rows > li')
  await expect(rows).toHaveText([/itch\.io/, /GOG.*90%/, /Steam.*93%/])
  await expect(page.locator('.acts').getByRole('link', { name: 'Buy' })).toHaveAttribute('href', 'https://hollow-kettle.itch.io/moon-garden')

  await rows.nth(1).getByRole('button', { name: 'Files' }).click()
  await expect(rows.nth(1).locator('.file').filter({ hasText: 'Linux' })).toContainText('471 MB')
  await expect(rows.nth(1).getByRole('button', { name: 'Download' })).toHaveCount(0)

  await rows.nth(1).getByRole('button', { name: 'More at GOG' }).click()
  await page.getByRole('button', { name: 'Separate' }).click()
  await expect(rows).toHaveCount(2)
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(3)
})

test('a film that is a file plays in the page, large, and steps aside for the next picture', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/steam:9003')
  await page.getByRole('button', { name: 'Video 1' }).click()
  const dialog = page.getByRole('dialog', { name: 'Lanterns' })
  await expect(dialog.locator('video source')).toHaveCount(2)
  expect(await dialog.locator('video source').evaluateAll(all => all.map(source => source.getAttribute('src')!.replace(/^.*\//, '')))).toEqual(['hls_264_master.m3u8', 'microtrailer.webm'])
  // The film winds itself with the arrow keys while it has the focus.
  await dialog.locator('video').focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog).toContainText('1 / 2')
  await dialog.getByRole('button', { name: 'Close' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog.locator('video')).toHaveCount(0)
  await expect(dialog.getByRole('img', { name: 'Screenshot 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('a file comes to the browser, and one that is kept elsewhere opens beside Pipe', async ({ page, context }) => {
  await openStores(page)
  await context.route('https://drive.test/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Drive</title>' }))
  await page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
  await page.goto('/game/itch:pixel-works.pixel-1')
  await page.getByRole('button', { name: 'Files' }).click()
  const press = (system: string) => page.locator('.file').filter({ hasText: system }).getByRole('button', { name: 'Download' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), press('Linux')])
  expect(download.url()).toBe('https://files.test/300.zip')
  const [beside] = await Promise.all([page.waitForEvent('popup'), press('macOS')])
  await expect(beside).toHaveURL('https://drive.test/300')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pixel 1')
})

test('two entries are joined by hand, and parted again', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Join with' }).click()
  const dialog = page.getByRole('dialog', { name: 'Join with' })
  await dialog.getByRole('searchbox').fill('knight 7')
  await dialog.getByRole('searchbox').press('Enter')
  await dialog.getByRole('checkbox', { name: 'Knight 7' }).check()
  await dialog.getByRole('button', { name: 'Join' }).click()
  const rows = page.locator('.store-rows > li')
  await expect(rows).toHaveCount(2)
  await page.reload()
  await expect(rows).toHaveCount(2)
  await page.getByRole('button', { name: 'More at GOG' }).last().click()
  await page.getByRole('button', { name: 'Separate' }).click()
  await expect(rows).toHaveCount(1)
})

test('Undo parts what was joined, and its line leaves with the press', async ({ page }) => {
  await openStores(page)
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Join with' }).click()
  const dialog = page.getByRole('dialog', { name: 'Join with' })
  await dialog.getByRole('searchbox').fill('knight 7')
  await dialog.getByRole('checkbox', { name: 'Knight 7' }).check()
  await dialog.getByRole('button', { name: 'Join' }).click()
  const [rows, line] = [page.locator('.store-rows > li'), page.locator('.toasts p')]
  await expect(rows).toHaveCount(2)
  await line.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(1)
  await expect(line).toHaveCount(0)
})

test('a search shows what it finds, and a store that needs the extension asks for it', async ({ page }) => {
  await openStores(page)
  await page.goto('/')
  await expect(page.getByRole('searchbox')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('moon gar')
  await expect(page).toHaveURL(/\/search\?q=moon%20gar$/)
  const found = page.locator('.grid').getByRole('link')
  await expect(found).toHaveCount(1)
  await expect(found.getByRole('img', { name: 'GOG $9.99, Steam $12.99' })).toBeVisible()
  // The refusal is made in the page and read in the worker: its name has to survive the way there.
  const note = page.getByRole('listitem').filter({ hasText: 'itch.io' })
  await note.getByRole('button', { name: 'Get the extension' }).click()
  await expect(found.getByRole('img', { name: 'itch.io $4.99, GOG $9.99, Steam $12.99' })).toBeVisible()
  await expect(note).toBeHidden()
})

test('an account brings its games, which can be filed, followed and hidden, and takes them along', async ({ page }) => {
  await openStores(page, { library: [1, 100, 102] })
  await page.goto('/library?tab=none')
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  const games = page.locator('main').getByRole('link')
  await expect(games).toHaveText([/Knight 1/, /Knight 3/, /Moon Garden/])
  await expect(page.getByRole('button', { name: 'Owned 3' })).toBeVisible()

  await games.nth(0).click()
  await expect(page.locator('.cost')).toHaveText('Owned')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Hide' }).click()
  await expect(page.getByRole('status')).toContainText('Hidden')
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect(page.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/library')
  await expect(games).toHaveText([/Harbor.*\$20/, /Knight 3/, /Moon Garden/])
  await page.getByRole('button', { name: 'Hidden 1' }).click()
  await expect(games).toHaveText([/Knight 1/])
  await page.getByRole('button', { name: 'All 3' }).click()
  await page.getByRole('button', { name: 'Rows' }).click()
  await page.reload()
  await expect(page.locator('.lines').getByRole('link')).toHaveCount(3)

  await page.getByRole('link', { name: 'Settings' }).click()
  const store = page.getByRole('listitem').filter({ hasText: 'GOG' })
  await expect(store).toContainText('ana')
  await store.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('link', { name: 'Library' }).click()
  await expect(games).toHaveText([/Harbor/])
})

test('a game that left Steam stands in the library as GOG knows it, and no product is asked for twice', async ({ page }) => {
  const { asked } = await openStores(page, { steam: [90, 91, 9003, 224060] })
  const numbers = () => asked.flatMap(address => /gamesdb.*\/steam\/external_releases\/(\d+)/.exec(address)?.[1] ?? [])
  let failed = 0
  await page.route(/external_releases%2F91$/, route => { failed++; return route.fulfill({ status: 500, body: '' }) })
  // An earlier Pipe asked for one of them, and knew less of what a game is.
  await page.goto('/privacy')
  await page.evaluate(async () => (await caches.open('pipe')).put('/library/steam.json', Response.json([{ uri: 'steam:90', title: '' }])))
  await page.goto('/library')
  await page.getByRole('button', { name: 'Connect Steam' }).click()
  const games = page.locator('main').getByRole('link')
  await expect(games).toHaveText([/Deadpool/, /Lanterns/])
  await expect(games.first().locator('img')).toHaveAttribute('src', /^https:\/\/images\.gog-statics\.com\//)
  await games.first().click()
  await expect(page.locator('.cost')).toHaveText('Owned')
  await expect(page.locator('.acts').getByRole('link', { name: 'Play' })).toHaveAttribute('href', 'steam://run/224060')
  expect([numbers(), failed]).toEqual([['90', '224060'], 1])

  // Only the one without an answer is asked for again.
  await page.goto('/library')
  await expect.poll(() => failed).toBe(2)
  await expect(games).toHaveText([/Deadpool/, /Lanterns/])
  expect(numbers()).toEqual(['90', '224060'])

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('pipe.2')).match('/library/steam.json'))!.json())).toEqual([])
  expect(await page.evaluate(() => caches.keys())).toEqual(['pipe.2'])
})

test('a library without a game has nothing to choose among, and offers the stores that are not connected', async ({ page }) => {
  await openStores(page, { library: [] })
  await page.goto('/library')
  const connect = page.getByRole('button', { name: /^Connect/ })
  await expect(connect).toHaveText(['Connect GOG', 'Connect Steam', 'Connect itch.io'])
  await expect(page.getByRole('group')).toHaveCount(0)
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  await expect(connect).toHaveText(['Connect Steam', 'Connect itch.io'])
})

test('a list goes on as one scrolls, and stands where it was when one comes back', async ({ page }) => {
  await openStores(page)
  await page.goto('/browse')
  const cells = page.locator('.grid').getByRole('link')
  await expect(cells).toHaveCount(72)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(cells).toHaveCount(123)
  const last = page.getByRole('link', { name: 'Pixel 58' })
  await last.scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => scrollY)
  await last.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pixel 58')
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.goBack()
  await expect(last).toBeInViewport()
  expect(await page.evaluate(() => scrollY)).toBe(before)
  // A ring around it would tell somebody with a mouse nothing.
  await page.waitForTimeout(200)
  await expect(last).not.toBeFocused()
})

test('the words over a list change what it shows, and the address says so', async ({ page }) => {
  const { asked } = await openStores(page)
  await page.goto('/')
  const browse = page.getByRole('navigation').getByRole('link', { name: 'Browse' })
  await browse.click()
  await expect(browse).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.grid').getByRole('link')).toHaveCount(72)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(page).toHaveURL(/\/browse\?pages=2$/)
  await page.getByLabel('Price').selectOption('Free')
  await expect(page).toHaveURL(/\/browse\?price=free$/)
  await page.getByRole('button', { name: 'GOG' }).click()
  await expect(page).toHaveURL(/\/browse\?price=free&store=gog$/)
  await expect(page.locator('.grid').getByRole('link')).toHaveCount(12)
  await page.getByLabel('Genre').selectOption('Strategy')
  await expect.poll(() => asked.some(address => /catalog\.gog\.com.*genres=in%3Astrategy/.test(address))).toBe(true)
})

// A game's page asks its own store first, and the others by its title once that is known.
for (const isLeft of [true, false]) {
  test(`${isLeft ? 'a page that was left asks no more' : 'a page that stays asks on'}`, async ({ page }) => {
    const { asked, release } = await openStores(page, { hold: /moon-garden\/data\.json/ })
    await page.goto('/game/itch:hollow-kettle.moon-garden')
    await expect.poll(() => asked.some(address => address.includes('moon-garden/data.json'))).toBe(true)
    if (isLeft) await page.getByRole('link', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible({ visible: isLeft })
    release()
    await page.waitForTimeout(1_000)
    expect(asked.some(address => address.includes('query='))).toBe(!isLeft)
  })
}

test('nothing is wider than a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openStores(page, { library: [1, 100] })
  for (const [path, name] of [['/', 'Popular'], ['/browse', 'Moon Garden'], ['/search?q=moon', 'Moon Garden'], ['/library', 'Connect GOG'], ['/game/gog:1', 'Requirements'], ['/game/steam:9003', 'Lanterns'], ['/settings', 'Stores']]) {
    await page.goto(path!)
    await expect(page.getByText(name!).first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390)
  }
})
