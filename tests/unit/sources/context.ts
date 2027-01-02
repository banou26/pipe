// What the tests of every source share. The answers of itch.io go by the way a request leaves, so it has a `fakeContext` of its own.
import type { GameRow, Source, SourceContext } from '../../../src/sources/types.ts'

import { expect } from 'vite-plus/test'

import { checkRow } from '../../../src/worker/check.ts'

/** JSON for an object, a page for a text, and nothing but its status for a number. */
type Given = object | string | number
export type Answer = Given | ((url: URL) => Given | Promise<Given>)
export type Answers = Record<string, Answer>

/** Stands in for the network. `answers` go by host and path, and an address without one fails as if it could not be reached. */
export const fakeContext = (answers: Answers, country = 'JP') => {
  const asked: URL[] = []
  const askedSignedIn: Request[] = []
  const answer = async (url: URL) => {
    const known = answers[url.host + url.pathname]
    const given = await (typeof known === 'function' ? known(url) : known)
    if (given === undefined) throw Error(`Nothing answers ${url.href}`)
    if (typeof given === 'number') return new Response('{}', { status: given, headers: { 'content-type': 'application/json' } })
    if (typeof given === 'string') return new Response(given, { headers: { 'content-type': 'text/html; charset=UTF-8' } })
    return Response.json(given)
  }
  const context: SourceContext = {
    country,
    fetch: input => {
      const url = new URL(new Request(input).url)
      asked.push(url)
      return answer(url)
    },
    ownFetch: () => Promise.reject(Error('It answers the relay')),
    accountFetch: (input, init) => {
      // In a browser any word is an address, below that of the page.
      const request = new Request(new URL(String(input), 'https://pipe.test'), init)
      askedSignedIn.push(request)
      return answer(new URL(request.url))
    },
  }
  return { context, asked, askedSignedIn }
}

/** The rows as the app takes them in, and what its check had to leave out of them. */
export const taken = (source: Source, rows: readonly GameRow[]) => {
  const faults: string[] = []
  return { rows: rows.flatMap(row => checkRow(row, source, fault => { faults.push(fault) }) ?? []), faults }
}

/** The rows, once each field of them is as the schema has it. */
export const checked = (source: Source, rows: readonly GameRow[]) => {
  expect(taken(source, rows).faults).toEqual([])
  return rows
}

/** The names of all that a row tells. */
export const told = ({ listing, ...row }: GameRow) =>
  Object.entries({ ...row, ...listing }).flatMap(([name, value]) => value === undefined ? [] : [name]).sort()

/** The answer again and again, each time with another field of one of its parts gone, empty or of another kind. */
export const spoiled = <Answer extends object>(answer: Answer, partOf: (answer: Answer) => object) =>
  Object.keys(partOf(answer)).flatMap(field => [undefined, null, {}, 5, '', [null]].map(value => {
    const copy = structuredClone(answer)
    Object.assign(partOf(copy), { [field]: value })
    return { field, copy, change: `${field}: ${JSON.stringify(value)}` }
  }))
