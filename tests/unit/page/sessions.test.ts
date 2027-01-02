import type { SignIn } from '../../../src/sources/types.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createSessions } from '../../../src/page/sessions.ts'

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
const open = (more: Partial<SignIn> = {}) => createSessions({ store: { url: STORE, signInUrl: 'https://login.test/', domains: ['store.test', 'login.test'], ...more } })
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

/** A sign-in in a window that shows what `page` says, looked at once a second. `closed` is the person closing it. */
const signingIn = (isNative: boolean, more: Partial<SignIn> = {}) => {
  const closed = Promise.withResolvers<void>()
  const page = { origin: STORE, shows: [] as string[] }
  const styles: string[] = []
  const listeners = new Set<(event: { origin: string }) => void>()
  const frame = {
    backend: () => isNative ? 'extension' : 'cloud', closed: closed.promise, close: async () => closed.resolve(), goto: async () => {},
    on: (_name: string, listener: (event: { origin: string }) => void) => listeners.add(listener),
    addStyleTag: async ({ content }: { content: string }) => { styles.push(content) },
    locator: (selector: string) => ({ exists: async () => page.shows.includes(selector) }),
  }
  extension.isExtensionExposed.mockReturnValue(isNative)
  for (const { attachFrame } of [extension, cloud]) attachFrame.mockReset().mockResolvedValue(frame)
  const signing = watch(open({ marker: '#me', ...more }).signIn('store'))
  return {
    signing, closed, styles,
    show: async (shows: string[], origin = STORE) => {
      Object.assign(page, { origin, shows })
      for (const listener of listeners) listener({ origin })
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

test('ways in that lead nowhere without the extension are hidden on each page of the window, and stay with it', async () => {
  const cloudWindow = signingIn(false, { deadEnds: '.others, .or' })
  await vi.advanceTimersByTimeAsync(0)
  await cloudWindow.show([FORM], 'https://login.test')
  expect(cloudWindow.styles).toEqual(['.others, .or { display: none !important }'])
  await cloudWindow.show([FORM], 'https://login.test')
  expect(cloudWindow.styles).toHaveLength(2)
  const nativeWindow = signingIn(true, { deadEnds: '.others, .or' })
  await vi.advanceTimersByTimeAsync(0)
  await nativeWindow.show([FORM], 'https://login.test')
  expect(nativeWindow.styles).toEqual([])
  const plain = signingIn(false)
  await vi.advanceTimersByTimeAsync(0)
  await plain.show([FORM], 'https://login.test')
  expect(plain.styles).toEqual([])
})

/** Opens that window, and shows each of these for a number of looks. */
const standingAt = async (isNative: boolean, more: Partial<SignIn>, ...shown: [looks: number, ...shows: string[]][]) => {
  const window = signingIn(isNative, more)
  await vi.advanceTimersByTimeAsync(0)
  for (const [looks, ...shows] of shown) for (let look = 0; look < looks; look++) await window.show(shows, 'https://login.test')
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
  expect((await standingAt(true, store, [40, '#check'])).signing).toEqual({})
})

test('a window in which somebody may be writing stays open until the store says that its captcha failed', async () => {
  const store = { captcha: '#held', captchaFailed: '#sorry' }
  const window = await standingAt(false, store, [60, FORM, '#held'])
  expect(window.signing).toEqual({})
  await window.show([FORM, '#held', '#sorry'], 'https://login.test')
  expect(window.signing).toEqual({ value: 'stopped' })
  expect((await standingAt(false, store, [1, FORM, '#held', '#sorry'])).signing).toEqual({ value: 'stopped' })
  expect((await standingAt(true, store, [1, FORM, '#held', '#sorry'])).signing).toEqual({})
})

test.each<[string, string, [number, ...string[]][]]>([
  ['stopped', 'after ten seconds at the captcha', [[10, FORM, '#held']]],
  ['closed', 'before', [[9, FORM, '#held']]],
  ['closed', 'after the captcha passed', [[30, FORM, '#held'], [1, FORM]]],
  ['closed', 'at a second question behind the form', [[30, FORM, '#held'], [1]]],
])('whoever closes the window is %s %s', async (value, _when, shown) => {
  const window = await standingAt(false, { captcha: '#held', captchaFailed: '#sorry' }, ...shown)
  await window.leave()
  expect(window.signing).toEqual({ value })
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

test('whoever is in right after a while at the captcha is in', async () => {
  const window = await standingAt(false, { captcha: '#check', marker: '.who' }, [12, '#check'])
  await window.show(['.who'])
  expect(window.signing).toEqual({ value: 'authed' })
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

test('after a sign-in a new hidden page asks, on its cookies, and after none the older one stays, whose card may be up', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  /** Whether somebody gets in, in a window or without one. */
  let isIn = false
  cloud.attachFrame.mockReset().mockImplementation(async ({ blank }) => {
    if (blank) return { requestPermissions: async () => [{ allow: true }], evaluate: async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{}' }) }
    const listeners = new Set<(event: { origin: string }) => void>()
    const closed = Promise.withResolvers<void>()
    if (!isIn) setTimeout(closed.resolve, 500)
    return {
      backend: () => 'cloud', closed: closed.promise, close: async () => closed.resolve(), flushCookies: async () => {},
      goto: async () => { if (isIn) for (const listener of listeners) listener({ origin: STORE }) },
      on: (_name: string, listener: (event: { origin: string }) => void) => listeners.add(listener),
      locator: () => ({ exists: async () => isIn }),
    }
  })
  const sessions = open()
  const ask = async () => {
    void watch(sessions.accountFetch('store', `${STORE}/me`))
    await vi.advanceTimersByTimeAsync(0)
    return cloud.attachFrame.mock.calls.filter(([{ blank }]) => blank).length
  }
  const end = async (signingIn: Promise<string>) => {
    const signing = watch(signingIn)
    await vi.advanceTimersByTimeAsync(10_000)
    return [signing.value, await ask()]
  }
  expect([await ask(), await ask()]).toEqual([1, 1])
  expect(await end(sessions.signIn('store'))).toEqual(['closed', 1])
  expect(await end(sessions.signInAt('store', 'https://login.test/in'))).toEqual(['unknown', 1])
  isIn = true
  expect(await end(sessions.signIn('store'))).toEqual(['authed', 2])
  expect(await end(sessions.signInAt('store', 'https://login.test/in'))).toEqual(['authed', 3])
})

/** A sign-in at an address that the store made, in a page that nobody sees. `at` is the page going somewhere. */
const signingInAt = (steps: { goto?: (url: string) => Promise<void> } = {}) => {
  const did: string[] = []
  const listeners = new Set<(event: { origin: string }) => void>()
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute: () => {}, remove: () => did.push('removed') }),
    body: { append: () => did.push('added') },
  })
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockReset().mockResolvedValue({
    goto: async (url: string, { waitUntil = 'load' } = {}) => { did.push(`${waitUntil} ${url}`); await steps.goto?.(url) },
    on: (_name: string, listener: (event: { origin: string }) => void) => listeners.add(listener),
    flushCookies: async (options?: object) => { did.push(`kept${options ? ' and told' : ''}`) },
  })
  const signing = watch(open().signInAt('store', 'https://login.test/in?token=1'))
  return { did, signing, at: (origin: string) => { for (const listener of listeners) listener({ origin }) } }
}

test('an address that the store made signs in without a window, on the cookies of one, and after the sign-in page', async () => {
  const { did, signing, at } = signingInAt()
  await vi.advanceTimersByTimeAsync(0)
  expect(cloud.attachFrame.mock.calls).toMatchObject([[{ cookies: 'synced', domains: ['store.test', 'login.test'] }]])
  const gone = ['added', 'commit https://login.test/', 'commit https://login.test/in?token=1']
  expect(did).toEqual(gone)
  // The store goes on by a script, and what it gives there has to reach the jar before the page goes.
  at('https://login.test')
  await vi.advanceTimersByTimeAsync(5_000)
  expect([did, signing]).toEqual([gone, {}])
  at(STORE)
  await vi.advanceTimersByTimeAsync(0)
  expect(did).toEqual([...gone, 'kept', 'removed'])
  expect(signing).toEqual({ value: 'authed' })
})

test('a store that leads nobody home knows no account for them, and one that does not come has failed', async () => {
  const nobody = signingInAt()
  nobody.at('https://login.test')
  await vi.advanceTimersByTimeAsync(9_900)
  expect(nobody.signing).toEqual({})
  await vi.advanceTimersByTimeAsync(100)
  expect(nobody.signing).toEqual({ value: 'unknown' })
  // Nothing of it is kept for their other devices.
  expect(nobody.did.slice(-2)).toEqual(['commit https://login.test/in?token=1', 'removed'])

  const down = signingInAt({ goto: async () => { throw Error('the site did not answer') } })
  await vi.advanceTimersByTimeAsync(0)
  expect(down.signing).toEqual({ value: 'failed' })
  expect(down.did).toEqual(['added', 'commit https://login.test/', 'removed'])

  cloud.attachFrame.mockReset().mockReturnValue(new Promise(() => {}))
  const silent = watch(open().signInAt('store', 'https://login.test/in'))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(silent).toEqual({ value: 'failed' })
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
