import type { PlacesQuery } from '../generated/graphql.ts'

import { createContext } from 'preact'
import { useContext } from 'preact/hooks'

type Places = PlacesQuery & {
  /** What people call a store or a place, by its id. Empty until the worker has said so. */
  nameOf: (origin: string) => string
  /** Where it stands on the web, empty as long. */
  urlOf: (origin: string) => string
  /** The sites whose account signs somebody in there, in any window of their browser. */
  providersOf: (origin: string) => readonly string[]
  /** Where somebody lets one of them into the account that they have there. */
  providersUrlOf: (origin: string) => string
}

export const placesOf = (known: PlacesQuery): Places => {
  const placeOf = (origin: string) => known.origins.find(({ id }) => id === origin)
  return { ...known, nameOf: origin => placeOf(origin)?.name ?? '', urlOf: origin => placeOf(origin)?.url ?? '', providersOf: origin => placeOf(origin)?.providers ?? [], providersUrlOf: origin => placeOf(origin)?.providersUrl ?? '' }
}
export const PlacesContext = createContext<Places>(placesOf({ origins: [], genres: [] }))
export const usePlaces = () => useContext(PlacesContext)
