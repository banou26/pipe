import type { FileKind, GameFile } from '../../generated/schema/types.generated.ts'
import type { SourceContext } from '../types.ts'

import { fieldsOf } from '../fields.ts'
import { askJson } from './ask.ts'
import { languageOf, systemsOf } from './words.ts'

type Part = { id: string | number, size: number }
type Download = {
  id: string | number
  name: string
  os?: string
  language?: string
  version?: string | null
  files: Part[]
}
/** What GOG has to download of a product. */
export type Files = {
  title: string
  slug: string
  downloads: { [Group in 'installers' | 'patches' | 'language_packs' | 'bonus_content']?: Download[] }
}

export const askFiles = (id: string, context: SourceContext) =>
  askJson<Files>(`https://api.gog.com/products/${id}?expand=downloads&locale=en-US`, context, 404)

/** GOG lists part 10 before part 2. */
const byNumber = (one: { id: string | number }, other: { id: string | number }) =>
  String(one.id).localeCompare(String(other.id), 'en', { numeric: true })
/** Who downloads a game gets the first file for their system, and GOG begins with Arabic or Czech. */
const englishFirst = (one: Download, other: Download) => Number(other.language === 'en') - Number(one.language === 'en')

export const filesOf = (id: string, { installers = [], patches = [], language_packs = [], bonus_content = [] }: Files['downloads']) => {
  const fileOf = (kind: FileKind, downloads: Download[]): GameFile => {
    const [{ id: file, name, os, language, version }] = downloads as [Download]
    const parts = downloads.flatMap(({ files }) => files).sort(byNumber)
    return {
      uri: `gog:${id}/${file}`,
      name,
      kind,
      systems: systemsOf([os ?? '']),
      language: language && languageOf(language),
      version: version || undefined,
      // GOG says 0 where it does not know, as for the extras of a pack.
      size: parts.reduce((sum, { size }) => sum + size, 0) || undefined,
      parts: parts.map(({ id, size }) => ({ id: String(id), size: size || undefined })),
      // It gives no file without an account, not even of a free game.
      isFree: false,
    }
  }
  return Object.values(fieldsOf({
    installers: () => installers.toSorted(englishFirst).map(download => fileOf('GAME', [download])),
    // Each part of a patch is listed as a patch of its own, all by the same name.
    patches: () => [...Map.groupBy(patches.toSorted(byNumber), ({ name, os, language }) => [name, os, language].join()).values()]
      .map(parts => fileOf('PATCH', parts)),
    languages: () => language_packs.map(download => fileOf('LANGUAGE', [download])),
    extras: () => bonus_content.map(download => fileOf('EXTRA', [download])),
  })).flat()
}
