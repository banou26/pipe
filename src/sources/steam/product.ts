import type { Image, Requirements, Video } from '../../generated/schema/types.generated.ts'
import type { GameRow, SourceContext } from '../types.ts'
import type { Tables } from './ask.ts'
import type { Item } from './entry.ts'

import { fieldsOf } from '../fields.ts'
import { tidy } from '../html.ts'
import { askItems, askTables, CARD } from './ask.ts'
import { dayOf, pictureUrl, rowOf, shown } from './entry.ts'
import { blocksOf, linesOf } from './text.ts'
import { HIDDEN, languageOf, linkName, systemOf } from './words.ts'

type Amount = { amount: string, units: string }
type Needs = {
  os_version?: string
  processor?: string
  memory?: Amount
  graphics?: string
  directx?: string
  broadband?: boolean
  storage?: Amount
  sound_card?: string
  vr_support?: string
  notes?: string
  /** Instead of all others. */
  legacy_bbcode?: string
}
type Platform = { platform: number, minimum?: Needs, recommended?: Needs, requires_64bit?: boolean, requires_apple_silicon?: boolean }
type Trailer = {
  trailer_url_format: string
  /** Eight seconds without sound. */
  microtrailer: { filename: string, type: string }[]
  /** The whole film, which a few do not have. */
  adaptive_trailers?: { cdn_path: string, encoding: string }[]
  screenshot_medium?: string
  screenshot_small: string
  all_ages: boolean
}
type Screenshot = { filename: string, ordinal: number }
/** What a game's own page tells beside its entry in a list. */
type Page = Item & {
  full_description_bbcode?: string
  screenshots?: { all_ages_screenshots?: Screenshot[], mature_content_screenshots?: Screenshot[] }
  /** The others are only shown where there is no highlight. */
  trailers?: { highlights?: Trailer[], other_trailers?: Trailer[] }
  supported_languages?: { elanguage: number, eadditionallanguage: number, supported: boolean }[]
  links?: { link_type: number, url?: string }[]
  extra_details: {
    links_and_info?: { website?: string }
    system_requirements?: { platforms?: Platform[] }
    public_branch_time_updated?: number
  }
}

const PAGE = {
  ...CARD,
  include_supported_languages: true,
  include_full_description: true,
  include_screenshots: true,
  include_trailers: true,
  include_links: true,
  include_extra_details: true,
}

/** Whether only somebody signed in sees the page of a game. On every other page the store shows what is not for all ages too. */
const isHidden = ({ content_descriptorids = [] }: Item) => content_descriptorids.some(mark => HIDDEN.includes(mark))

const screenshotsOf = (item: Page): Image[] => {
  const { all_ages_screenshots = [], mature_content_screenshots = [] } = item.screenshots ?? {}
  return [...all_ages_screenshots, ...isHidden(item) ? [] : mature_content_screenshots]
    .sort((one, other) => one.ordinal - other.ordinal)
    .map(({ filename }) => {
      // Without a size it is the original, of several megabytes.
      const url = (size: string) => pictureUrl(filename.replace('.jpg', `.${size}.jpg`))
      return { url: url('1920x1080'), preview: url('600x338') }
    })
}

const videoOf = ({ trailer_url_format, adaptive_trailers = [], microtrailer, screenshot_medium, screenshot_small }: Trailer): Video => {
  const url = (path: string) => `https://video.fastly.steamstatic.com/store_trailers/${path}`
  return {
    files: [
      // With its sound, which Firefox cannot play.
      ...adaptive_trailers.flatMap(({ encoding, cdn_path }) =>
        encoding === 'hls_h264' ? { url: url(cdn_path), type: 'application/vnd.apple.mpegurl' } : []),
      ...microtrailer.flatMap(({ type, filename }) => type === 'video/webm' ? { url: url(filename), type } : []),
    ],
    thumbnail: pictureUrl(trailer_url_format, screenshot_medium ?? screenshot_small),
  }
}

const requirementsOf = ({ platform, minimum = {}, recommended = {}, requires_64bit, requires_apple_silicon }: Platform): Requirements[] => {
  const chips = [...requires_64bit ? ['64-bit processor and system'] : [], ...requires_apple_silicon ? ['Apple processor'] : []]
  const size = (part: Amount | undefined) => part && `${part.amount} ${part.units}`
  const linesFor = (needs: Needs) => {
    const lines = needs.legacy_bbcode ? linesOf(needs.legacy_bbcode) : Object.entries({
      OS: needs.os_version,
      Processor: needs.processor,
      Memory: size(needs.memory),
      Graphics: needs.graphics,
      DirectX: needs.directx,
      Network: needs.broadband && 'Broadband',
      Storage: size(needs.storage),
      'Sound card': needs.sound_card,
      VR: needs.vr_support,
      Notes: needs.notes,
    }).flatMap(([name, need]) => {
      const told = tidy(need || '')
      return told ? [`${name}: ${told}`] : []
    })
    return lines.length ? [...chips, ...lines] : []
  }
  const [system, least, best] = [systemOf(platform), linesFor(minimum), linesFor(recommended)]
  return system && least.length + best.length ? [{ system, minimum: least, recommended: best }] : []
}

const pageRow = (item: Page, tables?: Tables): GameRow => {
  const row = rowOf(item, tables)
  const { full_description_bbcode = '', trailers, supported_languages = [], links = [], extra_details } = item
  return {
    ...row,
    ...fieldsOf({
      description: () => blocksOf(full_description_bbcode, item.appid),
      screenshots: () => screenshotsOf(item),
      videos: () => (trailers?.highlights ?? trailers?.other_trailers ?? []).filter(({ all_ages }) => all_ages || !isHidden(item)).map(videoOf),
      languages: () => [...new Set(supported_languages.flatMap(({ supported, elanguage, eadditionallanguage }) =>
        supported ? languageOf(elanguage, eadditionallanguage) ?? [] : []))],
      requirements: () => (extra_details.system_requirements?.platforms ?? []).flatMap(requirementsOf),
      links: () => [
        { name: 'Homepage', url: extra_details.links_and_info?.website },
        ...links.map(({ link_type, url }) => ({ name: linkName(link_type), url })),
      ].flatMap(({ name, url }) => name && url ? [{ name, url }] : []),
    }),
    listing: {
      ...row.listing!,
      ...fieldsOf({ updatedAt: () => extra_details.public_branch_time_updated ? dayOf(extra_details.public_branch_time_updated) : undefined }),
    },
  }
}

export async function* game(uri: string, context: SourceContext): AsyncGenerator<GameRow> {
  const number = Number(uri.slice('steam:'.length))
  const askAs = async (country: string) => shown(await askItems([number], PAGE, country, context))[0] as Page | undefined
  const asked = askTables(context)
  const item = await askAs(context.country)
  if (!item) return
  yield pageRow(item)
  const { country, ...tables } = await asked
  const sold = country === context.country ? undefined : await askAs(country).catch(() => undefined)
  yield pageRow(sold ?? item, tables)
}
