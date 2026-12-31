import type { GameRow } from '../../../src/sources/types.ts'

import { expect, test } from 'vite-plus/test'

import { spoiled, told } from './context.ts'
import { lastRow, lastTaken, saved, STARDEW, stardew, UNKNOWN } from './gog-context.ts'

test('files name their language and their parts in the order in which they follow each other', async () => {
  const parts = (row: GameRow) => row.listing!.files!.map(({ language, parts }) => [language, parts.map(({ id }) => id)])
  const plague = await lastRow('1552771812', { ...UNKNOWN, files: saved('v1-a-plague-tale') })
  expect(parts(plague)).toEqual([['en', ['en1installer0', 'en1installer1', 'en1installer2', 'en1installer10']]])
  const files = saved('v1-heroes-3')
  files.downloads.language_packs = [{ ...files.downloads.installers[1], id: 'pl_pack', language: 'jp' }]
  files.downloads.installers[1].version = '3.2'
  const heroes = await lastRow('1207658787', { ...UNKNOWN, files })
  expect(heroes.title).toBe('Heroes of Might and Magic\u00ae 3: Complete')
  expect(heroes.listing!.version).toBe('4.0 (3.2) GOG 0.1')
  const polish = ['pl1installer0', 'pl1installer1']
  expect(parts(heroes)).toEqual([['en', ['en1installer0', 'en1installer1']], ['pl', polish], ['ja', polish]])
  expect(heroes.listing!.files!.map(({ kind }) => kind)).toEqual(['GAME', 'GAME', 'LANGUAGE'])
})

test('of a game with an installer for each language the English one comes first', async () => {
  const { files } = stardew()
  // As Divinity: Original Sin has them, in the order of their codes.
  files.downloads.installers = ['cz', 'de', 'en', 'fr'].flatMap(language => ['windows', 'mac'].map(os =>
    ({ id: `installer_${os}_${language}`, name: 'Game', os, language, version: `${language} ${os}`, total_size: 1, files: [] })))
  const { listing } = await lastRow(STARDEW, { ...stardew(), files })
  expect(listing!.files!.slice(0, 8).map(({ language, systems }) => [language, ...systems].join(' '))).toEqual([
    'en WINDOWS', 'en MACOS', 'cs WINDOWS', 'cs MACOS', 'de WINDOWS', 'de MACOS', 'fr WINDOWS', 'fr MACOS',
  ])
  expect(listing!.version).toBe('en windows')
})

test('the parts of a patch, each listed as a patch, are one file, and the newest patch comes first', async () => {
  const { files } = stardew()
  const patch = (number: number, name: string, size: number, os = 'windows', language = 'en') =>
    ({ id: `${language}1patch${number}`, name, os, language, version: '2', total_size: size, files: [{ id: `${language}1patch${number}`, size }] })
  // As Cyberpunk 2077 has them, in the order of the alphabet.
  files.downloads.patches = [
    patch(0, 'Patch (2.5 to 2.51)', 1), patch(1, 'Patch (2.5 to 2.51)', 2),
    patch(10, 'Patch (2.31 to 2.5)', 64), patch(11, 'Patch (2.3 to 2.31)', 128),
    patch(2, 'Patch (2.31 to 2.5)', 4), patch(3, 'Patch (2.31 to 2.5)', 8), patch(4, 'Patch (2.31 to 2.5)', 16, 'mac'),
    patch(0, 'Patch (2.5 to 2.51)', 5, 'windows', 'fr'),
  ]
  // Two extras of one name are two things.
  files.downloads.bonus_content = [1, 2].map(id => ({ id, name: 'wallpapers', total_size: id, files: [{ id, size: id }] }))
  const { listing } = await lastRow(STARDEW, { ...stardew(), files })
  expect(listing!.files!.slice(3).map(({ uri, name, systems, size, parts }) => [uri, name, systems, size, parts.map(({ id }) => id)])).toEqual([
    ['gog:1453375253/en1patch0', 'Patch (2.5 to 2.51)', ['WINDOWS'], 3, ['en1patch0', 'en1patch1']],
    ['gog:1453375253/en1patch2', 'Patch (2.31 to 2.5)', ['WINDOWS'], 76, ['en1patch2', 'en1patch3', 'en1patch10']],
    ['gog:1453375253/en1patch4', 'Patch (2.31 to 2.5)', ['MACOS'], 16, ['en1patch4']],
    ['gog:1453375253/en1patch11', 'Patch (2.3 to 2.31)', ['WINDOWS'], 128, ['en1patch11']],
    ['gog:1453375253/fr1patch0', 'Patch (2.5 to 2.51)', ['WINDOWS'], 5, ['fr1patch0']],
    ['gog:1453375253/1', 'wallpapers', [], 1, ['1']],
    ['gog:1453375253/2', 'wallpapers', [], 2, ['2']],
  ])
})

test('a version that GOG leaves empty is none', async () => {
  const { files } = stardew()
  Object.assign(files.downloads.installers[0], { version: '' })
  Object.assign(files.downloads.patches[0], { version: null })
  const { listing } = await lastRow(STARDEW, { ...stardew(), files })
  expect(told({ uri: '', title: '', listing })).not.toContain('version')
  const version = '1.6.15.24357.8705766150'
  expect(listing!.files!.map(({ version }) => version)).toEqual([undefined, version, version, undefined, undefined])
})

test('one odd group of files does not cost the others', async () => {
  const groups = { installers: 'GAME', patches: 'PATCH', bonus_content: 'EXTRA' }
  for (const { field, copy, change } of spoiled(stardew().files, ({ downloads }) => downloads)) {
    const { listing } = await lastTaken(STARDEW, { ...stardew(), files: copy })
    const left = ['GAME', 'GAME', 'GAME', 'PATCH', 'EXTRA'].filter(kind => kind !== groups[field as keyof typeof groups])
    expect(listing!.files!.map(({ kind }) => kind), change).toEqual(left)
  }
})
