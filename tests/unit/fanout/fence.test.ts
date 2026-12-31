import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

const folder = new URL('../../../fanout/', import.meta.url)
const imported = (text: string) => [...text.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']*)'/g)].map(match => match[1]!)
const outside = (paths: string[]) => paths.filter(path => !/^\.\/[\w-]+\.ts$/.test(path))

test('fanout imports nothing of the app, so that it can leave as a package', () => {
  const files = readdirSync(folder)
  expect(files.length).toBeGreaterThan(5)
  for (const file of files) expect(outside(imported(readFileSync(new URL(file, folder), 'utf8'))), file).toEqual([])
})

test('the fence sees an import of the app', () => {
  expect(outside(imported("import type { Game } from '../src/game.ts'\nimport { a } from './ask.ts'\nvoid import('../x.ts')")))
    .toEqual(['../src/game.ts', '../x.ts'])
})
