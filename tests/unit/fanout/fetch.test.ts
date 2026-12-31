import { expect, test, vi } from 'vite-plus/test'

import { withBackoff, withDirectFetch } from '../../../fanout/index.ts'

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

test('the wait a store asks for is kept, within reason', async () => {
  const { waited, wait } = waits()
  const limited = (after: string) => new Response('', { status: 429, headers: { 'retry-after': after } })
  await withBackoff(answers(limited('4'), limited('600'), limited(new Date(Date.now() + 9_500).toUTCString()), new Response('')), wait)('https://a.test')
  expect(waited[0]).toBe(4_000)
  expect(waited[1]).toBe(15_000)
  expect(waited[2]).toBeGreaterThan(7_000)
  expect(waited[2]).toBeLessThan(10_000)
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
