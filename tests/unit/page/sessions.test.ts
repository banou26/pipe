import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createSessions } from '../../../src/page/sessions.ts'

const NO = Error('Not now')
const { extension, cloud } = vi.hoisted(() => ({
  extension: { isExtensionExposed: vi.fn<() => boolean>(), fetch: vi.fn<() => Promise<Response>>(), attachFrame: vi.fn<() => Promise<object>>() },
  cloud: { attachFrame: vi.fn<() => Promise<object>>() },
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
  vi.stubGlobal('document', { createElement: () => ({ style: {}, setAttribute: () => {}, remove: () => {} }), body: { append: () => {} } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const STORE = 'https://store.test'
const open = () => {
  const sessions = createSessions({ store: { signInUrl: `${STORE}/login`, sessionUrl: `${STORE}/robots.txt`, domains: ['store.test'] } }, async origin => {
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

test('one no to the sheet of the extension ends a sign-in, and asks nobody again', async () => {
  const closed = Promise.withResolvers<void>()
  extension.isExtensionExposed.mockReturnValue(true)
  extension.attachFrame.mockResolvedValue({ backend: () => 'extension', closed: closed.promise, on: () => {}, goto: async () => {}, close: async () => closed.resolve() })
  // Without an end it would go on asking, so that a third time finds somebody.
  extension.fetch.mockRejectedValueOnce(NO).mockRejectedValueOnce(NO).mockResolvedValue(new Response())
  const signing = watch(open().signIn('store'))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(signing).toEqual({ value: 'refused' })
  expect(extension.fetch).toHaveBeenCalledTimes(1)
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
