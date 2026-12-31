// Pipe as fkn.app starts it from npm: package.json's `main` in a document with nothing else, on an origin that has the files
// of the package and no others, under the policy that comes from `fkn.network` (fkn-client, sandbox/src, January 1, 2027).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const { main, fkn: { network } } = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as { main: string, fkn: { network: string[] } }
const PIPE = 'https://pipe.test'
const SITES = network.map(host => `https://${host}`).join(' ')
const POLICY = `default-src 'self' data: blob: ${SITES}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' ${SITES}; worker-src 'self'; frame-src 'self' https://fkn.app ${SITES}; object-src 'none'; base-uri 'self'`
const DOCUMENT = `<!doctype html><html lang="en"><head><title>FKN Sandbox</title><style>html, body { margin: 0; height: 100%; box-sizing: border-box;
  color-scheme: light dark; background: light-dark(#f3f4f6, #141619); color: light-dark(#15181c, #eceef1); font: 500 15px/1.4 system-ui, sans-serif }</style></head>
  <body><script type="module" src="/${main}"></script></body></html>`

test('Pipe starts from its package, at any address and with its own look', async ({ page, context }) => {
  const [{ files }] = Object.values(JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))) as [{ files: { path: string }[] }]
  const packed = new Set(files.map(({ path }) => `/${path}`))
  const [missing, refused, errors]: string[][] = [[], [], []]
  page.on('pageerror', ({ message }) => errors!.push(message))
  page.on('console', message => { if (/Content Security Policy/.test(message.text())) refused!.push(message.text()) })
  await openFkn(context)
  await context.route(`${PIPE}/**`, route => {
    const { pathname } = new URL(route.request().url())
    const headers = { 'content-security-policy': POLICY }
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html', headers, body: DOCUMENT })
    if (packed.has(pathname)) return route.fulfill({ path: ROOT + pathname, headers })
    missing!.push(pathname)
    return route.fulfill({ status: 404 })
  })
  await page.goto(`${PIPE}/game/gog:2`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Harbor')
  await expect(page).toHaveTitle('Harbor - Pipe')
  const look = await page.evaluate(() => {
    const [html, body] = [document.documentElement, document.body].map(element => getComputedStyle(element))
    return { page: html!.backgroundColor, body: body!.backgroundColor, font: body!.fontFamily.split(',')[0], color: body!.color, isLoaded: document.fonts.check('14px Montserrat') }
  })
  expect(look).toEqual({ page: 'rgb(17, 18, 20)', body: 'rgba(0, 0, 0, 0)', font: 'Montserrat', color: 'rgb(242, 243, 245)', isLoaded: true })
  await page.getByRole('link', { name: 'Browse' }).click()
  await expect(page.locator('.grid').getByRole('link', { name: 'Moon Garden' })).toBeVisible()
  expect({ missing, refused, errors }).toEqual({ missing: [], refused: [], errors: [] })
})
