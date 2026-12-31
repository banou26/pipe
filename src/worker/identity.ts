import type { Row } from './clusters.ts'

// A wrong merge hides one game behind another and nobody notices, a missed one shows a game twice. So two stores' entries
// are one game only when they share an id, or a title and a maker. Measured on 1348 pairs (tests/unit/worker/identity.test.ts).

/** II to IX as digits. A lone I or X is too often a word or a letter. */
const ROMAN = ['ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix']

/**
 * The words of a title or a name in lower case, with the letters and digits of every script. The trademark signs go first,
 * because NFKD writes them as the letters "tm". Only the accents of Latin, Greek and Cyrillic are taken off: the marks of
 * Japanese, Thai or Hindi make other letters.
 */
const words = (text: string) => text
  .replace(/[™®©℠]/g, '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/\+/g, ' plus ')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
  .trim()
  .replace(/^the /, '')
  .split(' ')
  .map(word => ROMAN.includes(word) ? String(ROMAN.indexOf(word) + 2) : word)

/** What two titles of one game have in common. One made of signs alone keeps them, so that it equals no other by being empty. */
export const titleKey = (title: string) => words(title).join('') || title.trim()

/** Whether a title has every word of a search, the last of which may be half typed. */
export const hasWords = (title: string, search: string) => words(search).every(word => titleKey(title).includes(word || search.trim()))

/** Words that make another product of a game, whatever an id says. */
const PRODUCT = /^(demo|prologue|prototype|alpha|beta|jam|soundtrack|ost|artbook|dlc|mod|patch|pack|bundle)$/
const productOf = (title: string) => words(title).filter(word => PRODUCT.test(word)).join(' ')

/** Whether one title begins with the other and goes on without a number. Four digits are a year, told to keep a title's two games apart. */
const isLonger = (title: string, other: string) => {
  const [short, long] = [words(title), words(other)].sort((one, two) => one.length - two.length) as [string[], string[]]
  return short.every((word, index) => word === long[index]) && !long.slice(short.length).some(word => /^\d{1,3}$/.test(word))
}

const isGame = ({ kind }: Row) => !kind || kind === 'GAME' || kind === 'PACK'

/** Undefined while the store has told no price. A sale never makes a game free. */
export const isFree = ({ origin, listing, wasFree }: Row) => {
  if (listing?.price) return listing.price.fullAmount === 0
  if (wasFree !== undefined) return wasFree
  // Lists of what a person owns leave the price out.
  if (listing?.isOwned) return false
  // And so does a search at itch.io for what is free.
  return listing && origin === 'itch' ? true : undefined
}

/**
 * A free page beside a paid product is nearly always a demo, an old build or nothing at all. A price is unknown of a game to
 * come, and of one that is sold no more or only in a pack: that one needs an id that is sure to be of both products.
 */
const mayBeOne = (one: Row, other: Row, isSure = false) => {
  if (!isGame(one) || !isGame(other)) return false
  if (isFree(one) !== undefined && isFree(other) !== undefined) return isFree(one) === isFree(other)
  return isSure ? !isFree(one) && !isFree(other) : isFree(one) === isFree(other) && one.stage === 'UPCOMING' && other.stage === 'UPCOMING'
}

/** Whether the store itself numbers its entry so: `itch:a.b` and `itch-id:7` for itch.io. */
export const isOwn = ({ origin }: Pick<Row, 'origin'>, id: string) => id.split(/[:-]/, 1)[0] === origin

/**
 * Whether two entries that share `id` are one game. A place that only knows games speaks of the one entry whose own id that
 * is. An id that is sure to be of both joins them under any two titles: stores add the edition or the year, and some keep the
 * old name of a renamed game. At itch.io, where anybody puts up a page, the table took some for a game of a similar name, so one
 * title has to begin with the other. Another id joins equal titles alone: pages for a port or an old machine link to the same
 * game on Steam as the game's own page, and call themselves by a longer title.
 */
export const sameById = (one: Row, other: Row, id: string) => {
  if (!one.isStore || !other.isStore) return isOwn(one, id) || isOwn(other, id)
  const isSure = [one, other].every(row => isOwn(row, id) || row.known?.has(id))
  if (!mayBeOne(one, other, isSure)) return false
  if (titleKey(one.title) === titleKey(other.title)) return true
  if (!isSure || productOf(one.title) !== productOf(other.title)) return false
  return ![one, other].some(({ origin }) => origin === 'itch') || isLonger(one.title, other.title)
}

/** Equal, or the shorter stands inside the longer: "Slug Disco", "Slug Disco Studios". */
const isSameMaker = (one: string, other: string) => {
  const [short, long] = [words(one).join(''), words(other).join('')].sort((a, b) => a.length - b.length) as [string, string]
  return short !== '' && (short === long || (short.length >= 5 && long.includes(short)))
}
const makers = ({ makers, developers, publishers }: Row) => [...makers ?? [], ...developers ?? [], ...publishers ?? []]

/** Six years is the shortest time after which a maker is known to have used a title again, for a remake. */
const YEARS_APART = 5
const yearsApart = (one: Row, other: Row) =>
  one.releaseDate && other.releaseDate ? Math.abs(parseInt(one.releaseDate, 10) - parseInt(other.releaseDate, 10)) : 0

/** Whether two entries with the same `titleKey` are one game. */
export const sameByName = (one: Row, other: Row) =>
  mayBeOne(one, other)
  && makers(one).some(maker => makers(other).some(known => isSameMaker(maker, known)))
  && yearsApart(one, other) <= YEARS_APART
