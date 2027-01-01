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
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const STORE = 'https://store.test'
const open = (more: { marker?: string } = {}) => createSessions({ store: { url: STORE, signInUrl: 'https://login.test/', domains: ['store.test', 'login.test'], ...more } })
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
  const locator = vi.fn(() => ({ exists }))
  extension.isExtensionExposed.mockReturnValue(true)
  extension.fetch.mockReset()
  extension.attachFrame.mockReset().mockResolvedValue({ backend: () => 'extension', closed: closed.promise, on: () => {}, goto: async () => {}, close: async () => closed.resolve(), locator })
  const signing = watch(open({ marker: '#me' }).signIn('store'))
  expect(extension.attachFrame.mock.calls).toMatchObject([[{ cookies: 'native', domains: ['store.test'] }]])
  await vi.advanceTimersByTimeAsync(2_500)
  expect(signing).toEqual({})
  await vi.advanceTimersByTimeAsync(1_000)
  expect(signing).toEqual({ value: 'authed' })
  expect(locator.mock.calls).toEqual([['#me'], ['#me'], ['#me']])
  expect(extension.fetch).not.toHaveBeenCalled()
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

test('after a sign-in a new hidden page asks, since an older one has not the cookies of the window', async () => {
  extension.isExtensionExposed.mockReturnValue(false)
  cloud.attachFrame.mockReset().mockImplementation(async ({ blank }) => {
    if (!blank) throw Error('enough')
    return { requestPermissions: async () => [{ allow: true }], evaluate: async () => ({ status: 200, isCheck: false, type: 'application/json', text: '{}' }) }
  })
  const sessions = open()
  const hidden = () => cloud.attachFrame.mock.calls.filter(([{ blank }]) => blank).length
  const ask = async () => { void watch(sessions.accountFetch('store', `${STORE}/me`)); await vi.advanceTimersByTimeAsync(0); return hidden() }
  expect([await ask(), await ask()]).toEqual([1, 1])
  void watch(sessions.signIn('store'))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await ask()).toBe(2)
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
