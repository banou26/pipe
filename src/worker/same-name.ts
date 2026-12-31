import type { Row } from './clusters.ts'

const plain = (text: string) => text
  .normalize('NFKD')
  .replace(/[\p{M}®™©]/gu, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim()

/** Titles with the same key may name the same game. */
export const titleKey = (title: string) => plain(title)

const makers = ({ developers = [], publishers = [] }: Row) => new Set([...developers, ...publishers].map(plain).filter(Boolean))

/** Whether two entries whose titles agree are one game: only with a maker in common. */
export const sameByName = (one: Row, other: Row) => {
  if ((one.kind ?? 'GAME') !== (other.kind ?? 'GAME')) return false
  const known = makers(one)
  return [...makers(other)].some(maker => known.has(maker))
}
