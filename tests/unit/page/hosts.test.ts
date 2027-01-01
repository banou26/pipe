import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { HOSTS, isNamed } from '../../../src/page/hosts.ts'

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
  const links = ['fkn.app', 'github.com', 'steamcommunity.com', 'www.fkn.app', 'www.gogalaxy.com']
  expect([...named].filter(host => !isListed(host) && !links.includes(host))).toEqual([])
})

test('the manifest has every site that a page of Pipe asks itself, and none that only a frame or a download asks', () => {
  const sites = Object.values(HOSTS)
  expect(sites.flatMap(({ own }) => own).filter(host => !network.includes(host))).toEqual([])
  expect(sites.flatMap(({ inside = [] }) => inside).filter(isListed)).toEqual([])
})

test('a picture in a text is asked only at a site that the privacy page names', () => {
  expect(['https://items.gog.com/a.png', 'https://images-3.gog-statics.com/a.png', 'https://img.itch.zone/a.png'].every(isNamed)).toBe(true)
  expect(['https://i.imgur.com/a.png', 'https://othergog-statics.com/a.png', 'https://img.itch.zone.test/a.png', 'https://html.itch.zone/a.png'].some(isNamed)).toBe(false)
})
