// A game that plays in the page.
import type { Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { openStores } from './stores.ts'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** Opens a game of itch.io, whose frame then shows `game`. */
const play = async (page: Page, game = 'The game') => {
  await openStores(page)
  await page.addInitScript(() => localStorage.setItem('fake.extension', 'yes'))
  await page.route(url => url.pathname === '/own', route => route.fulfill({ contentType: 'text/html', body: readFileSync(new URL('../fixtures/itch/page-funkin.html', import.meta.url), 'utf8') }))
  await page.route('https://ninja-muffin24.itch.io/funkin/data.json', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { id: 792778, title: 'Friday Night Funkin\'', links: { self: 'https://ninja-muffin24.itch.io/funkin' }, tags: [], authors: [] },
  }))
  await page.route('https://itch.io/embed-upload/**', route => route.fulfill({ contentType: 'text/html', body: game }))
  await page.goto('/game/itch:ninja-muffin24.funkin')
  await page.locator('.acts').getByRole('button', { name: 'Play' }).click()
  return page.frameLocator('.dialog-play iframe')
}

test('a game fills the screen at a press', async ({ page }) => {
  await play(page)
  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('IFRAME')
})

test('a key goes to the game at once', async ({ page }) => {
  const game = await play(page, '<p>The game</p><script>addEventListener("keydown", ({ key }) => { document.querySelector("p").textContent = key })</script>')
  await expect(game.locator('p')).toHaveText('The game')
  await page.keyboard.press('ArrowUp')
  await expect(game.locator('p')).toHaveText('ArrowUp')
})

test('nothing offers the full screen where the browser has it for films alone, as on an iPhone', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) Reflect.deleteProperty(Element.prototype, name)
    for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Reflect.deleteProperty(Document.prototype, name)
  })
  const game = await play(page)
  await expect(game.locator('body')).toHaveText('The game')
  await expect(page.getByRole('button', { name: 'Full screen' })).toHaveCount(0)
})

test('a game keeps its scores and opens its links beside Pipe, and cannot go elsewhere in the place of Pipe', async ({ page, context }) => {
  await context.route('https://elsewhere.test/', route => route.fulfill({ contentType: 'text/html', body: 'Elsewhere' }))
  const game = await play(page, `
    <p><script>localStorage.setItem('score', 7); document.write(origin + ' ' + localStorage.getItem('score'))</script></p>
    <a href="https://elsewhere.test/" target="_blank">Community</a>
    <button onclick="try { top.location = 'https://elsewhere.test/' } catch { this.textContent = 'Still here' }">Leave</button>`)
  await expect(game.locator('p')).toHaveText('https://itch.io 7')
  const link = game.getByRole('link', { name: 'Community' })
  // Until the frame of another site has drawn, a browser gives a press there to the page around it.
  await expect(async () => {
    await link.hover()
    expect(await link.evaluate(one => one.matches(':hover'))).toBe(true)
  }).toPass()
  const beside = page.waitForEvent('popup')
  await link.click()
  await expect((await beside).locator('body')).toHaveText('Elsewhere')
  await game.getByRole('button', { name: 'Leave' }).click()
  await expect(game.getByRole('button', { name: 'Still here' })).toBeVisible()
})
