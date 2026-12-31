import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { ASKED_BY_THE_BROWSER } from '../../../src/page/hosts.ts'

const root = new URL('../../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

/** Inside fkn.app an app reaches no other site than these. */
const { network } = (JSON.parse(read('package.json')) as { fkn: { network: string[] } }).fkn
const isListed = (host: string) => network.some(entry => entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : entry === host)

test('every site that the code names is in the manifest', () => {
  const files = readdirSync(new URL('src/', root), { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file) && !file.startsWith('generated/'))
  const named = new Set(files.flatMap(file => [...read(`src/${file}`).matchAll(/https:\/\/((?:\$\{\w+\}\.)?[\w-]+(?:\.[\w-]+)+)/g)].map(([, host]) => host!.replace(/^\$\{\w+\}/, 'any'))))
  expect(named.size).toBeGreaterThan(10)
  // Places to go to, which Pipe itself asks nothing.
  const links = ['fkn.app', 'www.gogalaxy.com']
  expect([...named].filter(host => !isListed(host) && !links.includes(host))).toEqual([])
})

test('every site that the privacy page names is in the manifest', () => {
  expect(Object.values(ASKED_BY_THE_BROWSER).flat().filter(host => !network.includes(host))).toEqual([])
})
