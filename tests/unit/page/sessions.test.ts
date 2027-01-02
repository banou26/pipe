import type { SignIn } from '../../../src/sources/types.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createSessions } from '../../../src/page/sessions.ts'
import { gog } from '../../../src/sources/gog/index.ts'
import { itch } from '../../../src/sources/itch/index.ts'
import { steam } from '../../../src/sources/steam/index.ts'

const NO = Error('Not now')
const LATER_NO = Error('The user did not grant this')
const { extension, cloud } = vi.hoisted(() => ({
  extension: { isExtensionExposed: vi.fn<() => boolean>(), fetch: vi.fn<() => Promise<Response>>(), attachFrame: vi.fn<(options: object) => Promise<object>>() },
  cloud: { attachFrame: vi.fn<(options: { cookies: string, domains: string[], blank?: object }) => Promise<object>>() },
}))
vi.mock('@fkn/lib/cloud/frame', () => cloud)
vi.mock('@fkn/lib/cloud/fetch', () => ({ fetch: undefined }))
vi.mock('@fkn/lib/extension', () => ({
  ...extension,
  isPermissionDenied: (error: unknown) => error === NO,
  isLocatorDenied: (error: unknown) => error === LATER_NO,
  isLocatorInvalid: () => false,
  isLocatorUnsupported: () => false,
  setMissingExtensionHandler: () => {},
  waitForExtensionExposure: async () => {},
}))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { createElement: () => ({ style: {}, setAttribute: () => {}, remove: () => {} }), body: { append: () => {}, appendChild: () => {} } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const STORE = 'https://store.test'
const open = (more: Partial<SignIn> = {}) => createSessions({ store: { url: STORE, signInUrl: 'https://login.test/', domains: ['store.test', 'login.test'], ...more } }, async () => false)
/** What a promise came to, undefined while it is out. */
const watch = <Value>(promise: Promise<Value>) => {
  const seen: { value?: Value, error?: unknown } = {}
  promise.then(value => { seen.value = value }, error => { seen.error = error })
  return seen
}

test('with the extension the store opens in a window of the browser, and is done when its own site shows somebody', async () => {
  const closed = Promise.withResolvers<void>()
  // The form stands at another site, which the extension does not read, and then the store shows a page for nobody.
  const exists = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(Error('this frame no longer holds the document')).mockResolvedValueOnce(false).mockResolvedValue(true)
  const locator = (selector: string) => ({ exists: selector === '#me' ? exists : async () => false })
  extension.isExtensionExposed.mockReturnValue(true)
  extension.fetch.mockReset()
  extension.attachFrame.mockReset().mockResolvedValue({ backend: () => 'extension', closed: closed.promise, on: () => {}, goto: async () => {}, close: async () => closed.resolve(), locator })
  const signing = watch(open({ marker: '#me' }).signIn('store'))
  expect(extension.attachFrame.mock.calls).toMatchObject([[{ cookies: 'native', domains: ['store.test'] }]])
  await vi.advanceTimersByTimeAsync(2_500)
  expect(signing).toEqual({})
  await vi.advanceTimersByTimeAsync(1_000)
  expect(signing).toEqual({ value: 'authed' })
  expect(extension.fetch).not.toHaveBeenCalled()
})

/** FKN's window as a stand-in, with what `has` finds in it. `say` tells what happens there. */
const windowOf = (backend: string, has: (selector: string) => boolean) => {
  const closed = Promise.withResolvers<void>()
  const listeners = new Map<string, (event: object) => void>()
  const frame = {
    backend: () => backend, closed: closed.promise, close: async () => closed.resolve(), goto: async () => {},
    on: (name: string, listener: (event: object) => void) => { listeners.set(name, listener) },
    locator: (selector: string) => ({ exists: async () => has(selector), count: async () => Number(has(selector)) }),
    addStyleTag: vi.fn(async () => {}),
  }
  return { closed, frame, say: (name: string, event: object) => listeners.get(name)!(event) }
}

/** A sign-in in a window that shows what `page` says, looked at once a second. `closed` is the person closing it. */
const signingIn = (isNative: boolean, more: Partial<SignIn> = {}) => {
  const page = { origin: STORE, shows: [] as string[] }
  const { closed, frame, say } = windowOf(isNative ? 'extension' : 'cloud', selector => page.shows.includes(selector))
  extension.isExtensionExposed.mockReturnValue(isNative)
  for (const { attachFrame } of [extension, cloud]) attachFrame.mockReset().mockResolvedValue(frame)
  const signing = watch(open({ marker: '#me', ...more }).signIn('store'))
  return {
    signing, closed, say,
    show: async (shows: string[], origin = STORE) => {
      Object.assign(page, { origin, shows })
      say('document', { origin })
      await vi.advanceTimersByTimeAsync(1_000)
    },
    leave: async () => { closed.resolve(); await vi.advanceTimersByTimeAsync(0) },
  }
}
const FORM = 'input[type=password]'

test.each([[true], [false]])('whoever closes the window after the form is gone may be in, and at the form is not (extension: %s)', async isNative => {
  const atForm = signingIn(isNative)
  await vi.advanceTimersByTimeAsync(0)
  await atForm.show([FORM])
  await atForm.leave()
  expect(atForm.signing).toEqual({ value: 'closed' })

  // A page of the store that lacks the sign Pipe looks for.
  const past = signingIn(isNative)
  await vi.advanceTimersByTimeAsync(0)
  await past.show([FORM])
  await past.show([])
  expect(past.signing).toEqual({})
  await past.leave()
  expect(past.signing).toEqual({ value: 'authed' })

  // Such as the page on which Cloudflare looks at its visitor, before any form.
  const before = signingIn(isNative)
  await vi.advanceTimersByTimeAsync(0)
  await before.show([])
  await before.leave()
  expect(before.signing).toEqual({ value: 'closed' })

  const back = signingIn(isNative)
  await vi.advanceTimersByTimeAsync(0)
  for (const shows of [[FORM], [], [FORM]]) await back.show(shows)
  await back.leave()
  expect(back.signing).toEqual({ value: 'closed' })
})

type Shown = [looks: number, ...shows: string[]][]
/** Shows each of these for a number of looks. */
const look = async ({ show }: ReturnType<typeof signingIn>, shown: Shown) => {
  for (const [looks, ...shows] of shown) for (let count = 0; count < looks; count++) await show(shows, 'https://login.test')
}
/** Opens that window, and shows them there. */
const standingAt = async (isNative: boolean, more: Partial<SignIn>, ...shown: Shown) => {
  const window = signingIn(isNative, more)
  await vi.advanceTimersByTimeAsync(0)
  await look(window, shown)
  return window
}

test('a window that stays at a captcha is closed after twenty seconds, also when that loads its page anew', async () => {
  const store = { captcha: '#check' }
  const window = await standingAt(false, store, [10, '#check'], [2], [9, '#check'])
  expect(window.signing).toEqual({})
  await window.show(['#check'], 'https://login.test')
  expect(window.signing).toEqual({ value: 'stopped' })
  // It passed, and the store has a further one.
  expect((await standingAt(false, store, [19, '#check'], [1, FORM], [19, '#check'])).signing).toEqual({})
})

test.each<[string, string, Shown]>([
  ['stopped', 'after ten seconds at a captcha', [[10, '#check']]],
  ['closed', 'before that', [[9, '#check']]],
  ['closed', 'at the form behind it', [[19, '#check'], [1, FORM]]],
  ['stopped', 'after ten seconds at a captcha beside the form, which Pipe leaves open', [[60, '#check', FORM]]],
  ['closed', 'there before that', [[9, '#check', FORM]]],
  ['closed', 'there once it has passed', [[60, '#check', FORM], [1, FORM]]],
  ['closed', 'on the page behind that form', [[60, '#check', FORM], [1]]],
  ['closed', 'at a further one as soon as it is there', [[60, '#check', FORM], [1, FORM], [1, '#check', FORM]]],
])('whoever closes the window is %s %s', async (value, _when, shown) => {
  const window = await standingAt(false, { captcha: '#check' }, ...shown)
  // It stands until then.
  expect(window.signing).toEqual({})
  await window.leave()
  expect(window.signing).toEqual({ value })
})

// The library tells of a second window only once its first page is there, so the first look beside it counts as well. When it closes
// GOG lets go of its button for a moment, which one look may see.
test.each<[string, string, number, Shown]>([
  ['closed', 'was not at the captcha for long', 7, [[1, FORM], [1, '#check', FORM]]],
  ['stopped', 'was there for long enough before', 10, [[1, FORM], [1, '#check', FORM]]],
  ['stopped', 'waits there again after it', 5, [[6, '#check', FORM]]],
  ['closed', 'then gets past the captcha', 10, [[2, FORM]]],
  ['closed', 'then gets past the form', 10, [[1]]],
])('somebody is %s who %s, whatever time they spend in a second window, where Google has help', async (value, _who, before, after) => {
  const window = await standingAt(false, { captcha: '#check' }, [before, '#check', FORM])
  const beside = windowOf('cloud', () => false)
  window.say('popup', { popup: beside.frame })
  beside.say('document', { origin: 'https://accounts.google.com' })
  await look(window, [[30, '#check', FORM]])
  beside.closed.resolve()
  await look(window, after)
  expect(beside.frame.addStyleTag).toHaveBeenCalledTimes(1)
  expect(window.signing).toEqual({})
  await window.leave()
  expect(window.signing).toEqual({ value })
})

test('a page of the form that loads anew while it is looked at closes no window', async () => {
  const window = await standingAt(false, { captcha: '#check' }, [60, '#check', FORM], [1, '#check'], [60, '#check', FORM])
  expect(window.signing).toEqual({})
})

test('in a window of the browser itself no captcha is looked for', async () => {
  const window = await standingAt(true, { captcha: '#check' }, [40, '#check'])
  expect(window.signing).toEqual({})
  await window.leave()
  expect(window.signing).toEqual({ value: 'closed' })
})

test('a captcha that comes after the form, on the store\'s own site, is told as one', async () => {
  for (const [looks, isClosedByPipe] of [[12, false], [20, true]] as const) {
    const window = signingIn(false, { captcha: '#check' })
    await vi.advanceTimersByTimeAsync(0)
    await window.show([FORM])
    for (let look = 0; look < looks; look++) await window.show(['#check'])
    if (!isClosedByPipe) {
      expect(window.signing).toEqual({})
      await window.leave()
    }
    expect(window.signing).toEqual({ value: 'stopped' })
  }
})

test('whoever comes in after a while at the captcha, or past one beside the form, is in', async () => {
  // Pipe has to leave the window open on the way from that form to the store.
  for (const shown of [[[12, '#check']], [[60, '#check', FORM], [1]]] as Shown[]) {
    const window = await standingAt(false, { captcha: '#check', marker: '.who' }, ...shown)
    await window.show(['.who'])
    expect(window.signing).toEqual({ value: 'authed' })
  }
})

test('a no to the sheet of the extension is told as one', async () => {
  extension.isExtensionExposed.mockReturnValue(true)
  extension.fetch.mockReset().mockRejectedValue(NO)
  await expect(open().accountFetch('store', `${STORE}/me`)).rejects.toMatchObject({ name: 'NotAllowed' })
})

test('after a no to the card the same hidden page asks again, once for all that wait for it', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  const requestPermissions = vi.fn<() => Promise<{ allow: boolean }[]>>().mockResolvedValueOnce([{ allow: false }]).mockResolvedValue([{ allow: true }])
  const evaluate = vi.fn(async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{}' }))
  cloud.attachFrame.mockReset().mockResolvedValue({ requestPermissions, evaluate })
  const sessions = open()
  const ask = () => sessions.accountFetch('store', `${STORE}/me`)
  await expect(ask()).rejects.toMatchObject({ name: 'NotAllowed' })
  expect(evaluate).not.toHaveBeenCalled()
  expect((await Promise.all([ask(), ask()])).map(({ status }) => status)).toEqual([200, 200])
  expect(requestPermissions).toHaveBeenCalledTimes(2)

  // A yes for once is over at some time, and then the card comes again.
  evaluate.mockRejectedValueOnce(LATER_NO)
  await expect(ask()).rejects.toMatchObject({ name: 'NotAllowed' })
  expect((await ask()).status).toBe(200)
  expect(requestPermissions).toHaveBeenCalledTimes(3)
  expect(cloud.attachFrame).toHaveBeenCalledTimes(1)
})

test('the one hidden page of a store asks for everything, and sends a form from Firefox too', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  const requestPermissions = vi.fn(async () => [{ allow: true }])
  const evaluate = vi.fn<(run: unknown, question: object) => Promise<object>>(async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{}' }))
  cloud.attachFrame.mockReset().mockResolvedValue({ requestPermissions, evaluate })
  // Firefox knows no such thing.
  vi.spyOn(Request.prototype, 'body', 'get').mockReturnValue(undefined as never)
  const sessions = open()
  await sessions.accountFetch('store', `${STORE}/me`)
  await sessions.accountFetch('store', 'https://login.test/renew', { method: 'POST', body: 'a=1' })
  expect(cloud.attachFrame.mock.calls).toMatchObject([[{ blank: { url: STORE }, domains: ['store.test'] }]])
  expect(requestPermissions).toHaveBeenCalledTimes(1)
  expect(evaluate.mock.calls.map(([, question]) => question)).toMatchObject([{ url: `${STORE}/me`, method: 'GET', body: undefined }, { url: 'https://login.test/renew', method: 'POST', body: 'a=1' }])
})

test('what is called off ends at once, and the hidden page goes with all that it still asks', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  const remove = vi.fn<() => void>()
  vi.stubGlobal('document', { createElement: () => ({ style: {}, setAttribute: () => {}, remove }), body: { append: () => {} } })
  const evaluate = vi.fn<() => Promise<object>>().mockResolvedValueOnce({ status: 200, isCheck: false, type: 'application/json', text: '{}' }).mockReturnValue(new Promise(() => {}))
  cloud.attachFrame.mockReset().mockResolvedValue({ requestPermissions: async () => [{ allow: true }], evaluate })
  const sessions = open()
  const [answered, unanswered] = [new AbortController(), new AbortController()]
  await sessions.accountFetch('store', `${STORE}/me`, { signal: answered.signal })
  const asking = watch(sessions.accountFetch('store', `${STORE}/me`, { signal: unanswered.signal }))
  answered.abort()
  await vi.advanceTimersByTimeAsync(0)
  expect([evaluate.mock.calls.length, remove.mock.calls.length, asking]).toEqual([2, 0, {}])
  unanswered.abort()
  await vi.advanceTimersByTimeAsync(0)
  expect(asking.error).toMatchObject({ name: 'AbortError' })
  expect([cloud.attachFrame.mock.calls.length, remove.mock.calls.length]).toEqual([1, 1])
})

test('a page that is about to go ends what a store is still asked, and asks nothing more', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  const remove = vi.fn<() => void>()
  vi.stubGlobal('document', { createElement: () => ({ style: {}, setAttribute: () => {}, remove }), body: { append: () => {} } })
  cloud.attachFrame.mockReset().mockResolvedValue({ requestPermissions: async () => [{ allow: true }], evaluate: () => new Promise(() => {}) })
  const sessions = open()
  const ask = () => sessions.accountFetch('store', `${STORE}/me`)
  void watch(ask())
  await vi.advanceTimersByTimeAsync(0)
  expect(remove).not.toHaveBeenCalled()
  sessions.end()
  expect(remove).toHaveBeenCalledTimes(1)
  await expect(ask()).rejects.toThrow('This page is about to go')
  expect(cloud.attachFrame).toHaveBeenCalledTimes(1)
})

test('the extension gets the headers that a request of a page cannot have', async () => {
  extension.isExtensionExposed.mockReturnValue(true)
  extension.fetch.mockReset().mockResolvedValue(new Response('{}'))
  const headers = { origin: STORE, referer: `${STORE}/` }
  await open().accountFetch('store', 'https://login.test/renew', { method: 'POST', body: 'a=1', headers })
  expect(extension.fetch.mock.calls).toMatchObject([['https://login.test/renew', { method: 'POST', body: 'a=1', headers, credentials: 'include' }]])
})

test('with the extension a store that wants to look at somebody first is a refusal of its own', async () => {
  extension.isExtensionExposed.mockReturnValue(true)
  extension.fetch.mockReset().mockResolvedValue(new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }))
  await expect(open().accountFetch('store', `${STORE}/me`)).rejects.toMatchObject({ name: 'NeedsVisit' })
})

test('a store is given up when the hidden page does not come within half a minute, and the next try opens a new one', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockReturnValue(new Promise(() => {}))
  const sessions = open()
  const first = watch(sessions.accountFetch('store', `${STORE}/me`))
  await vi.advanceTimersByTimeAsync(29_000)
  expect(first).toEqual({})
  await vi.advanceTimersByTimeAsync(1_000)
  expect(first.error).toMatchObject({ message: 'FKN did not answer' })
  void watch(sessions.accountFetch('store', `${STORE}/me`))
  await vi.advanceTimersByTimeAsync(0)
  expect(cloud.attachFrame).toHaveBeenCalledTimes(2)
  const leaving = watch(sessions.signOut('store'))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(leaving.error).toMatchObject({ message: 'FKN did not answer' })
})

test('the window of a sign-in, the hidden page and a sign-out use the same cookies', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockReset().mockRejectedValue(Error('enough'))
  const sessions = open()
  for (const start of [() => sessions.signIn('store'), () => sessions.accountFetch('store', `${STORE}/me`), () => sessions.signOut('store')]) {
    cloud.attachFrame.mockClear()
    void watch<unknown>(start())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(cloud.attachFrame.mock.calls.map(([{ cookies }]) => cookies)).toEqual(['synced'])
  }
})

test('a sign-out clears every site that the window of the sign-in reaches, and not the store alone', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  const clearCookies = vi.fn(async () => {})
  cloud.attachFrame.mockReset().mockResolvedValue({ clearCookies })
  await open().signOut('store')
  expect(cloud.attachFrame.mock.calls).toMatchObject([[{ cookies: 'synced', domains: ['store.test', 'login.test'] }]])
  expect(clearCookies.mock.calls).toEqual([[]])
})

test('a sign-out at GOG goes on to the sites that it lets people in through, and leaves Steam to whoever is signed in there', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockReset().mockResolvedValue({ clearCookies: async () => {} })
  const inUse = new Set<string>()
  const stores = Object.fromEntries([gog, steam, itch].map(({ origin, account }) => [origin.id, { ...account!, url: origin.url }]))
  const sessions = createSessions(stores, async store => inUse.has(store))
  /** FKN clears all of a site, whichever host of it is named. */
  const sitesOf = async (store: string) => {
    cloud.attachFrame.mockClear()
    await sessions.signOut(store)
    return [...new Set(cloud.attachFrame.mock.calls[0]![0].domains.map(host => host.split('.').slice(-2).join('.')))].sort()
  }
  const steams = ['steam.tv', 'steamcommunity.com', 'steampowered.com']
  expect(await sitesOf('gog')).toEqual(['discord.com', 'gog.com', 'google.com', 'live.com', ...steams, 'youtube.com'])
  for (const store in stores) inUse.add(store)
  expect(await sitesOf('gog')).toEqual(['discord.com', 'gog.com', 'google.com', 'live.com', 'youtube.com'])
  expect(await sitesOf('steam')).toEqual(steams)
  // Pipe gives up on its captcha by itself, and GOG's window may be at Google's sign-in then.
  expect(await sitesOf('itch')).toEqual(['cloudflare.com', 'github.com', 'itch.io'])
})

test('after a sign-in a new hidden page asks, on its cookies, and after none the older one stays, whose card may be up', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  let isIn = false
  cloud.attachFrame.mockReset().mockImplementation(async ({ blank }) => {
    if (blank) return { requestPermissions: async () => [{ allow: true }], evaluate: async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{}' }) }
    const { closed, frame, say } = windowOf('cloud', () => isIn)
    if (!isIn) setTimeout(closed.resolve, 500)
    return { ...frame, goto: async () => { if (isIn) say('document', { origin: STORE }) } }
  })
  const sessions = open()
  const ask = async () => {
    void watch(sessions.accountFetch('store', `${STORE}/me`))
    await vi.advanceTimersByTimeAsync(0)
    return cloud.attachFrame.mock.calls.filter(([{ blank }]) => blank).length
  }
  const end = async () => {
    const signing = watch(sessions.signIn('store'))
    await vi.advanceTimersByTimeAsync(10_000)
    return [signing.value, await ask()]
  }
  expect([await ask(), await ask()]).toEqual([1, 1])
  expect(await end()).toEqual(['closed', 1])
  isIn = true
  expect(await end()).toEqual(['authed', 2])
})

test('somebody may take their time over the card of FKN', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockResolvedValue({
    requestPermissions: () => new Promise(resolve => { setTimeout(() => resolve([{ allow: true }]), 120_000) }),
    evaluate: async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{"name":"ana"}' }),
  })
  const asking = watch(open().accountFetch('store', `${STORE}/me`))
  await vi.advanceTimersByTimeAsync(119_000)
  expect(asking).toEqual({})
  await vi.advanceTimersByTimeAsync(1_000)
  expect(await asking.value?.json()).toEqual({ name: 'ana' })
})
