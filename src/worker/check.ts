import type { GraphQLNamedType, GraphQLOutputType } from 'graphql'
import type { GameRow, Source } from '../sources/types.ts'

import { buildASTSchema, isEnumType, isListType, isNonNullType, isObjectType } from 'graphql'

import { typeDefs } from '../generated/schema/typeDefs.generated.ts'

type Report = (fault: string) => void

const schema = buildASTSchema(typeDefs)

const isText = (value: unknown): value is string => typeof value === 'string'
/** An address on the web, the only kind of a store's that the page opens. */
export const isUrl = (value: unknown) => isText(value) && /^https?:\/\//.test(value) && URL.canParse(value)
const fits: Record<string, (value: unknown) => boolean> = {
  String: isText,
  Boolean: value => typeof value === 'boolean',
  Int: Number.isSafeInteger,
  Float: Number.isFinite,
  Date: value => isText(value) && /^\d{4}(-\d\d){0,2}$/.test(value) && !Number.isNaN(Date.parse(value)),
  Url: isUrl,
  AppUrl: value => isText(value) && /^(steam|itch|goggalaxy):\/\/[\w./-]+$/.test(value),
}

/** What of `value` fits its type: a list without the items that do not, and undefined for an object that misses a part. */
const fitting = (type: GraphQLOutputType, value: unknown, path: string, report: Report): unknown => {
  if (value === undefined || value === null) return isNonNullType(type) ? report(`${path} is missing`) : undefined
  if (isNonNullType(type)) return fitting(type.ofType, value, path, report)
  if (isListType(type)) {
    if (!Array.isArray(value)) return report(`${path} is no list`)
    return value.flatMap((item, index) => fitting(type.ofType, item, `${path}[${index}]`, report) ?? [])
  }
  if (isObjectType(type)) {
    const fields = Object.values(type.getFields()).map(field =>
      [field, fitting(field.type, (value as Record<string, unknown>)[field.name], `${path}.${field.name}`, report)] as const)
    if (fields.some(([field, part]) => part === undefined && isNonNullType(field.type))) return undefined
    return Object.fromEntries(fields.flatMap(([{ name }, part]) => part === undefined ? [] : [[name, part]]))
  }
  if (isEnumType(type) ? type.getValue(value as string) : fits[type.name]!(value)) return value
  return report(`${path} is no ${type.name}`)
}

const givenFields = (type: GraphQLNamedType | undefined, given: object, path: string, report: Report) =>
  Object.fromEntries(Object.entries(isObjectType(type) ? type.getFields() : {}).flatMap(([name, field]) => {
    const value = (given as Record<string, unknown>)[name]
    if (value === null && !isNonNullType(field.type)) return [[name, null]]
    const part = value === undefined || value === null ? undefined : fitting(field.type, value, `${path}.${name}`, report)
    return part === undefined ? [] : [[name, part]]
  }))

/** A title without the signs that only lawyers read. */
const plain = (title: string) => title.replace(/\s?[™®©]/g, '').trim()

/**
 * A row as the schema has it. What does not fit is reported and left out alone, as if its source had not said it: a store
 * that changes one field costs that field, never the game. Undefined for a row without a title or an own uri.
 */
export const checkRow = (row: GameRow, { origin }: Pick<Source, 'origin'>, tell: Report = console.warn): GameRow | undefined => {
  const path = String(row.uri)
  // What `tell` gives back would stand in the row in place of the fault.
  const report: Report = fault => { tell(fault) }
  const { title, ...rest } = givenFields(schema.getType('Game'), row, path, report)
  const isOwn = path.startsWith(`${origin.id}:`)
  if (!isOwn || !isText(title) || !plain(title)) {
    report(isOwn ? `${path} has no title` : `${path} is no uri of ${origin.id}`)
    return undefined
  }
  const listing = row.listing && givenFields(schema.getType('Listing'), row.listing, `${path}.listing`, report)
  if (row.listing && !listing?.url) report(`${path}.listing has no url`)
  return {
    ...rest,
    uri: row.uri,
    title: plain(title),
    ...isText(listing?.url) && { listing: { ...listing, url: listing.url, ...isText(listing.title) && { title: plain(listing.title) } } },
  }
}
