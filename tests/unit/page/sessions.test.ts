import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createSessions } from '../../../src/page/sessions.ts'

const NO = Error('Not now')
const { extension, cloud } = vi.hoisted(() => ({
  extension: { isExtensionExposed: vi.fn<() => boolean>(), fetch: vi.fn<() => Promise<Response>>(), attachFrame: vi.fn<() => Promise<object>>() },
  cloud: { attachFrame: vi.fn<(options: { cookies: string, blank?: object }) => Promise<object>>() },
}))
vi.mock('@fkn/lib/cloud/frame', () => cloud)
vi.mock('@fkn/lib/cloud/fetch', () => ({ fetch: undefined }))
vi.mock('@fkn/lib/extension', () => ({
  ...extension,
  isPermissionDenied: (error: unknown) => error === NO,
  isLocatorDenied: () => false,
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
const open = () => {
  const sessions = createSessions({ store: { url: STORE, signInUrl: `${STORE}/login`, domains: ['store.test'] } }, async origin => {
    try { return (await sessions.accountFetch(origin, `${STORE}/me`)).ok } catch { return false }
  })
  return sessions
}
/** What a promise came to, undefined while it is out. */
const watch = <Value>(promise: Promise<Value>) => {
  const seen: { value?: Value, error?: unknown } = {}
  promise.then(value => { seen.value = value }, error => { seen.error = error })
  return seen
}

/** The window of a sign-in with the extension. */
const openWindow = () => {
  const closed = Promise.withResolvers<void>()
  extension.isExtensionExposed.mockReturnValue(true)
  extension.attachFrame.mockResolvedValue({ backend: () => 'extension', closed: closed.promise, on: () => {}, goto: async () => {}, close: async () => closed.resolve() })
}

// The window's keeper looks once a second whether somebody is there, and waits five seconds for each answer.
for (const [when, wait] of [['at once', 0], ['between two looks', 5_500]] as const) {
  test(`a no to the sheet of the extension, ${when}, ends a sign-in and asks nobody again until the next one`, async () => {
    openWindow()
    // Without an end it would go on asking, so that a third time finds somebody.
    extension.fetch.mockReset().mockImplementationOnce(() => new Promise((_resolve, reject) => { setTimeout(() => reject(NO), wait) }))
      .mockRejectedValueOnce(NO).mockResolvedValue(new Response())
    const sessions = open()
    const first = watch(sessions.signIn('store'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(first).toEqual({ value: 'refused' })
    expect(extension.fetch).toHaveBeenCalledTimes(1)

    openWindow()
    extension.fetch.mockReset().mockResolvedValue(new Response())
    const second = watch(sessions.signIn('store'))
    await vi.advanceTimersByTimeAsync(2_000)
    expect(second).toEqual({ value: 'authed' })
  })
}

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
