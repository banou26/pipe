// Pipe in the frame in which https://fkn.app/app/<name> shows an app, under the rules it had on January 1, 2027.
import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { FAKE } from './ports.ts'
import { openStores } from './stores.ts'

/** FKN takes a link out of the frame when it wants a tab: one that stands in the document, and for a press alone. */
const carryLinks = () => {
  if (parent === window) return
  document.addEventListener('click', event => {
    const link = (event.target as Element).closest('a')
    if (link?.target !== '_blank' || !link.href.startsWith('http')) return
    event.preventDefault()
    if (navigator.userActivation.isActive) void (window as unknown as { carry: (url: string) => Promise<void> }).carry(link.href)
  })
}

const openInFkn = async (page: Page, context: BrowserContext, path: string, stock?: Parameters<typeof openStores>[1]) => {
  const links: string[] = []
  await openStores(page, stock)
  await context.grantPermissions(['local-network-access'], { origin: 'https://fkn.app' })
  await page.exposeFunction('carry', (url: string) => { links.push(url) })
  await page.addInitScript(carryLinks)
  await page.addInitScript(() => { if (parent !== window) localStorage.setItem('fake.extension', 'yes') })
  await page.route('https://fkn.app/app/pipe', route => route.fulfill({
    contentType: 'text/html',
    headers: { 'content-security-policy': `frame-src ${FAKE}` },
    body: `<iframe name="app" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads" src="${FAKE}${path}" style="width: 1200px; height: 680px"></iframe>`,
  }))
  await page.goto('https://fkn.app/app/pipe')
  const app = page.frameLocator('iframe')
  const press = async (system: string) => {
    await app.getByRole('button', { name: 'Files' }).click()
    await app.locator('.file').filter({ hasText: system }).getByRole('button', { name: 'Download' }).click()
  }
  return { app, links, press }
}

test('a file comes through a tab, and Pipe stays', async ({ page, context }) => {
  const { app, links, press } = await openInFkn(page, context, '/game/itch:pixel-works.pixel-1')
  await press('Linux')
  await expect.poll(() => links).toEqual(['https://files.test/300.zip'])
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Pixel 1')
})

test('a file that is kept elsewhere opens beside Pipe', async ({ page, context }) => {
  const { app, links, press } = await openInFkn(page, context, '/game/itch:pixel-works.pixel-1')
  await press('macOS')
  await expect.poll(() => links).toEqual(['https://drive.test/300'])
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Pixel 1')
})

test('a game that a program of the computer starts is had at its store, since a frame starts none', async ({ page, context }) => {
  const { app } = await openInFkn(page, context, '/game/steam:9007', { more: [{ id: 7, title: 'Open Sky', maker: 'Tin Kestrel', steam: [0] }] })
  await expect(app.locator('.acts').getByRole('link')).toHaveText('Get')
  await expect(app.locator('.acts').getByRole('link')).toHaveAttribute('href', 'https://store.steampowered.com/app/9007')
  await page.goto('/game/steam:9007')
  await expect(page.locator('.acts').getByRole('link')).toHaveText('Play')
  await expect(page.locator('.acts').getByRole('link')).toHaveAttribute('href', 'steam://run/9007')
  // With one the browser would leave an empty tab behind.
  await expect(page.locator('.acts').getByRole('link')).not.toHaveAttribute('target')
})

test('a way into GOG with another account opens beside Pipe, which waits for it', async ({ page, context }) => {
  const { app, links } = await openInFkn(page, context, '/library')
  const url = 'https://external-accounts.gog.com/login/providers/google/init'
  await page.route(({ pathname, search }) => pathname === '/relay' && decodeURIComponent(search).startsWith('?https://login.gog.com/login_process/'), route =>
    route.fulfill({ json: route.request().method() === 'POST' ? { process_id: '1', process_init_url: url } : { status: 'in_progress' } }))
  const connect = app.getByRole('button', { name: 'Connect GOG' })
  await connect.evaluate(() => localStorage.removeItem('fake.extension'))
  await connect.click()
  await app.getByRole('button', { name: 'Google' }).click()
  await expect.poll(() => links).toEqual([url])
  await expect(app.getByRole('dialog')).toContainText('Waiting for Google')
})

test('the link to the privacy policy of FKN leaves Pipe standing', async ({ page, context }) => {
  const { app, links } = await openInFkn(page, context, '/privacy')
  await app.getByRole('link', { name: 'its privacy policy' }).click()
  await expect.poll(() => links).toEqual(['https://fkn.app/privacy'])
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Privacy')
})
