import type { GameRow } from '../sources/types.ts'
import type { Choices } from './store.ts'

/** What was said last, `at` when. A followed game keeps its entry as it was, so that the library shows it at once. */
type Said = { on: boolean, at: number, row?: GameRow }

/**
 * The person's choices as kept in their storage, each under what it is about: `follow gog:1`, `hide gog:1`,
 * `same gog:1 itch:a.b`, `apart gog:1 itch:a.b`, `link gog`. Of two copies, the later word on each counts.
 */
export type Kept = Record<string, Said>

const KEY = /^(?:follow|hide|link) \S+$|^(?:same|apart) \S+ \S+$/

const isSaid = (value: unknown): value is Said => {
  const { on, at } = (value ?? {}) as Partial<Said>
  return typeof on === 'boolean' && Number.isFinite(at)
}

export const parseKept = (text: string): Kept => {
  try {
    const file = JSON.parse(text) as { version?: unknown, choices?: Record<string, unknown> } | null
    if (file?.version !== 1) return {}
    return Object.fromEntries(Object.entries(file.choices ?? {}).filter((entry): entry is [string, Said] => KEY.test(entry[0]) && isSaid(entry[1])))
  } catch {
    return {}
  }
}

/** The same text for the same choices, whatever order they came in, so that two tabs can tell when they agree. */
export const serializeKept = (kept: Kept) =>
  JSON.stringify({ version: 1, choices: Object.fromEntries(Object.entries(kept).sort(([one], [other]) => one < other ? -1 : 1)) })

export const mergeKept = (one: Kept, other: Kept): Kept => {
  const merged = { ...one }
  for (const [key, said] of Object.entries(other)) {
    if (!merged[key] || merged[key].at < said.at) merged[key] = said
  }
  return merged
}

const pairKey = (what: 'same' | 'apart', one: string, other: string) => `${what} ${[one, other].sort().join(' ')}`

/** Every choice with the new ones, said `at` a time later than all before, whatever the clock says. */
const say = (kept: Kept, said: Record<string, Omit<Said, 'at'>>, now: number): Kept => {
  const at = Math.max(now, ...Object.values(kept).map(before => before.at + 1))
  return { ...kept, ...Object.fromEntries(Object.entries(said).map(([key, what]) => [key, { ...what, at }])) }
}

/** `entries` are those of one game: a follow or its end holds for all of them. */
export const follow = (kept: Kept, entries: readonly GameRow[], on: boolean, now = Date.now()) =>
  say(kept, Object.fromEntries(entries.map(row => [`follow ${row.uri}`, on ? { on, row } : { on }])), now)

export const hide = (kept: Kept, uris: readonly string[], on: boolean, now = Date.now()) =>
  say(kept, Object.fromEntries(uris.map(uri => [`hide ${uri}`, { on }])), now)

/** Whether what the person owns at this store belongs in their library. */
export const link = (kept: Kept, origin: string, on: boolean, now = Date.now()) => say(kept, { [`link ${origin}`]: { on } }, now)

/** These entries are one game, whatever was said of any two of them. Every pair is said, so that one can leave alone. */
export const join = (kept: Kept, uris: readonly string[], now = Date.now()) =>
  say(kept, Object.fromEntries(uris.flatMap((one, index) => uris.slice(index + 1).flatMap(other => [
    [pairKey('same', one, other), { on: true }],
    ...kept[pairKey('apart', one, other)] ? [[pairKey('apart', one, other), { on: false }]] : [],
  ]))), now)

/** The entry `uri` is another game than `others`. */
export const split = (kept: Kept, uri: string, others: readonly string[], now = Date.now()) =>
  say(kept, Object.fromEntries(others.flatMap(other => [
    [pairKey('apart', uri, other), { on: true }],
    ...kept[pairKey('same', uri, other)] ? [[pairKey('same', uri, other), { on: false }]] : [],
  ])), now)

export const choicesOf = (kept: Kept): Choices & { rows: GameRow[], links: ReadonlySet<string> } => {
  const on = Object.entries(kept).filter(([, said]) => said.on).map(([key, { row }]) => ({ words: key.split(' '), row }))
  const about = (what: string) => on.filter(({ words }) => words[0] === what)
  return {
    follows: new Set(about('follow').map(({ words }) => words[1]!)),
    hides: new Set(about('hide').map(({ words }) => words[1]!)),
    joined: about('same').map(({ words }) => words.slice(1)),
    apart: about('apart').map(({ words }) => [words[1]!, words[2]!] as const),
    rows: about('follow').flatMap(({ row }) => row ?? []),
    links: new Set(about('link').map(({ words }) => words[1]!)),
  }
}
