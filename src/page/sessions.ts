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

import { refusal } from '../sources/types.ts'
import { letIn } from './extension.ts'
import { hasExtension } from './fkn.ts'

/** On FKN's card, which takes at most 100 letters. */
const REASON = 'Show the games you own'

/** Without an end to the wait, a store whose hidden page never comes would be looked at for ever. */
const tooLate = () => new Promise<never>((_resolve, reject) => { setTimeout(() => reject(Error('FKN did not answer')), 30_000) })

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

type Page = { frame: Promise<Frame>, close: () => void }

/** `isSignedIn` asks the store through `accountFetch`. */
export const createSessions = (places: Readonly<Record<string, SignIn & { url: string }>>, isSignedIn: (origin: string) => Promise<boolean>) => {
  /** The hidden pages of each store, by the site they stand at. */
  const pages = new Map<string, Map<string, Page>>(Object.keys(places).map(origin => [origin, new Map()]))
  /** The error behind a no to FKN's extension, for each store since the last sign-in there began. */
  const refusals = new Map<string, unknown>()

  const openPage = (origin: string, site: string) => {
    const iframe = document.createElement('iframe')
    iframe.title = origin
    iframe.tabIndex = -1
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 400px; height: 300px; border: 0; clip-path: inset(100%); pointer-events: none'
    document.body.append(iframe)
    const close = () => {
      iframe.remove()
      if (pages.get(origin)!.get(site) === page) pages.get(origin)!.delete(site)
    }
    const attach = async () => {
      // FKN's card names every domain, so there is none but the one that is asked.
      const frame = await Promise.race([attachCloudFrame({ iframe, blank: { url: site }, cookies: 'synced', domains: [new URL(site).hostname], onClose: close }), tooLate()])
      // Somebody may take their time over that card.
      const [answer] = await frame.requestPermissions([{ category: 'evaluation', reason: REASON }])
      if (!answer!.allow) throw refusal('SignedOut')
      return frame
    }
    const page: Page = { frame: attach(), close }
    pages.get(origin)!.set(site, page)
    return page
  }
  const pageOf = (origin: string, site = homeOf(origin)) => pages.get(origin)!.get(site) ?? openPage(origin, site)
  const homeOf = (origin: string) => new URL(places[origin]!.url).origin

  const accountFetch: PageFunctions['accountFetch'] = async (origin, input, init) => {
    init?.signal?.throwIfAborted()
    let page: Page | undefined
    try {
      if (await hasExtension()) return letIn(await extensionFetch(input, { ...init, credentials: 'include', cache: 'no-store', reason: REASON }))
      const { url, method, headers, body } = new Request(input, init)
      page = pageOf(origin, new URL(url).origin)
      const { status, isCheck, type, text } = await (await page.frame).evaluate(inPage, { url, method, headers: [...headers], body: body ? await new Response(body).text() : undefined })
      // The store lets nobody in from FKN's address before a look at them, and only a person's own connection is spared that.
      if (isCheck) throw refusal('NeedsExtension')
      return new Response(text, { status, headers: { 'content-type': type } })
    } catch (error) {
      page?.close() // The next try gets a new one.
      if (!isLocatorDenied(error) && !isPermissionDenied(error)) throw error
      refusals.set(origin, error)
      throw refusal('SignedOut')
    }
  }

  return {
    accountFetch,
    /**
     * Shows the store's own sign-in in a window, until it is done or closed. Call it first thing in a click: a window opens
     * only then. FKN's cloud would draw a card into a window for all but a look whether something is there, so the store is
     * asked afterwards, from the hidden page, with the one card on Pipe's own page. A no to the extension ends it as `refused`.
     */
    signIn: async (origin: string) => {
      const { signInUrl, domains, marker } = places[origin]!
      const isNative = isExtensionExposed()
      refusals.delete(origin)
      const outcome = await openAuthWindow({
        id: origin,
        entryUrl: signInUrl,
        domains,
        cookies: isNative ? 'native' : 'synced',
        isSignedIn: async (frame, page) => {
          if (!isNative) return page.origin === homeOf(origin) && (!marker || frame.locator(marker).exists())
          const isIn = !refusals.has(origin) && await isSignedIn(origin)
          if (refusals.has(origin)) throw refusals.get(origin) // It ends the sign-in, and nobody is asked again.
          return isIn
        },
      }, { client })
      for (const page of pages.get(origin)!.values()) page.close() // New ones start with the cookies of the window.
      return outcome.status === 'failed' && isPermissionDenied(outcome.error) ? 'refused' : outcome.status
    },
    /** Tells FKN that somebody is signed in, which asks them once whether their account may keep that for their other devices. */
    keepSession: async (origin: string) => { if (!await hasExtension()) await (await pageOf(origin).frame).flushCookies({ signedIn: true }) },
    /** On this device, and never out of the browser's own session. Rejects when somebody is still signed in. */
    signOut: (origin: string) => Promise.race([clearThirdPartyCookies({ client, domains: [new URL(homeOf(origin)).hostname], cookies: 'synced', throwOnError: true }), tooLate()]),
  }
}
