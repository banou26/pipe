import type { System } from '../../generated/schema/types.generated.ts'

import { GENRES } from '../genres.ts'

// Steam's numbers for things, as Pipe says them. Those of languages and links are named by the scripts of its own pages.

const LANGUAGES = 'en de fr it ko es zh-Hans zh-Hant ru th ja pt pl da nl fi no sv hu cs ro tr pt-BR bg el ar uk es-419 vi zh-Hans id ms'.split(' ')
const MORE_LANGUAGES = [
  'af sq am hy as az bn eu be bs ca chr hr fa-AF et fil gl ka gu pa-Guru ha he hi is ig id ga kn kk km quc rw kok ky lv lt lb mk ms ml mt mi mr mn',
  'ne or fa qu sco sr pa-Arab sd si sk sl ckb st sw tg ta tt te ti tn tk ur ug uz ca-valencia cy wo xh yo zu',
].join(' ').split(' ')
/** The first number is -1 for a language that only the second one names. */
export const languageOf = (language: number, more: number) => LANGUAGES[language] ?? MORE_LANGUAGES[more]

const LINKS = [
  'YouTube', 'Facebook', 'X', 'Twitch', 'Discord', 'QQ', 'VK', 'Bilibili', 'Weibo', 'Reddit', 'Instagram', 'Tumblr', 'Tieba', 'TikTok', 'Telegram',
  'LinkedIn', 'WeChat', 'QQ', 'Douyin', 'Bluesky', 'Mastodon', 'Threads', 'QQ channel', 'RedNote',
]
export const linkName = (type: number) => LINKS[type - 1]

const SYSTEMS: readonly System[] = ['WINDOWS', 'MACOS', 'LINUX']
/** By the number that requirements give it. */
export const systemOf = (platform: number) => SYSTEMS[platform - 1]
export type Platforms = { windows?: boolean, mac?: boolean, steamos_linux?: boolean }
export const systemsOf = ({ windows, mac, steamos_linux }: Platforms) => SYSTEMS.filter((_, index) => [windows, mac, steamos_linux][index])

/** The tag for each of Pipe's genres. */
export const GENRE_TAGS: Readonly<Record<string, number>> = {
  action: 19,
  adventure: 21,
  'card-game': 1666,
  educational: 1036,
  fighting: 1743,
  horror: 1667,
  platformer: 1625,
  puzzle: 1664,
  racing: 699,
  rpg: 122,
  shooter: 1774,
  simulation: 599,
  sports: 701,
  strategy: 9,
  survival: 1662,
  'visual-novel': 3799,
}
export const genresOf = (tags: readonly number[]) => tags.flatMap(tag => GENRES.find(({ id }) => GENRE_TAGS[id] === tag)?.name ?? [])

/** The marks for sexual content that the store hides from whoever is not signed in. */
export const HIDDEN: readonly number[] = [3, 4]
