import type { Fetch } from '../../../fanout/index.ts'
import type { GameRow, SourceContext } from '../../../src/sources/types.ts'

import { readFileSync } from 'node:fs'
import { expect } from 'vite-plus/test'

import { itch } from '../../../src/sources/itch/index.ts'
import { checkRow } from '../../../src/worker/check.ts'

/** A saved page, feed or card. */
export const saved = (name: string) => readFileSync(new URL(`../../fixtures/itch/${name}`, import.meta.url), 'utf8')
/** The answer of `data.json` beside a game's page. */
export const savedData = (game: string) => JSON.parse(saved('data.json'))[game]

/** A page for a text, JSON for an object, nothing but its status for a number, what goes wrong for an error, or a whole answer. */
type Given = object | string | number | Error | Response
type Answer = Given | ((request: Request) => Given | Promise<Given>)

/** Stands in for the network. `answers` go by the way a request leaves and by its address without the query: `own itch.io/search`. */
export const fakeContext = (answers: Record<string, Answer>) => {
  const asked: Request[] = []
  const via = (way: string): Fetch => async (input, init) => {
    const request = new Request(input, init)
    asked.push(request)
    const { host, pathname } = new URL(request.url)
    const known = answers[`${way} ${host}${pathname}`]
    const given = await (typeof known === 'function' ? known(request) : known)
    if (given === undefined) throw Error(`Nothing answers ${way} ${request.url}`)
    if (given instanceof Error) throw given
    if (given instanceof Response) return given
    if (typeof given === 'number') return new Response('', { status: given })
    return typeof given === 'string' ? new Response(given) : Response.json(given)
  }
  const context: SourceContext = { country: 'JP', fetch: via('fetch'), ownFetch: via('own'), accountFetch: via('account') }
  return { context, asked, addresses: () => asked.map(({ url }) => url) }
}

/** The rows, once each field of them is as the schema has it. */
export const checked = <Row extends GameRow>(rows: readonly Row[]) => {
  const faults: string[] = []
  for (const row of rows) checkRow(row, itch, fault => faults.push(fault))
  expect(faults).toEqual([])
  return rows
}
