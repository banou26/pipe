import type { PlacesQuery } from '../generated/graphql.ts'

import { createContext } from 'preact'
import { useContext } from 'preact/hooks'

type Places = PlacesQuery & {
  /** What people call a store or a place, by its id. Empty until the worker has said so. */
  nameOf: (origin: string) => string
}

export const placesOf = (known: PlacesQuery): Places => ({ ...known, nameOf: origin => known.origins.find(({ id }) => id === origin)?.name ?? '' })
export const PlacesContext = createContext<Places>(placesOf({ origins: [], genres: [] }))
export const usePlaces = () => useContext(PlacesContext)
