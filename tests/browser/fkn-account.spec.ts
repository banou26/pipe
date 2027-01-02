// What somebody with an FKN account finds on each of their devices, and the row for it in Settings.
import type { Locator, Page } from '@playwright/test'
import type { Files } from './fkn.ts'

import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'

test.use({ baseURL: REAL })
test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const rowOf = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) })
const accountOf = (page: Page) => rowOf(page, 'Account')
/** By the whole name that a screen reader gives it. */
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const press = (page: Page, name: string) => button(page, `${name} FKN account`).click()
const games = (page: Page) => page.locator('main').getByRole('link')

const FILE = 'choices/v1.json'
const connected = (on: boolean, at = 1) => ({ 'link gog': { on, at } })
const textWith = (choices: object) => JSON.stringify({ version: 1, choices })
const following = (uri: string, title: string, more = {}) => textWith({ [`follow ${uri}`]: { on: true, at: 1, row: { uri, title } }, ...more })
const put = (files: Files, person: string, text: string) => files.set(`${person} ${FILE}`, { text, stamp: text })
const textOf = (files: Files, person: string) => files.get(`${person} ${FILE}`)?.text

test('a game followed on one device is in the library of another, where a store connected on the first asks for a sign-in', async ({
  page, context, browser,
}) => {
  const files: Files = new Map()
  const { state, fillIn } = await openFkn(context, files)
  state.person = 'ana'
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect.poll(() => textOf(files, 'ana')).toContain('follow gog:2')
  await page.getByRole('link', { name: 'Settings' }).click()
  const window = context.waitForEvent('page')
  await button(page, 'Connect GOG').click()
  await fillIn(await window, 'https://auth.gog.com/', 'https://www.gog.com/on_login_success')
  await expect.poll(() => textOf(files, 'ana')).toContain('link gog')

  const other = await browser.newContext()
  const there = await openFkn(other, files)
  there.state.person = 'ana'
  const phone = await other.newPage()
  await phone.goto('/library')
  await expect(games(phone)).toHaveText([/Harbor/])
  await expect(button(phone, 'Sign in GOG')).toBeVisible()
  // From now on it is there without FKN too.
  there.state.isUnsure = true
  await phone.reload()
  await expect(games(phone)).toHaveText([/Harbor/])
  there.state.isUnsure = false

  // And back: disconnected there, it is signed out of here.
  expect(state.jar).toEqual(['gog.com'])
  await phone.getByRole('link', { name: 'Settings' }).click()
  await button(phone, 'Disconnect GOG').click()
  await expect.poll(() => textOf(files, 'ana')).toMatch(/"link gog":\{"on":false/)
  await page.reload()
  await expect(rowOf(page, 'GOG')).toHaveText('GOGConnect GOG')
  expect(state.jar).toEqual([])
  await other.close()
})

test('the account is connected, unlocked, asked again and disconnected by hand in Settings', async ({ page, context }) => {
  const { state } = await openFkn(context)
  const row = accountOf(page)
  await page.goto('/settings')
  await expect(row).toHaveText('AccountConnect FKN account')
  // Whoever uses the keyboard stays where they are. A key does not wait for the button.
  await expect(row.getByRole('button')).toBeEnabled()
  await row.getByRole('button').press('Enter')
  await expect(row).toHaveText('AccountanaDisconnect FKN account')
  await expect(row.getByRole('button')).toBeFocused()
  await press(page, 'Disconnect')
  await expect(row).toHaveText('AccountConnect FKN account')
  await expect(row.getByRole('button')).toBeEnabled()
  // The second press of a double click.
  await row.getByRole('button').hover()
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.up({ clickCount: 2 })
  await page.waitForTimeout(500)
  expect(state.person).toBeUndefined()

  state.isLocked = true
  await press(page, 'Connect')
  await expect(row).toHaveText('AccountLockedUnlock FKN accountDisconnect FKN account')
  state.isKeyless = true
  await press(page, 'Unlock')
  await expect(page.getByRole('status')).toHaveText('No answer from FKN')
  state.isKeyless = false
  await press(page, 'Unlock')
  await expect(row).toHaveText('AccountanaDisconnect FKN account')
  // Each came with a press.
  expect(state.cards).toEqual([])

  state.isUnsure = true
  await page.reload()
  await expect(row).toHaveText('AccountNo answerRetry FKN accountDisconnect FKN account')
  state.isUnsure = false
  await press(page, 'Retry')
  await expect(row).toHaveText('AccountanaDisconnect FKN account')
})

test('the games do not wait until FKN knows who is there, and Settings has no button for the account until then', async ({ page, context }) => {
  const { state } = await openFkn(context)
  const known = Promise.withResolvers<void>()
  Object.assign(state, { person: 'ana', account: known.promise })
  await page.goto('/browse')
  await expect(page.locator('.grid').getByRole('link', { name: 'Harbor' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(accountOf(page)).toHaveText('Account')
  await expect(accountOf(page).getByRole('button')).toHaveCount(0)
  known.resolve()
  await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
  await expect(accountOf(page).getByRole('button')).toBeEnabled()
})

test('a long name leaves the word before it where it was, also on a phone', async ({ page, context }) => {
  const { state } = await openFkn(context)
  state.person = 'somebody-with-a-name-of-more-than-forty-letters'
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings')
  await expect(accountOf(page)).toContainText(state.person)
  const leftOf = async (word: string) => (await page.getByText(word, { exact: true }).boundingBox())!.x
  expect(await leftOf('Account')).toBe(await leftOf('Extension'))
})

test('whoever disconnects keeps what this browser has, and another person finds none of it, in any tab', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  put(files, 'ben', following('gog:1', 'Moon Garden'))
  state.person = 'ana'
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect.poll(() => textOf(files, 'ana')).toContain('follow gog:2')
  const hers = textOf(files, 'ana')
  const other = await context.newPage()
  await other.goto('/library')
  await expect(games(other)).toHaveText([/Harbor/])

  await page.getByRole('link', { name: 'Settings' }).click()
  await press(page, 'Disconnect')
  await expect(accountOf(page)).toHaveText('AccountConnect FKN account')
  await expect(games(other)).toHaveText([/Harbor/])

  state.comes = 'ben'
  await press(page, 'Connect')
  await expect(games(other)).toHaveText([/Moon Garden/])
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await page.getByRole('link', { name: 'Library' }).click()
  await expect(games(page)).toHaveText([/Moon Garden/])
  expect([textOf(files, 'ana'), textOf(files, 'ben')]).toEqual([hers, following('gog:1', 'Moon Garden')])
})

test('a choice that another tab is busy with while somebody else comes is not theirs', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  state.person = 'ana'
  const other = await context.newPage()
  await other.goto('/game/gog:2')
  await expect(other.getByRole('button', { name: 'Follow' })).toBeVisible()
  await page.goto('/settings')
  await press(page, 'Disconnect')
  await expect(accountOf(page)).toHaveText('AccountConnect FKN account')
  state.comes = 'ben'
  // Its worker has the choice, and the page does not come to keep it.
  const busy = other.evaluate(() => {
    document.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click()
    return new Promise<void>(resolve => {
      setTimeout(() => {
        const end = Date.now() + 2_500
        while (Date.now() < end);
        resolve()
      })
    })
  }).catch(() => {})
  await press(page, 'Connect')
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await busy
  await other.getByRole('link', { name: 'Library' }).click()
  await expect(other.getByText('No games')).toBeVisible()
  await press(page, 'Disconnect')
  await expect(accountOf(page)).toHaveText('AccountConnect FKN account')
  state.comes = 'ana'
  await press(page, 'Connect')
  await expect(games(other)).toHaveText([/Harbor/])
  await expect.poll(() => textOf(files, 'ana')).toContain('follow gog:2')
  expect(textOf(files, 'ben')).toBeUndefined()
})

test('FKN is not told to keep the sign-in of the one before at a store for whoever is there now', async ({ page, context }) => {
  const { state } = await openFkn(context)
  const known = Promise.withResolvers<void>()
  Object.assign(state, { person: 'ben', account: known.promise, jar: ['gog.com'] })
  await page.addInitScript(hers => {
    if (localStorage.length) return
    localStorage.setItem('pipe.account', 'id-of-ana')
    localStorage.setItem('pipe.choices id-of-ana', hers)
  }, following('gog:2', 'Harbor', connected(true)))
  await page.goto('/settings')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGanaDisconnect GOG')
  // Time enough to tell it.
  await page.waitForTimeout(1_000)
  known.resolve()
  await expect(rowOf(page, 'GOG')).toHaveText('GOGConnect GOG')
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  expect(state).toMatchObject({ kept: [], jar: [] })
})

test('nobody is let in at a store as the one before whom FKN could not sign out', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  for (const person of ['ana', 'ben']) put(files, person, textWith(connected(true)))
  Object.assign(state, { person: 'ana', comes: 'ben', jar: ['gog.com', 'itch.io'] })
  await page.goto('/settings')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGanaDisconnect GOG')
  state.isStuck = () => true
  state.kept = []
  await press(page, 'Disconnect')
  await press(page, 'Connect')
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGNo answerRetry GOGDisconnect GOG')
  await button(page, 'Connect itch.io').click()
  await expect(page.getByRole('status')).toHaveText('Could not sign out of itch.io')
  expect(context.pages()).toHaveLength(1)

  state.isStuck = () => false
  await button(page, 'Retry GOG').click()
  await expect(rowOf(page, 'GOG')).toHaveText('GOGSign in GOGDisconnect GOG')
  const window = context.waitForEvent('page')
  const connect = button(page, 'Connect itch.io')
  await connect.click()
  // While she is signed out there, and the window comes after that.
  expect(await connect.getAttribute('aria-disabled')).toBe('true')
  await (await window).close()
  expect(state).toMatchObject({ jar: [], kept: [] })
})

test('nobody signs in at a store before the one before is signed out there, however long that takes', async ({ page, context }) => {
  const { state, fillIn } = await openFkn(context)
  Object.assign(state, { person: 'ana', comes: 'ben', jar: ['gog.com'] })
  await page.goto('/settings')
  await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
  const out = Promise.withResolvers<void>()
  state.clearsAfter = [out.promise, out.promise, out.promise]
  await press(page, 'Disconnect')
  await press(page, 'Connect')
  await expect.poll(() => state.clears).toBe(3)
  await button(page, 'Connect GOG').click()
  // Time enough for a second one, which would be quicker.
  await page.waitForTimeout(1_000)
  expect(context.pages()).toHaveLength(1)
  const window = context.waitForEvent('page')
  out.resolve()
  await window
  // Once for each store, and not again for the press.
  expect(state).toMatchObject({ jar: [], clears: 3 })
  await fillIn(await window, 'https://auth.gog.com/', 'https://www.gog.com/on_login_success')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGanaDisconnect GOG')
  expect(state.jar).toEqual(['gog.com'])
})

test('until the one before is signed out of Steam a sign-out at GOG goes on to it, whatever the new one has connected', async ({ page, context }) => {
  const { state } = await openFkn(context)
  Object.assign(state, { person: 'ana', comes: 'ben', jar: ['gog.com', 'google.com', 'steampowered.com', 'steamcommunity.com', 'steam.tv'] })
  await page.addInitScript(both => {
    if (!localStorage.length) for (const [name, text] of Object.entries({ 'pipe.account': 'id-of-ana', 'pipe.choices id-of-ana': both, 'pipe.choices id-of-ben': both })) localStorage.setItem(name, text)
  }, textWith({ ...connected(true), 'link steam': { on: true, at: 1 } }))
  await page.goto('/settings')
  await expect(rowOf(page, 'Steam')).toHaveText('SteamConnectedDisconnect Steam')
  // GOG does not name this host of Steam's.
  state.isStuck = domains => domains.includes('login.steampowered.com')
  await press(page, 'Disconnect')
  await press(page, 'Connect')
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGSign in GOGDisconnect GOG')
  await expect(rowOf(page, 'Steam')).toHaveText('SteamNo answerRetry SteamDisconnect Steam')
  expect(state.jar).toEqual([])
})

test('a Steam that was connected on another device stays when GOG was disconnected there', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  put(files, 'ana', textWith({ ...connected(false, 2), 'link steam': { on: true, at: 2 } }))
  // FKN has brought the sign-in at Steam from there.
  Object.assign(state, { person: 'ana', jar: ['gog.com', 'steampowered.com'] })
  await page.addInitScript(mine => {
    if (!localStorage.length) for (const [name, text] of Object.entries({ 'pipe.account': 'id-of-ana', 'pipe.choices id-of-ana': mine })) localStorage.setItem(name, text)
  }, textWith(connected(true)))
  await page.goto('/settings')
  await expect(rowOf(page, 'GOG')).toHaveText('GOGConnect GOG')
  await expect(rowOf(page, 'Steam')).toHaveText('SteamConnectedDisconnect Steam')
  expect(state.jar).toEqual(['steampowered.com'])
})

const NAMED: [when: string, state: object][] = [
  ['at once', {}], ['a moment later', { isEager: true }], ['only when asked again', { isUnsure: true }], ['once their key is there', { isLocked: true }],
]
for (const [when, late] of NAMED) {
  test(`what a sign-in left here in the middle stays when somebody has connected that store on another device, and FKN names them ${when}`, async ({ page, context }) => {
    const files: Files = new Map()
    const { state } = await openFkn(context, files)
    put(files, 'ana', textWith({ ...connected(true), 'link steam': { on: true, at: 1 } }))
    Object.assign(state, { person: 'ana', jar: ['gog.com', 'steampowered.com'], ...late })
    await page.addInitScript(() => { if (!localStorage.length) localStorage.setItem('pipe.begun gog', 'yes') })
    await page.goto('/settings')
    // Time enough for a sign-out.
    await page.waitForTimeout(1_000)
    Object.assign(state, { isUnsure: false, isLocked: false })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(rowOf(page, 'GOG')).toHaveText('GOGanaDisconnect GOG')
    await expect(rowOf(page, 'Steam')).toHaveText('SteamConnectedDisconnect Steam')
    expect(state.jar).toEqual(['gog.com', 'steampowered.com'])
  })
}

test('a tab of the one before that takes long to load anew signs the next person out of nothing', async ({ page, context }) => {
  const { state, fillIn } = await openFkn(context)
  Object.assign(state, { person: 'ana', comes: 'ben' })
  await page.goto('/settings')
  await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
  const gog = context.waitForEvent('page')
  await button(page, 'Connect GOG').click()
  const [startsAnew, loading] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  await page.route('**/settings', async route => {
    startsAnew.resolve()
    await loading.promise
    await route.fallback()
  })
  const other = await context.newPage()
  // Pipe waits half a minute for the sign-in of a tab that sleeps.
  await other.addInitScript(() => {
    const later = AbortSignal.timeout.bind(AbortSignal)
    AbortSignal.timeout = ms => later(ms / 20)
  })
  await other.goto('/settings')
  await press(other, 'Disconnect')
  await press(other, 'Connect')
  await startsAnew.promise
  const steam = context.waitForEvent('page')
  await button(other, 'Connect Steam').click()
  await fillIn(await steam, 'https://store.steampowered.com/login/', 'https://store.steampowered.com/')
  await expect(rowOf(other, 'Steam')).toHaveText('SteamConnectedDisconnect Steam')
  await (await gog).close()
  // Time enough for a sign-out.
  await other.waitForTimeout(1_000)
  expect(state.jar).toEqual(['steampowered.com'])
  loading.resolve()
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
})

test('a late answer of Steam lets nobody in as the one before, also where the page that asked takes long to load anew', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  for (const person of ['ana', 'ben']) put(files, person, textWith({ 'link steam': { on: true, at: 1 } }))
  const [nextDay, startsAnew, loading] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  Object.assign(state, { person: 'ana', comes: 'ben', jar: ['steampowered.com'], isDayOver: true, nextDay: nextDay.promise })
  await page.goto('/settings')
  await expect.poll(() => state.asked).toContain('store.steampowered.com/login/settoken')
  await page.route('**/settings', async route => {
    startsAnew.resolve()
    await loading.promise
    await route.fallback()
  })
  const other = await context.newPage()
  await other.goto('/settings')
  await press(other, 'Disconnect')
  await press(other, 'Connect')
  await startsAnew.promise
  nextDay.resolve()
  // Time enough for the answer to come in, which would let ana in again.
  await other.waitForTimeout(500)
  expect(state.isDayOver).toBe(true)
  loading.resolve()
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await expect(rowOf(page, 'Steam')).toHaveText('SteamSign in SteamDisconnect Steam')
})

test('whoever is back never sees the games that the one before owns', async ({ page, context }) => {
  const { state } = await openFkn(context)
  Object.assign(state, { person: 'ana', comes: 'ben', jar: ['gog.com'] })
  await context.addInitScript(both => {
    if (!localStorage.length) for (const [name, text] of Object.entries({ 'pipe.account': 'id-of-ana', 'pipe.choices id-of-ana': both, 'pipe.choices id-of-ben': both })) localStorage.setItem(name, text)
    const seen: string[] = []
    new MutationObserver(() => { seen.push(...[...document.querySelectorAll('main a')].map(link => link.textContent)) }).observe(document, { childList: true, subtree: true })
    Object.assign(window, { seen })
  }, textWith(connected(true)))
  const other = await context.newPage()
  await other.goto('/library')
  const seen = () => other.evaluate(() => (window as unknown as { seen: string[] }).seen.join())
  await expect.poll(seen).toContain('Moon Garden')
  await page.goto('/settings')
  await press(page, 'Disconnect')
  await press(page, 'Connect')
  await expect(accountOf(page)).toHaveText('AccountbenDisconnect FKN account')
  await expect(button(other, 'Sign in GOG')).toBeVisible()
  expect(await seen()).not.toContain('Moon Garden')
})

test('whoever connects their first account in one tab loses nothing in another one, and has what was chosen in both', async ({ page, context }) => {
  const files: Files = new Map()
  await openFkn(context, files)
  await page.goto('/settings')
  const other = await context.newPage()
  await other.goto('/game/gog:2')
  await other.getByRole('button', { name: 'Follow' }).click()
  for (const tab of [page, other]) await tab.evaluate(() => { document.body.dataset.isSame = 'yes' })
  await press(page, 'Connect')
  await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
  await expect.poll(() => textOf(files, 'ana')).toContain('"follow gog:2":{"on":true')
  await other.getByRole('button', { name: 'Follow' }).click()
  await expect.poll(() => textOf(files, 'ana')).toContain('"follow gog:2":{"on":false')
  for (const tab of [page, other]) await expect(tab.locator('body')).toHaveAttribute('data-is-same', 'yes')
})

test('what somebody chose without an account is theirs also where FKN names them before the worker is through', async ({ page, context }) => {
  const { state } = await openFkn(context)
  await page.goto('/game/gog:2')
  await page.getByRole('button', { name: 'Follow' }).click()
  await expect(page.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'true')
  Object.assign(state, { person: 'ana', isEager: true, isLocked: true })
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype
    Worker.prototype.postMessage = function (...words: unknown[]) { setTimeout(() => postMessage.apply(this, words as never), 500) }
  })
  await page.goto('/settings')
  await expect(accountOf(page)).toHaveText('AccountLockedUnlock FKN accountDisconnect FKN account')
  await page.goto('/library')
  await expect(games(page)).toHaveText([/Harbor/])
})

test('a store that was disconnected on another device while somebody signs in to it in another tab stays connected', async ({ page, context }) => {
  const files: Files = new Map()
  const { state, fillIn } = await openFkn(context, files)
  put(files, 'ana', textWith(connected(true)))
  state.person = 'ana'
  await page.goto('/settings')
  const other = await context.newPage()
  await other.goto('/privacy')
  const window = context.waitForEvent('page')
  await button(page, 'Sign in GOG').click()
  put(files, 'ana', textWith(connected(false, 2)))
  // They are in, and still read the card of FKN.
  state.isReading = true
  await fillIn(await window, 'https://auth.gog.com/', 'https://www.gog.com/on_login_success')
  await expect.poll(() => state.cards).toHaveLength(1)
  const reads = state.reads.length
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => state.reads.length).toBe(reads + 1)
  // It would take FKN as long to sign them out.
  await page.waitForTimeout(1_000)
  state.isReading = false
  await expect(rowOf(page, 'GOG')).toHaveText('GOGanaDisconnect GOG')
  await expect.poll(() => textOf(files, 'ana')).toContain('"link gog":{"on":true')
  expect(state.jar).toEqual(['gog.com'])
})

const NEW_DEVICES: [what: string, text: string, shown: (page: Page) => Locator][] = [
  ['show a game at once', following('gog:2', 'Harbor', connected(true)), page => page.getByRole('region', { name: 'Your games' }).getByRole('link', { name: 'Harbor' })],
  ['lead to the sign-in of a store', textWith(connected(true)), page => button(page, 'Sign in GOG')],
]
for (const [what, text, shown] of NEW_DEVICES) {
  test(`on a new device "Your games" keep their place on the first page when the account connects a store, and ${what}`, async ({ page, context }) => {
    const files: Files = new Map()
    const { state } = await openFkn(context, files)
    put(files, 'ana', text)
    const known = Promise.withResolvers<void>()
    Object.assign(state, { person: 'ana', account: known.promise })
    await page.goto('/')
    await expect(button(page, 'Connect GOG')).toBeVisible()
    await page.evaluate(() => {
      const look = () => { if (![...document.querySelectorAll('h2')].some(({ textContent }) => textContent === 'Your games')) document.body.dataset.isLost = 'true' }
      new MutationObserver(look).observe(document.querySelector('main')!, { childList: true, subtree: true })
    })
    known.resolve()
    await expect(shown(page)).toBeVisible()
    await expect(button(page, 'Connect GOG')).toHaveCount(0)
    await expect(page.locator('body')).not.toHaveAttribute('data-is-lost')
  })
}

test('what was chosen elsewhere comes when somebody is back at the page, or back online', async ({ page, context }) => {
  const files: Files = new Map()
  const { state } = await openFkn(context, files)
  state.person = 'ana'
  await page.goto('/library')
  await expect(page.getByText('No games')).toBeVisible()
  await expect.poll(() => state.reads.length).toBe(1)
  put(files, 'ana', following('gog:2', 'Harbor'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(games(page)).toHaveText([/Harbor/])
  put(files, 'ana', following('gog:1', 'Moon Garden'))
  await context.setOffline(true)
  await context.setOffline(false)
  await expect(games(page)).toHaveText([/Harbor/, /Moon Garden/])
})

test('two tabs ask for the file one after the other', async ({ page, context }) => {
  const { state } = await openFkn(context)
  state.person = 'ana'
  const read = Promise.withResolvers<void>()
  state.file = read.promise
  const other = await context.newPage()
  for (const tab of [page, other]) await tab.goto('/settings')
  await expect.poll(() => state.reads.length).toBe(1)
  // Time enough for a second one.
  await page.waitForTimeout(1_000)
  expect(state.reads).toHaveLength(1)
  read.resolve()
  for (const tab of [page, other]) await expect(accountOf(tab)).toHaveText('AccountanaDisconnect FKN account')
  expect(state.reads).toHaveLength(2)
})

const LOCKLESS: [browser: string, takeAway: () => void][] = [
  // As Chrome has it for a site whose data somebody blocks.
  ['refuses its locks', () => { LockManager.prototype.request = () => Promise.reject(new DOMException('Access is denied', 'SecurityError')) }],
  ['knows no locks', () => { Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }) }],
]
for (const [browser, takeAway] of LOCKLESS) {
  test(`a browser that ${browser} has the account all the same, and every choice goes there`, async ({ page, context }) => {
    const files: Files = new Map()
    const { state } = await openFkn(context, files)
    state.person = 'ana'
    await page.addInitScript(takeAway)
    await page.goto('/settings')
    await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
    await page.goto('/game/gog:2')
    await expect.poll(() => state.reads.length).toBe(2)
    await page.getByRole('button', { name: 'Follow' }).click()
    await expect.poll(() => textOf(files, 'ana')).toContain('follow gog:2')
  })
}

test('a tab that a phone has put to sleep in the middle of its turn, a sign-out or a renewal stops no other one', async ({ page, context }) => {
  const { state } = await openFkn(context)
  Object.assign(state, { person: 'ana', jar: ['itch.io'] })
  await page.goto('/privacy')
  await page.evaluate(() => { for (const name of ['pipe.account', 'pipe.sign-in itch', 'pipe.renew itch']) void navigator.locks.request(name, () => new Promise(() => {})) })
  const other = await context.newPage()
  await other.addInitScript(() => {
    const later = AbortSignal.timeout.bind(AbortSignal)
    AbortSignal.timeout = ms => later(ms / 20)
  })
  await other.goto('/settings')
  await expect(accountOf(other)).toHaveText('AccountanaDisconnect FKN account')
  await button(other, 'Connect itch.io').click()
  await button(other, 'Disconnect itch.io').click()
  await expect(button(other, 'Connect itch.io')).toBeVisible()
})

test('a Disconnect that FKN does not hear of is told after ten seconds', async ({ page, context }) => {
  const { state } = await openFkn(context)
  state.person = 'ana'
  await page.clock.install()
  await page.goto('/settings')
  await expect(accountOf(page)).toHaveText('AccountanaDisconnect FKN account')
  // FKN's hidden page is gone, and no new one comes.
  await context.route('https://fkn.app/**', route => route.abort())
  await page.evaluate(() => { for (const iframe of document.querySelectorAll('iframe')) iframe.remove() })
  await press(page, 'Disconnect')
  await page.clock.fastForward(10_000)
  await expect(page.getByRole('status')).toHaveText('Could not sign out of FKN')
})
