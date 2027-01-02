import type { GameRow } from '../sources/types.ts'
import type { Row } from './clusters.ts'
import type { Choices } from './store.ts'

import { isFree, isOwn } from './identity.ts'

/**
 * What was said last, `at` when. A followed or hidden game keeps its card, so that the library shows it at once, and whether
 * each entry was free, which tells what is one game before the prices come.
 */
type Said = { on: boolean, at: number, row?: GameRow, isFree?: boolean | undefined }

/**
 * The person's choices as kept in their storage, each under what it is about: `follow gog:1`, `hide gog:1`,
 * `same gog:1 itch:a.b`, `apart gog:1 itch:a.b`, `link gog`. Of two copies, the later word on each counts.
 */
export type Kept = Record<string, Said>

const isSaid = (value: unknown): value is Said => {
  const { on, at } = (value ?? {}) as Partial<Said>
  return typeof on === 'boolean' && Number.isFinite(at)
}

/**
 * Undefined for a text that this version of Pipe cannot read. Kinds of choices that a newer one added stay, or two tabs would
 * write them in and out for ever.
 */
export const readKept = (text: string): Kept | undefined => {
  if (!text) return {}
  try {
    const file = JSON.parse(text) as { version?: unknown, choices?: Record<string, unknown> } | null
    if (file?.version !== 1) return undefined
    return Object.fromEntries(Object.entries(file.choices ?? {}).filter((entry): entry is [string, Said] => isSaid(entry[1])))
  } catch {
    return undefined
  }
}
export const parseKept = (text: string) => readKept(text) ?? {}

/** The same text for the same choices, whatever order they came in, so that two tabs can tell when they agree. Empty without any. */
export const serializeKept = (kept: Kept) => {
  const choices = Object.entries(kept).sort(([one], [other]) => one < other ? -1 : 1)
  return choices.length ? JSON.stringify({ version: 1, choices: Object.fromEntries(choices) }) : ''
}

/** Two that spoke at the same moment have to agree on one of their words, whichever. */
const isLater = (said: Said, before: Said) => said.at > before.at || said.at === before.at && JSON.stringify(said) > JSON.stringify(before)

export const mergeKept = (one: Kept, other: Kept): Kept => {
  const merged = { ...one }
  for (const [key, said] of Object.entries(other)) {
    if (!merged[key] || isLater(said, merged[key])) merged[key] = said
  }
  return merged
}

const pairKey = (what: 'same' | 'apart', one: string, other: string) => `${what} ${[one, other].sort().join(' ')}`

/** Every choice with the new ones, said `at` a time later than all before, whatever the clock says. */
const say = (kept: Kept, said: Record<string, Omit<Said, 'at'>>, now: number): Kept => {
  const at = Math.max(now, ...Object.values(kept).map(before => before.at + 1))
  return { ...kept, ...Object.fromEntries(Object.entries(said).map(([key, what]) => [key, { ...what, at }])) }
}

/**
 * What a card shows of an entry, without what only its store can say of today: the price, whether it is out, and whether the
 * person owns it. Ids that others gave a store's entry go too, since they may take them back.
 */
const cardOf = (row: Row): GameRow => {
  const { uri, ids, title, kind, developers, publishers, releaseDate, systems, covers, listing } = row
  return {
    uri, title, kind, developers, publishers, releaseDate, systems, covers,
    ids: ids?.filter(id => !row.isStore || isOwn(row, id)),
    listing: listing && { url: listing.url, webPlayer: listing.webPlayer },
  }
}

/** `entries` are those of one game: what is said holds for all of them. */
export const mark = (kept: Kept, what: 'follow' | 'hide', entries: readonly Row[], on: boolean, now = Date.now()) =>
  say(kept, Object.fromEntries(entries.map(row => [`${what} ${row.uri}`, on ? { on, row: cardOf(row), isFree: isFree(row) } : { on }])), now)

/** Whether what the person owns at this store belongs in their library. */
export const link = (kept: Kept, origin: string, on: boolean, now = Date.now()) => say(kept, { [`link ${origin}`]: { on } }, now)

/**
 * Nobody's choices together with those that the person who takes them over has made here. Of a store only that person's word counts,
 * or one that was just tried here would be disconnected on their other devices. But one that is connected here stays so.
 */
export const adopt = (nobodys: Kept, theirs: Kept, now = Date.now()) => {
  const connected = Object.keys(nobodys).filter(key => key.startsWith('link ') && nobodys[key]!.on && !theirs[key])
  const others = Object.entries(nobodys).filter(([key]) => !key.startsWith('link '))
  return say(mergeKept(theirs, Object.fromEntries(others)), Object.fromEntries(connected.map(key => [key, { on: true }])), now)
}

/** These entries are one game, whatever was said of any two of them. Every pair is said, so that one can leave alone. */
export const join = (kept: Kept, uris: readonly string[], now = Date.now()) =>
  say(kept, Object.fromEntries(uris.flatMap((one, index) => uris.slice(index + 1).flatMap(other => [
    [pairKey('same', one, other), { on: true }],
    ...kept[pairKey('apart', one, other)] ? [[pairKey('apart', one, other), { on: false }]] : [],
  ]))), now)

/** The entries `uris` are another game than `others`. */
export const split = (kept: Kept, uris: readonly string[], others: readonly string[], now = Date.now()) =>
  say(kept, Object.fromEntries(uris.flatMap(uri => others.flatMap(other => [
    [pairKey('apart', uri, other), { on: true }],
    ...kept[pairKey('same', uri, other)] ? [[pairKey('same', uri, other), { on: false }]] : [],
  ]))), now)

export const choicesOf = (kept: Kept): Choices & { rows: GameRow[], links: ReadonlySet<string> } => {
  const on = Object.entries(kept).filter(([, said]) => said.on).map(([key, { row, isFree }]) => ({ words: key.split(' '), row, isFree }))
  const about = (what: string) => on.filter(({ words }) => words[0] === what)
  return {
    follows: new Set(about('follow').map(({ words }) => words[1]!)),
    hides: new Set(about('hide').map(({ words }) => words[1]!)),
    joined: about('same').map(({ words }) => words.slice(1)),
    apart: about('apart').map(({ words }) => [words[1]!, words[2]!] as const),
    rows: on.flatMap(({ row }) => row ?? []),
    wereFree: new Map(on.map(({ words, isFree }) => [words[1]!, isFree])),
    links: new Set(about('link').map(({ words }) => words[1]!)),
  }
}
