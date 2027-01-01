import type { SourceContext } from '../../../src/sources/types.ts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { gog } from '../../../src/sources/gog/index.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const INIT = 'https://external-accounts.gog.com/login/providers/google/init?redirect_uri=https://login.gog.com/login_process/1/back'

/** GOG behind FKN's relay, which gives whoever asks the same the same answer again. `end` is the person coming through. */
const openRelay = ({ url = INIT }: { url?: string } = {}) => {
  const asked: { request: Request, init?: RequestInit | undefined }[] = []
  const given = new Map<string, Response>()
  const tokens: (string | undefined)[] = []
  const answer = ({ url: address, method }: Request) => {
    const path = new URL(address).pathname
    if (method === 'POST') return Response.json({ process_id: String(tokens.push(undefined)), process_init_url: url.replace('/1/', `/${tokens.length}/`), made: path })
    const id = Number(path.split('/').at(-1))
    if (id > tokens.length) return new Response('<title>Login</title>', { status: 404 })
    return Response.json(tokens[id - 1] ? { status: 'finished', login_token: tokens[id - 1] } : { status: 'in_progress' })
  }
  const context = {
    fetch: async (input, init) => {
      const request = new Request(input, init)
      asked.push({ request, init })
      const key = `${request.method} ${request.url}`
      if (!given.has(key)) given.set(key, answer(request))
      return given.get(key)!.clone()
    },
  } as SourceContext
  return { context, asked, end: (id: number, token: string) => { tokens[id - 1] = token } }
}
const next = async (steps: AsyncIterator<unknown>, ms = 0) => {
  const step = steps.next()
  await vi.advanceTimersByTimeAsync(ms)
  return step
}

test('GOG says where to sign in with an account of another site, is asked every two seconds, and then lets Pipe in', async () => {
  const { context, asked, end } = openRelay()
  const steps = gog.signInWith!('Google', context)[Symbol.asyncIterator]()
  expect(await next(steps)).toEqual({ done: false, value: { url: INIT } })
  const last = steps.next()
  await vi.advanceTimersByTimeAsync(5_900)
  expect(asked.map(({ request }) => `${request.method} ${new URL(request.url).pathname}`)).toEqual(['POST /login_process/google', 'GET /login_process/1', 'GET /login_process/1'])
  end(1, 'a b&c')
  await vi.advanceTimersByTimeAsync(100)
  expect(await last).toEqual({ done: false, value: { url: INIT, endUrl: 'https://login.gog.com/on_login_success_external?login_token=a%20b%26c' } })
  expect(await next(steps)).toEqual({ done: true, value: undefined })
  // The last answer holds the way into the account.
  expect(asked.map(({ init }) => init?.cache)).toEqual(asked.map(() => 'no-store'))
})

test('no two requests are the same, so that the relay gives nobody the sign-in of somebody else', async () => {
  const { context, asked, end } = openRelay()
  const [ana, ben] = [1, 2].map(() => gog.signInWith!('Steam', context)[Symbol.asyncIterator]()) as [AsyncIterator<unknown>, AsyncIterator<unknown>]
  const urls = [await next(ana), await next(ben)].map(({ value }) => (value as { url: string }).url)
  expect(urls).toEqual([INIT, INIT.replace('/1/', '/2/')])
  const [anas, bens] = [ana.next(), ben.next()]
  await vi.advanceTimersByTimeAsync(4_000)
  end(1, 'ana')
  await vi.advanceTimersByTimeAsync(2_000)
  expect(await anas).toMatchObject({ value: { endUrl: expect.stringContaining('=ana') } })
  end(2, 'ben')
  await vi.advanceTimersByTimeAsync(2_000)
  expect(await bens).toMatchObject({ value: { endUrl: expect.stringContaining('=ben') } })
  expect(new Set(asked.map(({ request }) => request.url)).size).toBe(asked.length)
})

test.each([
  ['http://external-accounts.gog.com/login'], ['https://gog.com.example.org/login'], ['https://notgog.com/login'], ['javascript:alert(1)'], ['/login'],
])('an address that is not one of GOG is not opened: %s', async url => {
  const steps = gog.signInWith!('Google', openRelay({ url }).context)[Symbol.asyncIterator]()
  await expect(steps.next()).rejects.toThrow()
})

test('an answer that does not come is asked for again, since the person may be through by then', async () => {
  const { context, end } = openRelay()
  let isDown = true
  const fetch: SourceContext['fetch'] = async (input, init) => isDown && init?.method === 'GET' ? new Response('', { status: 500 }) : context.fetch(input, init)
  const steps = gog.signInWith!('Google', { ...context, fetch })[Symbol.asyncIterator]()
  await next(steps)
  const last = steps.next()
  await vi.advanceTimersByTimeAsync(4_000)
  isDown = false
  end(1, 'ana')
  await vi.advanceTimersByTimeAsync(2_000)
  expect(await last).toMatchObject({ value: { endUrl: expect.stringContaining('=ana') } })
})

test('a request that ends without a word is given up after fifteen seconds', async () => {
  const { context, end } = openRelay()
  let isSilent = true
  const fetch: SourceContext['fetch'] = (input, init) => isSilent && init?.method === 'GET' ? new Promise(() => {}) : context.fetch(input, init)
  const steps = gog.signInWith!('Google', { ...context, fetch })[Symbol.asyncIterator]()
  await next(steps)
  const last = steps.next()
  await vi.advanceTimersByTimeAsync(3_000)
  isSilent = false
  end(1, 'ana')
  await vi.advanceTimersByTimeAsync(16_000)
  expect(await last).toMatchObject({ value: { endUrl: expect.stringContaining('=ana') } })

  const first = gog.signInWith!('Google', { ...context, fetch: () => new Promise(() => {}) })[Symbol.asyncIterator]().next()
  const failed = expect(first).rejects.toThrow('GOG did not answer')
  await vi.advanceTimersByTimeAsync(15_000)
  await failed
})

test('GOG forgets a sign-in after three minutes, and then it is over without a failure', async () => {
  const { context, asked } = openRelay()
  const steps = gog.signInWith!('Google', context)[Symbol.asyncIterator]()
  await next(steps)
  let end: unknown
  void steps.next().then(step => { end = step })
  await vi.advanceTimersByTimeAsync(179_000)
  expect(end).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(end).toEqual({ done: false, value: {} })
  expect(await next(steps)).toEqual({ done: true, value: undefined })
  const count = asked.length
  await vi.advanceTimersByTimeAsync(10_000)
  expect(asked).toHaveLength(count)
})

test('the asking ends with the person who leaves', async () => {
  const { context } = openRelay()
  const leaving = new AbortController()
  const fetch: SourceContext['fetch'] = async (input, init) => { leaving.signal.throwIfAborted(); return context.fetch(input, init) }
  const steps = gog.signInWith!('Google', { ...context, fetch })[Symbol.asyncIterator]()
  await next(steps)
  const last = steps.next()
  void last.catch(() => {})
  leaving.abort()
  await vi.advanceTimersByTimeAsync(2_000)
  await expect(last).rejects.toThrow()
})
