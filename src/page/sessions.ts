// Asks a store as the person signed in there. With FKN's extension the request carries the browser's own cookies. Without it a
// hidden, empty page of the store asks, on cookies that FKN keeps for Pipe alone. Neither way shows the app a cookie.
import type { attachFrame as AttachFrame, Frame } from '@fkn/lib'
import type { SignIn } from '../sources/types.ts'
import type { PageFunctions } from '../worker/server.ts'

import { openAuthWindow } from '@banou/fkn-3p-auth'
import { attachFrame as attachCloudFrame } from '@fkn/lib/cloud/frame'
import {
  attachFrame as attachNativeFrame, fetch as extensionFetch, isExtensionExposed, isLocatorDenied, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied,
} from '@fkn/lib/extension'

import { refusal } from '../sources/types.ts'
import { hasExtension } from './fkn.ts'

/** On FKN's card, which takes at most 100 letters. */
const REASON = 'Show the games you own'
const PERMISSIONS = [{ category: 'evaluation' as const, reason: REASON }]

type Question = { url: string, method: string, headers: [string, string][], body?: string | undefined, unlessAt?: string | undefined }
type Answer = { status: number, isCheck: boolean, type: string, text: string }

/** Runs inside the store's page, so it takes nothing from this file. The extra parameter keeps an earlier answer from being given again. */
const inPage = async ({ url, method, headers, body, unlessAt }: Question): Promise<Answer> => {
  if (location.pathname === unlessAt) return { status: 0, isCheck: false, type: '', text: '' }
  const address = new URL(url, location.origin)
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

/** `isSignedIn` asks the store through `accountFetch`. */
export const createSessions = (places: Readonly<Record<string, SignIn>>, isSignedIn: (origin: string) => Promise<boolean>) => {
  const pages = new Map<string, { frame: Promise<Frame>, close: () => void }>()
  /** An open sign-in window, which is asked in place of the hidden page. */
  const windows = new Map<string, Pick<Frame, 'evaluate'>>()

  const openPage = (origin: string) => {
    const { sessionUrl, domains } = places[origin]!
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
    const page = { frame: attachCloudFrame({ iframe, blank: { url: sessionUrl }, cookies: 'synced', domains, permissions: PERMISSIONS, onClose: close }), close }
    page.frame.catch(close)
    pages.set(origin, page)
    return page
  }
  const pageOf = (origin: string) => (pages.get(origin) ?? openPage(origin)).frame

  const accountFetch: PageFunctions['accountFetch'] = async (origin, input, init) => {
    init?.signal?.throwIfAborted()
    try {
      if (await hasExtension()) return await extensionFetch(input, { ...init, credentials: 'include', cache: 'no-store', reason: REASON })
      const window = windows.get(origin)
      const { url, method, headers, body } = new Request(input, init)
      const { status, isCheck, type, text } = await (window ?? await pageOf(origin)).evaluate(inPage, {
        url,
        method,
        headers: [...headers],
        body: body ? await new Response(body).text() : undefined,
        unlessAt: window && new URL(places[origin]!.signInUrl).pathname,
      })
      if (!status) throw refusal('SignedOut')
      // The store lets nobody in from FKN's address before a look at them, and only a person's own connection is spared that.
      if (isCheck) throw refusal('NeedsExtension')
      return new Response(text, { status, headers: { 'content-type': type } })
    } catch (error) {
      if (isLocatorDenied(error) || isPermissionDenied(error)) throw refusal('SignedOut')
      throw error
    }
  }

  return {
    accountFetch,
    /** Shows the store's own sign-in in a window, until it is done or closed. Call it first thing in a click: a window opens only then. */
    signIn: async (origin: string) => {
      const { signInUrl, sessionUrl, domains } = places[origin]!
      const isNative = isExtensionExposed()
      const { status } = await openAuthWindow({
        id: origin,
        entryUrl: signInUrl,
        domains,
        cookies: isNative ? 'native' : 'synced',
        pollMs: 2_000,
        isSignedIn: async (frame, page) => {
          // On another site of the store, FKN's card would name that one as well.
          if (!isNative && page.origin !== new URL(sessionUrl).origin) return false
          windows.set(origin, frame)
          return isSignedIn(origin)
        },
      }, {
        client: { attachFrame, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied },
        onOpen: frame => { if (!isNative) frame.requestPermissions(PERMISSIONS, { hosts: domains }).catch(() => {}) },
      })
      windows.delete(origin)
      pages.get(origin)?.close() // A new one starts with the cookies of the window.
      // FKN asks once whether the person's account may keep the sign-in for their other devices.
      if (!isNative && await isSignedIn(origin)) await (await pageOf(origin)).flushCookies({ signedIn: true })
      return status
    },
    /** On this device, and never out of the browser's own session. */
    signOut: async (origin: string) => { if (!await hasExtension()) await (await pageOf(origin)).clearCookies() },
  }
}
