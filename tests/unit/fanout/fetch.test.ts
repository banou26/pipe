import { expect, test, vi } from 'vite-plus/test'

import { ASK_BOUND_MS, withBackoff, withBusy, withDirectFetch, withMemory } from '../../../fanout/index.ts'

const answers = (...given: (Response | Error)[]) => vi.fn(async () => {
  const next = given.shift()
  if (!next || next instanceof Error) throw next ?? Error('asked too often')
  return next
})
const waits = () => {
  const waited: number[] = []
  return { waited, wait: async (ms: number) => { waited.push(ms) } }
}

test('a gateway that says "not now" and a dropped connection are asked again', async () => {
  const { waited, wait } = waits()
  const fetch = answers(new Response('', { status: 504 }), Error('dropped'), new Response('here'))
  expect(await (await withBackoff(fetch, wait)('https://a.test')).text()).toBe('here')
  expect(waited).toEqual([1_000, 2_000])
})

test('so is an answer that says "not now" with status 200, and only what comes after it is kept', async () => {
  const { waited, wait } = waits()
  const asked = answers(new Response('', { headers: { reason: '16' } }), new Response('here'))
  const fetch = withMemory(withBackoff(withBusy(asked, ({ headers }) => headers.has('reason')), wait))
  for (const _ of [1, 2]) expect(await (await fetch('https://a.test')).text()).toBe('here')
  expect(waited).toEqual([1_000])
})

test('each further try has a parameter of its own, and nothing else changes', async () => {
  const { wait } = waits()
  const asked: Request[] = []
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(new Request(input, init))
    return Promise.resolve(new Response('', { status: asked.length % 3 ? 503 : 200 }))
  }
  await withBackoff(fetch, wait)('https://a.test/list?page=2', { headers: { accept: 'text/html' } })
  await withBackoff(fetch, wait)(new Request('https://a.test/one', { headers: { accept: 'text/plain' } }), { method: 'POST' })
  const [first, second, third, one, oneAgain] = asked
  expect([first!.url, one!.url]).toEqual(['https://a.test/list?page=2', 'https://a.test/one'])
  expect(second!.url).toMatch(/^https:\/\/a\.test\/list\?page=2&_=[\w-]{36}$/)
  expect(third!.url).not.toBe(second!.url)
  expect(second!.headers.get('accept')).toBe('text/html')
  expect([oneAgain!.method, oneAgain!.headers.get('accept'), new URL(oneAgain!.url).pathname]).toEqual(['POST', 'text/plain', '/one'])
})

const limited = (after: string) => new Response('', { status: 429, headers: { 'retry-after': after } })

test('the wait a store asks for is kept', async () => {
  const { waited, wait } = waits()
  await withBackoff(answers(limited('4'), limited(new Date(Date.now() + 9_500).toUTCString()), new Response('')), wait)('https://a.test')
  expect(waited[0]).toBe(4_000)
  expect(waited[1]).toBeGreaterThan(7_000)
  expect(waited[1]).toBeLessThan(10_000)
})

test('a store that asks for a long wait is not asked again', async () => {
  const { waited, wait } = waits()
  const fetch = answers(limited('600'), new Response(''))
  expect((await withBackoff(fetch, wait)('https://a.test')).status).toBe(429)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(waited).toEqual([])
})

test('a refusal is an answer, and the fourth failure is the last', async () => {
  const { wait } = waits()
  for (const status of [404, 500]) {
    const fetch = answers(new Response('', { status }))
    expect((await withBackoff(fetch, wait)('https://a.test')).status).toBe(status)
    expect(fetch).toHaveBeenCalledTimes(1)
  }
  const down = answers(Error('1'), Error('2'), Error('3'), Error('4'))
  await expect(withBackoff(down, wait)('https://a.test')).rejects.toThrow('4')
})

test('nobody is asked again for someone who left', async () => {
  const { waited, wait } = waits()
  const abort = new AbortController()
  const fetch = vi.fn(async () => { abort.abort(); throw Error('aborted') })
  await expect(withBackoff(fetch, wait)('https://a.test', { signal: abort.signal })).rejects.toThrow()
  expect(waited).toEqual([])
})

test('the browser asks the named addresses itself, without cookies, and the relay asks the rest', async () => {
  const relay = vi.fn(async () => new Response('relay'))
  const browser = vi.fn(async () => new Response('browser'))
  const fetch = withDirectFetch(relay, browser, url => url.origin === 'https://open.test' && url.pathname !== '/closed')
  const by = async (input: RequestInfo | URL) => (await fetch(input, { credentials: 'include' })).text()
  expect(await by('https://open.test/a')).toBe('browser')
  expect(await by(new URL('https://open.test/b'))).toBe('browser')
  expect(await by(new Request('https://open.test/c'))).toBe('browser')
  expect(browser).toHaveBeenLastCalledWith(expect.anything(), { credentials: 'omit' })
  for (const other of ['https://open.test/closed', 'https://open.test.evil.test/', 'https://sub.open.test/', 'http://open.test/', 'not a url']) expect(await by(other), other).toBe('relay')
})

test('a GET is asked once for everyone, also at the same time, until its answer is old', async () => {
  vi.useFakeTimers()
  try {
    let count = 0
    const asked = vi.fn(async () => new Response(`answer ${++count}`))
    const fetch = withMemory(asked, { keepMs: 1_000 })
    const read = async (url: string, init?: RequestInit) => (await fetch(url, init)).text()
    expect(await Promise.all([read('https://a.test/1'), read('https://a.test/1')])).toEqual(['answer 1', 'answer 1'])
    expect(await read('https://a.test/1')).toBe('answer 1')
    expect(await read('https://a.test/2')).toBe('answer 2')
    expect(await read('https://a.test/1', { headers: { accept: 'text/html' } })).toBe('answer 3')
    vi.advanceTimersByTime(1_001)
    expect(await read('https://a.test/1')).toBe('answer 4')
    expect(asked).toHaveBeenCalledTimes(4)
  } finally {
    vi.useRealTimers()
  }
})

test('a POST, a refusal and a failure are asked anew', async () => {
  const fetch = withMemory(answers(new Response('a'), new Response('b'), new Response('', { status: 404 }), Error('dropped'), new Response('here')))
  expect(await (await fetch('https://a.test', { method: 'POST' })).text()).toBe('a')
  expect(await (await fetch('https://a.test', { method: 'POST' })).text()).toBe('b')
  expect((await fetch('https://a.test')).status).toBe(404)
  await expect(fetch('https://a.test')).rejects.toThrow('dropped')
  expect(await (await fetch('https://a.test')).text()).toBe('here')
})

test('what is asked with `no-store` is asked each time, and stands for nobody else', async () => {
  const fetch = withMemory(answers(new Response('a'), new Response('b'), new Response('c')))
  const read = async (init?: RequestInit) => (await fetch('https://a.test', init)).text()
  expect([await read({ cache: 'no-store' }), await read({ cache: 'no-store' }), await read(), await read()]).toEqual(['a', 'b', 'c', 'c'])
})

test('an asker who leaves stops waiting, and the others still get the answer', async () => {
  let answer = (_response: Response) => {}
  const asked = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(resolve => { answer = resolve }))
  const fetch = withMemory(asked)
  const abort = new AbortController()
  const [left, stays] = [fetch('https://a.test', { signal: abort.signal }), fetch('https://a.test')]
  abort.abort()
  await expect(left).rejects.toThrow()
  answer(new Response('here'))
  expect(await (await stays).text()).toBe('here')
  expect(asked).toHaveBeenCalledTimes(1)
  expect(asked.mock.calls[0]![1]).not.toHaveProperty('signal')
})

test('an answer that breaks off is asked for anew, and one that came whole keeps its status and headers', async () => {
  const half = new ReadableStream({
    start: controller => controller.enqueue(new TextEncoder().encode('{"title":"Moo')),
    pull: controller => controller.error(TypeError('network error')),
  })
  const fetch = withMemory(answers(new Response(half), Response.json({ title: 'Moon' }, { status: 201, headers: { reason: '1' } })))
  await expect(fetch('https://a.test')).rejects.toThrow('network error')
  const whole = await fetch('https://a.test')
  expect([whole.status, whole.headers.get('reason'), await whole.json()]).toEqual([201, '1', { title: 'Moon' }])
  expect((await withMemory(answers(new Response(null, { status: 204 })))('https://a.test')).status).toBe(204)
})

test('only so many answers are kept, the oldest go first', async () => {
  const asked = vi.fn(async (input: RequestInfo | URL) => new Response(String(input as string)))
  const fetch = withMemory(asked, { most: 2 })
  for (const path of ['1', '2', '3', '2', '3', '1']) await fetch(`https://a.test/${path}`)
  expect(asked.mock.calls.map(([url]) => (url as string).at(-1))).toEqual(['1', '2', '3', '1'])
})

test('a request that hangs is made anew once an ask would have given it up, and one that took long is kept from its answer on', async () => {
  vi.useFakeTimers()
  try {
    const asked = vi.fn((): Promise<Response> => asked.mock.calls.length === 1 ? new Promise(() => {}) : new Promise(resolve => { setTimeout(resolve, ASK_BOUND_MS - 1, new Response('here')) }))
    const fetch = withMemory(asked)
    void fetch('https://a.test')
    await vi.advanceTimersByTimeAsync(ASK_BOUND_MS + 1)
    const second = fetch('https://a.test')
    await vi.advanceTimersByTimeAsync(ASK_BOUND_MS)
    expect(await (await second).text()).toBe('here')
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(await (await fetch('https://a.test')).text()).toBe('here')
    expect(asked).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
