// Asks a store as the person signed in there. With FKN's extension the request carries the browser's own cookies. Without it a
// hidden, empty page of the store asks, on cookies that FKN keeps for Pipe alone. Neither way shows the app a cookie.
import type { attachFrame as AttachFrame, Frame } from '@fkn/lib'
import type { SignIn } from '../sources/types.ts'
import type { PageFunctions } from '../worker/server.ts'

import { clearThirdPartyCookies, openAuthWindow } from '@banou/fkn-3p-auth'
import { googleAuthSteps } from '@banou/fkn-3p-auth/google'
import { attachFrame as attachCloudFrame } from '@fkn/lib/cloud/frame'
import {
  attachFrame as attachNativeFrame, fetch as extensionFetch, isExtensionExposed, isLocatorDenied, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied,
} from '@fkn/lib/extension'

import { renewing } from '../locks.ts'
import { refusal } from '../sources/types.ts'
import { letIn } from './extension.ts'
import { hasExtension } from './fkn.ts'

/** On FKN's card, which takes at most 100 letters. */
const REASON = 'Show or download the games you own'

const FORM = 'input[type=password]'
/** Seconds at a captcha after which somebody who closes the window was stopped by it, and after which Pipe closes it. */
const STOPPED_AFTER = 10
const GIVEN_UP_AFTER = 20

/** Google asks for a passkey, which works at its own address alone, and at times says that the browser may not be secure. This leads on from both. */
const google = googleAuthSteps()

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

/** `isInUse` says whether the person who is here now is connected at a store, or just signing in there. */
export const createSessions = (places: Readonly<Record<string, SignIn & { url: string }>>, isInUse: (origin: string) => Promise<boolean>) => {
  const homeOf = (origin: string) => new URL(places[origin]!.url)
  /** The hidden page of each store, at the store's own site. */
  const pages = new Map<string, Page>()
  let isOver = false

  const openPage = (origin: string) => {
    if (isOver) throw Error('This page is about to go')
    const home = homeOf(origin)
    const iframe = document.createElement('iframe')
    iframe.title = origin
    iframe.tabIndex = -1
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 400px; height: 300px; border: 0; clip-path: inset(100%); pointer-events: none'
    document.body.append(iframe)
    const close = () => {
      iframe.remove()
      if (pages.get(origin) === page) pages.delete(origin)
    }
    // FKN's card names every domain, so there is none but the one that asks.
    const frame = Promise.race([attachCloudFrame({ iframe, blank: { url: home.origin }, cookies: 'synced', domains: [home.hostname], onClose: close }), tooLate()])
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
     * Shows the store's own sign-in in a window, until it is done or closed. It is `stopped` for whom a captcha kept out: one
     * on a page of its own ends the window after a while, and one beside the form leaves that to the person, who may have
     * another way in there. Call it first thing in a click: a window opens only then. FKN would draw a card into it for all
     * but a look whether something is there, so the store is asked afterwards, with the one card on Pipe's own page.
     */
    signIn: async (origin: string) => {
      const { signInUrl, domains, marker = 'html', captcha } = places[origin]!
      const home = homeOf(origin)
      // The extension never says where its window is, but it reads there only at a site that is named. So the store's own is the only one.
      const isNative = isExtensionExposed()
      const givingUp = new AbortController()
      /** For how many looks a captcha has held the person back, and whether it stands without a form. */
      let atCaptcha = 0
      let isAlone = false
      /** Ends with the window that the store's page opened. */
      let second: AbortSignal | undefined
      let hadForm = false
      let isPastForm = false
      const { status } = await openAuthWindow({
        id: origin,
        entryUrl: signInUrl,
        domains: isNative ? [home.hostname] : domains,
        cookies: isNative ? 'native' : 'synced',
        popup: { ...google, onTick: step => { second = step.signal; return google.onTick(step) } },
        // Once a second.
        isSignedIn: async (frame, page) => {
          const has = (selector: string) => frame.locator(selector).exists()
          const hasForm = await has(FORM)
          if (captcha && !isNative) {
            if (await has(captcha)) {
              // GOG opens each other way in a second window, and nobody there waits for the captcha beside its form.
              if (!second || second.aborted) atCaptcha++
              // At two looks in a row, since a page that loads can bring its form between the two questions of one.
              if (isAlone && !hasForm && atCaptcha >= GIVEN_UP_AFTER) givingUp.abort()
              isAlone = !hasForm
              // It has passed. One on a page of its own loads that anew when it failed, so there only the form says so.
            } else if (isAlone ? hasForm : !second || !hasForm) atCaptcha = 0
            // GOG lets go of the button of its form for a moment when that second window closes, so one look does not count.
            else second = undefined
          }
          if (!isNative && page.origin !== home.origin) return false
          if (await has(marker)) return true
          isPastForm = hadForm && !hasForm
          hadForm ||= hasForm
          return false
        },
      }, { client, signal: givingUp.signal })
      // First, since a captcha can come after the form as well.
      if (status === 'closed' && atCaptcha >= STOPPED_AFTER) return 'stopped'
      // They may be in although the marker was not seen: a store can change its head, and somebody can be quicker than the look.
      if (status !== 'authed' && !(status === 'closed' && isPastForm)) return status
      closePage(origin)
      return 'authed'
    },
    /** Tells FKN that somebody is signed in, which asks them once whether their account may keep that for their other devices. */
    keepSession: async (origin: string) => { if (!await hasExtension()) await (await pageOf(origin).frame).flushCookies({ signedIn: true }) },
    /**
     * On this device, with the sites that one signs in through, and never out of the browser's own session. One of those can be
     * a store too, as Steam is for GOG, and stays while that one is in use. Rejects when somebody is still signed in.
     */
    signOut: (origin: string) => {
      const signingOut = async () => {
        let { domains } = places[origin]!
        for (const [other, { domains: theirs }] of Object.entries(places)) {
          const isWayIn = other !== origin && domains.includes(homeOf(other).hostname)
          if (isWayIn && await isInUse(other)) domains = domains.filter(host => !theirs.includes(host))
        }
        await Promise.race([clearThirdPartyCookies({ client, domains, cookies: 'synced', throwOnError: true }), tooLate()])
      }
      // An answer that comes later would let them in again, so nothing that the page still asks goes on.
      closePage(origin)
      // With the extension a store renews the browser's own session, which stays, and FKN's card may be up in the middle of it.
      return isExtensionExposed() ? signingOut() : renewing(origin, signingOut)
    },
  }
}
