// FKN and the stores around the real build: the real @fkn/lib talks to the stand-ins in tests/fakes/fkn.app.
import type { BrowserContext, Page, Route } from '@playwright/test'

import { ANSWERED, answerOf } from './stores.ts'

const file = (path: string) => new URL(`../${path}`, import.meta.url).pathname

/** A store's page runs what it is told by FKN, in its own origin, as FKN would have it run. */
const RUNNER = `<script>addEventListener('message', async event => {
  if (event.origin !== 'https://fkn.app' || !event.ports[0]) return
  const { source, arg } = event.data
  try { event.ports[0].postMessage({ value: await (0, eval)('(' + source + ')')(arg) }) }
  catch ({ name, message }) { event.ports[0].postMessage({ error: { name, message } }) }
}); parent.postMessage({ loaded: true }, 'https://fkn.app')</script>`
/** The head of itch.io's own pages, as it stood on January 1, 2027 for a visitor. */
const itchHead = (isSignedIn: boolean) => `<div class="user_panel_widget base_widget">${isSignedIn ? '<a href="/my-feed">ana</a>' : '<a class="panel_button" href="/login" data-label="log_in">Log in</a>'}</div>`

/** The head of Steam's own pages, by what the store's scripts look for there. */
const steamHead = (isSignedIn: boolean) => `<div id="global_actions">${isSignedIn ? '<button id="account_pulldown">ana</button>' : '<a class="global_action_link" href="https://store.steampowered.com/login/">login</a>'}</div>`
const HEADS: Record<string, (isSignedIn: boolean) => string> = { 'itch.io': itchHead, 'store.steampowered.com': steamHead }

const TOKEN = '<input type="hidden" name="cf-turnstile-response">'
/** What stands before a sign-in, as on January 1, 2027. GOG has the captcha in its form, and itch.io on a page of its own. */
type Captcha = 'asks' | 'failed' | 'passed'
const CAPTCHAS: Record<string, (captcha: Captcha) => string> = {
  'auth.gog.com': captcha => `<form name="login"><input type="password" name="login[password]"><div id="turnstile_captcha_login" class="cf-turnstile form__turnstile">${TOKEN}</div>
    <span id="error_turnstile_captcha_login" class="js-error-msg field__msg${captcha === 'failed' ? '' : ' is-hidden'}" role="alert">Invalid captcha</span>
    <button type="submit" id="login_login" class="btn btn--main"${captcha === 'passed' ? '' : ' disabled'}>Log in</button></form>`,
  'itch.io': captcha => `<h1>itch.io</h1><div>${TOKEN}</div>${captcha === 'passed' ? '<form><input type="password" name="password"></form>' : ''}`,
}

/** GOG's sign-in with an account of another site. It is over once it has a token, which leads home for whoever has an account. */
type Process = { provider: string, token?: string, hasAccount?: boolean }

export type Card = { isWindow: boolean, hosts: string[] }
type Answer = Parameters<Route['fulfill']>[0]

/** Pipe looks at the window of a sign-in once a second. */
export const lookFaster = (page: Page) => page.addInitScript(() => {
  const later = setTimeout
  Object.assign(window, { setTimeout: (run: () => void, ms?: number, ...args: unknown[]) => later(run, ms === 1_000 ? 50 : ms, ...args) })
})

const pause = (ms: number) => new Promise(resolve => { setTimeout(resolve, ms) })

export const openFkn = async (context: BrowserContext) => {
  const state = {
    /** Whether the person says yes to FKN's cards. */
    allows: true,
    /** Whether the person still reads a card that came. */
    isReading: false,
    /** For ten seconds after a no FKN shows no card. */
    isResting: false,
    /** Whether a store answers with the page on which Cloudflare looks at its visitor. */
    isChecked: false,
    /** Where a sign-in stands that has a captcha before it. */
    captcha: undefined as Captcha | undefined,
    isSignedIn: false,
    cards: [] as Card[],
    /** The sites whose sign-in FKN was told to keep. */
    kept: [] as string[],
    /** What the stores' own pages asked. */
    asked: [] as string[],
    processes: [] as Process[],
    /** What GOG was asked about them. */
    processAsks: [] as string[],
    /** The tokens that were opened in Pipe's own cookies. */
    entered: [] as string[],
  }
  const allowed = new Set<string>()
  const refused = new Set<string>()
  await context.addInitScript(() => { for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { Object.assign(window, { pressedAt: Date.now() }) }, true) })
  const pipe = () => context.pages().find(page => page.url().startsWith('http://localhost'))
  // A page on its way to another one has had no press.
  const isPressed = () => pipe()?.evaluate(() => Date.now() - ((window as { pressedAt?: number }).pressedAt ?? 0) < 5_000).catch(() => false)
  /** FKN's card stands under an open dialog of the page, where nobody reaches it. */
  const isCovered = () => pipe()?.evaluate(() => Boolean(document.querySelector('dialog[open]'))).catch(() => false)
  const answers: Record<string, (args: { isWindow?: boolean, rows?: { hosts: string[] }[], site?: string }) => unknown> = {
    // A yes counts for the host from then on, without a further card. So does a no, but for a question within a press.
    consent: async ({ isWindow = false, rows = [] }) => {
      while (await isCovered()) await pause(100)
      const byPress = await isPressed()
      const words = rows.map(({ hosts }) => {
        if (hosts.every(host => allowed.has(host))) return 'session'
        if (state.isResting || (!byPress && hosts.some(host => refused.has(host)))) return false
        state.cards.push({ isWindow, hosts })
        for (const host of hosts) (state.allows ? allowed : refused).add(host)
        return state.allows && 'session'
      })
      while (state.isReading) await pause(50)
      return words
    },
    keep: ({ site }) => { state.kept.push(site!) },
    // It takes the real FKN about as long.
    clear: async () => {
      await pause(300)
      state.isSignedIn = false
      hasBegun = false
    },
  }
  const storeAnswer = (address: string, library: readonly number[]): Answer => {
    const answer = answerOf(address, { library })
    return answer === undefined ? { status: 404, json: {} } : typeof answer === 'string' ? { contentType: 'text/html', body: answer } : { json: answer, headers: ANSWERED }
  }
  const processAnswer = (path: string, method: string): Answer => {
    state.processAsks.push(`${method} ${path}`)
    const last = path.split('/').at(-1)!
    if (method === 'GET') {
      const process = state.processes[Number(last) - 1]
      return process ? { json: process.token ? { status: 'finished', login_token: process.token } : { status: 'in_progress' } } : { status: 404, json: {} }
    }
    const id = state.processes.push({ provider: last })
    return { json: { process_id: String(id), process_init_url: `https://external-accounts.gog.com/login/providers/${last}/init?redirect_uri=https://login.gog.com/login_process/${id}/back` } }
  }
  /** For an hour the relay gives whoever asks the same the same answer. */
  const relayed = new Map<string, Answer>()
  const relay = (address: string, method: string) => {
    const key = `${method} ${address}`
    const { hostname, pathname } = new URL(address)
    if (!relayed.has(key)) relayed.set(key, hostname === 'login.gog.com' ? processAnswer(pathname, method) : storeAnswer(address, []))
    return relayed.get(key)
  }
  /** GOG goes on from the sign-in page that was open before, and from a token by a script. */
  let hasBegun = false
  const gogScript = ({ hostname, pathname, searchParams }: URL) => {
    if (hostname === 'auth.gog.com') hasBegun = true
    if (pathname === '/on_login_success' && searchParams.has('code')) state.isSignedIn = true
    const token = searchParams.get('login_token')
    if (token) state.entered.push(token)
    const process = token && state.processes.find(process => process.token === token)
    return hasBegun && process && process.hasAccount ? "<script>addEventListener('load', () => setTimeout(() => location.replace('https://www.gog.com/on_login_success?code=1'), 300))</script>" : ''
  }
  await context.route(url => url.hostname !== 'localhost', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const html = (body: string) => route.fulfill({ contentType: 'text/html', body })
    if (url.hostname === 'fkn.app') {
      if (url.pathname === '/osra.js') return route.fulfill({ path: file('../node_modules/osra/build/index.js') })
      if (/^\/(broker|frame)\.js$/.test(url.pathname)) return route.fulfill({ path: file(`fakes/fkn.app${url.pathname}`) })
      if (url.pathname === '/state') return route.fulfill({ json: { value: await answers[request.postDataJSON().name]!(request.postDataJSON()) ?? null } })
      if (url.pathname === '/relay') return route.fulfill(relay(request.postDataJSON().url, request.postDataJSON().method))
      if (url.pathname === '/attach-window' || url.searchParams.get('page') === 'attach-frame') return html('<body><script type="module" src="/frame.js"></script>')
      return html(url.searchParams.get('page') ? '' : '<body><script type="module" src="/broker.js"></script>')
    }
    const head = state.captcha ? CAPTCHAS[url.hostname]?.(state.captcha) : HEADS[url.hostname]?.(state.isSignedIn)
    if (request.isNavigationRequest()) return html(`<!doctype html><title>Store</title>${head ?? ''}${url.hostname.endsWith('gog.com') ? gogScript(url) : ''}${RUNNER}`)
    // What the browser asks itself: pictures, and what itch.io lets every site read.
    if (request.frame().parentFrame()?.url().startsWith('https://fkn.app/') !== true) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })

    state.asked.push(url.hostname + url.pathname)
    if (state.isChecked) return route.fulfill({ status: 403, headers: { 'cf-mitigated': 'challenge' }, contentType: 'text/html', body: '<title>Just a moment...</title>' })
    if (url.pathname === '/userData.json') return route.fulfill({ json: state.isSignedIn ? { isLoggedIn: true, username: 'ana' } : { isLoggedIn: false } })
    if (url.pathname === '/api/appuserdetails/') return route.fulfill({ json: { 440: { success: state.isSignedIn } } })
    if (url.pathname === '/dynamicstore/userdata/') return route.fulfill({ json: state.isSignedIn ? { rgOwnedApps: [9001, 9003], rgOwnedPackages: [1] } : { rgOwnedApps: [], rgOwnedPackages: [] } })
    if (url.pathname === '/my-purchases') return route.fulfill(state.isSignedIn ? { json: { num_items: 0, content: '' } } : { status: 403, json: { errors: ['Please log in to continue'], login_url: 'https://itch.io/login' } })
    return route.fulfill(state.isSignedIn ? storeAnswer(url.href, [1, 100]) : { status: 403, json: {} })
  })
  return {
    state,
    /** The person signs in: the store's form sends its window on, to `to`. */
    fillIn: async (window: Page, from: string, to: string) => {
      await window.waitForLoadState()
      let form: ReturnType<Page['frames']>[number] | undefined
      while (!(form = window.frames().find(frame => frame.url().startsWith(from)))) await new Promise(resolve => setTimeout(resolve, 50))
      state.isSignedIn = true
      await form.evaluate(to => { location.href = to }, to)
    },
  }
}
