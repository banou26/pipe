// Asks a store as the person signed in there. With FKN's extension the request carries the browser's own cookies. Without it a
// hidden, empty page of the store asks, on cookies that FKN keeps for Pipe alone. Neither way shows the app a cookie.
import type { attachFrame as AttachFrame, Frame } from '@fkn/lib'
import type { SignIn } from '../sources/types.ts'
import type { PageFunctions } from '../worker/server.ts'

import { clearThirdPartyCookies, openAuthWindow } from '@banou/fkn-3p-auth'
import { attachFrame as attachCloudFrame } from '@fkn/lib/cloud/frame'
import {
  attachFrame as attachNativeFrame, fetch as extensionFetch, isExtensionExposed, isLocatorDenied, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied,
} from '@fkn/lib/extension'

import { renewing } from '../locks.ts'
import { refusal } from '../sources/types.ts'
import { letIn } from './extension.ts'
import { hasExtension } from './fkn.ts'

/** On FKN's card, which takes at most 100 letters. */
const REASON = 'Show the games you own'

const FORM = 'input[type=password]'
/** Seconds at a captcha after which somebody who closes the window was stopped by it, and after which Pipe closes it. */
const STOPPED_AFTER = 10
const GIVEN_UP_AFTER = 20

/** How long a sign-in may take to come back to the store by scripts of its pages. */
const HOMECOMING = 10_000

/** Without an end to the wait, a store whose hidden page never comes would be looked at for ever. */
const tooLate = () => new Promise<never>((_resolve, reject) => { setTimeout(() => reject(Error('FKN did not answer')), 30_000) })

/** Rejects once nobody waits for the answer any more. */
const calledOff = (signal?: AbortSignal | null) => new Promise<never>((_resolve, reject) => { signal?.addEventListener('abort', () => reject(signal.reason)) })

type Question = { url: string, method: string, headers: [string, string][], body?: string | undefined }
type Answer = { status: number, isCheck: boolean, type: string, text: string }

/** Runs inside the store's page, so it takes nothing from this file. The extra parameter keeps an earlier answer from being given again. */
const inPage = async ({ url, method, headers, body }: Question): Promise<Answer> => {
  const address = new URL(url)
  address.searchParams.set('_', crypto.randomUUID())
  const response = await fetch(address, { method, headers, body, credentials: 'include' })
  return {
    status: response.status,
    isCheck: response.headers.get('cf-mitigated') === 'challenge',
    type: response.headers.get('content-type') ?? '',
    text: await response.text(),
  }
}

const attachFrame = ((options: { cookies?: string }) => (options.cookies === 'native' ? attachNativeFrame : attachCloudFrame)(options as never)) as typeof AttachFrame
const client = { attachFrame, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied }

type Page = { frame: Promise<Frame>, allowed?: Promise<Frame> | undefined, close: () => void }

/** The frame, once the person lets Pipe ask there: one card for all that wait for it. */
const allowed = (page: Page) => page.allowed ??= page.frame.then(async frame => {
  const [answer] = await frame.requestPermissions([{ category: 'evaluation', reason: REASON }])
  if (!answer!.allow) throw refusal('NotAllowed')
  return frame
})

/** Stands in the page where nobody sees it. */
const hiddenIframe = (title: string) => {
  const iframe = document.createElement('iframe')
  iframe.title = title
  iframe.tabIndex = -1
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 400px; height: 300px; border: 0; clip-path: inset(100%); pointer-events: none'
  document.body.append(iframe)
  return iframe
}

export const createSessions = (places: Readonly<Record<string, SignIn & { url: string }>>) => {
  const homeOf = (origin: string) => new URL(places[origin]!.url).origin
  /** The hidden page of each store, at the store's own site. */
  const pages = new Map<string, Page>()
  let isOver = false

  const openPage = (origin: string) => {
    if (isOver) throw Error('This page is about to go')
    const home = homeOf(origin)
    const iframe = hiddenIframe(origin)
    const close = () => {
      iframe.remove()
      if (pages.get(origin) === page) pages.delete(origin)
    }
    // FKN's card names every domain, so there is none but the one that asks.
    const frame = Promise.race([attachCloudFrame({ iframe, blank: { url: home }, cookies: 'synced', domains: [new URL(home).hostname], onClose: close }), tooLate()])
    const page: Page = { frame, close }
    pages.set(origin, page)
    return page
  }
  const pageOf = (origin: string) => pages.get(origin) ?? openPage(origin)
  /** After a sign-in, so that the next one starts with its cookies. Any other time its card may be up, which goes with it. */
  const closePage = (origin: string) => pages.get(origin)?.close()

  const accountFetch: PageFunctions['accountFetch'] = async (origin, input, init) => {
    init?.signal?.throwIfAborted()
    let page: Page | undefined
    try {
      if (await hasExtension()) return letIn(await extensionFetch(input, { ...init, credentials: 'include', cache: 'no-store', reason: REASON }))
      const request = new Request(input, init)
      const { url, method, headers } = request
      page = pageOf(origin)
      const asking = allowed(page).then(async frame => frame.evaluate(inPage, { url, method, headers: [...headers], body: await request.text() || undefined }))
      // Somebody may have disconnected the store in another tab, and what comes later would let them in again. So the page goes then too.
      const { status, isCheck, type, text } = await Promise.race([asking, calledOff(init?.signal)])
      // The store wants to look at its visitor on a page of its own. Pipe stops there, and with the extension the person goes on in their own browser.
      if (isCheck) throw refusal('NeedsExtension')
      return new Response(text, { status, headers: { 'content-type': type } })
    } catch (error) {
      const isNo = (error as Error).name === 'NotAllowed' || isLocatorDenied(error) || isPermissionDenied(error)
      // FKN asks again only within a press, which would be over before a new page is there. Any other failure gets a new one.
      if (!isNo) page?.close()
      else if (page) page.allowed = undefined
      throw isNo ? refusal('NotAllowed') : error
    }
  }

  return {
    accountFetch,
    /** For a page that is about to go: an answer to what a store is still asked could let in whoever was here before. */
    end: () => {
      isOver = true
      for (const page of pages.values()) page.close()
    },
    /**
     * Shows the store's own sign-in in a window, until it is done or closed, or `stopped` by a captcha that does not pass.
     * Call it first thing in a click: a window opens only then. FKN would draw a card into it for all but a look whether
     * something is there, so the store is asked afterwards, with the one card on Pipe's own page.
     */
    signIn: async (origin: string) => {
      const { signInUrl, domains, marker = 'html', deadEnds, captcha, captchaFailed } = places[origin]!
      const home = homeOf(origin)
      // The extension never says where its window is, but it reads there only at a site that is named. So the store's own is the only one.
      const isNative = isExtensionExposed()
      const givingUp = new AbortController()
      let atCaptcha = 0
      let hadForm = false
      let isPastForm = false
      const { status } = await openAuthWindow({
        id: origin,
        entryUrl: signInUrl,
        domains: isNative ? [new URL(home).hostname] : domains,
        cookies: isNative ? 'native' : 'synced',
        onDocument: async ({ frame }) => { if (deadEnds && !isNative) await frame.addStyleTag({ content: `${deadEnds} { display: none !important }` }) },
        // Once a second.
        isSignedIn: async (frame, page) => {
          const has = (selector: string) => frame.locator(selector).exists()
          if (captcha && !isNative) {
            // One that failed can load its page anew, so where the store does not tell of that only the form says that it is over.
            if (await has(captcha)) atCaptcha++
            else if (captchaFailed || await has(FORM)) atCaptcha = 0
            if (captchaFailed ? await has(captchaFailed) : atCaptcha === GIVEN_UP_AFTER) givingUp.abort()
          }
          if (!isNative && page.origin !== home) return false
          if (await has(marker)) return true
          const hasForm = await has(FORM)
          isPastForm = hadForm && !hasForm
          hadForm ||= hasForm
          return false
        },
      }, { client, signal: givingUp.signal })
      // First, since a captcha can come after the form as well.
      if (status === 'closed' && (givingUp.signal.aborted || atCaptcha >= STOPPED_AFTER)) return 'stopped'
      // They may be in although the marker was not seen: a store can change its head, and somebody can be quicker than the look.
      if (status !== 'authed' && !(status === 'closed' && isPastForm)) return status
      closePage(origin)
      return 'authed'
    },
    /**
     * Signs in without a window and without a card, at an address that the store made for this person. Its sign-in page comes
     * first, and tells the store where to go on. `unknown` where the store leads nobody home, so it has no account for them.
     */
    signInAt: async (origin: string, address: string) => {
      const { signInUrl, domains } = places[origin]!
      const iframe = hiddenIframe(origin)
      try {
        const frame = await Promise.race([attachCloudFrame({ iframe, cookies: 'synced', domains }), tooLate()])
        await frame.goto(signInUrl, { waitUntil: 'commit' })
        const isHome = new Promise<boolean>(resolve => { frame.on('document', page => { if (page.origin === homeOf(origin)) resolve(true) }) })
        // Behind it stands a whole shop, and nobody sees it load.
        await frame.goto(address, { waitUntil: 'commit' })
        if (!await Promise.race([isHome, new Promise(resolve => { setTimeout(resolve, HOMECOMING) })])) return 'unknown'
        await frame.flushCookies()
        closePage(origin)
        return 'authed'
      } catch {
        return 'failed'
      } finally {
        iframe.remove()
      }
    },
    /** Tells FKN that somebody is signed in, which asks them once whether their account may keep that for their other devices. */
    keepSession: async (origin: string) => { if (!await hasExtension()) await (await pageOf(origin).frame).flushCookies({ signedIn: true }) },
    /**
     * On this device, with the sites that one signs in through, and never out of the browser's own session. Rejects when
     * somebody is still signed in.
     */
    signOut: (origin: string) => {
      const signingOut = () => Promise.race([clearThirdPartyCookies({ client, domains: places[origin]!.domains, cookies: 'synced', throwOnError: true }), tooLate()])
      // An answer that comes later would let them in again, so nothing that the page still asks goes on.
      closePage(origin)
      // With the extension a store renews the browser's own session, which stays, and FKN's card may be up in the middle of it.
      return isExtensionExposed() ? signingOut() : renewing(origin, signingOut)
    },
  }
}
