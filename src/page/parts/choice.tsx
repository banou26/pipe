import { useSearchParams } from 'wouter-preact'

import { usePlaces } from '../places.ts'
import { Icon } from './icon.tsx'
import { StoreMark } from './store-mark.tsx'

/** A change of what is shown starts at its first page. */
export const change = (params: URLSearchParams, name: string, value: string) => {
  if (value) params.set(name, value)
  else params.delete(name)
  params.delete('pages')
  return params
}

/** One word of the address, picked from a list. The first option is the one that stands for no word. */
export const Choice = ({ name, label, options }: { name: string, label: string, options: readonly (readonly [id: string, name: string])[] }) => {
  const [params, setParams] = useSearchParams()
  const value = params.get(name) ?? ''
  return (
    <label class={value ? 'choice is-on' : 'choice'}>
      <span class="unseen">{label}</span>
      <select value={value} onChange={({ currentTarget }) => setParams(params => change(params, name, currentTarget.value), { replace: true })}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <Icon name="down" size={16} />
    </label>
  )
}

/** The stores the address names, or undefined for all of them. */
export const storesOf = (params: URLSearchParams) => {
  const stores = params.get('store')?.split(',').filter(Boolean)
  return stores?.length ? stores : undefined
}

/** Any of the stores. None pressed is all of them. */
export const StoreChoice = () => {
  const { origins } = usePlaces()
  const [params, setParams] = useSearchParams()
  const chosen = storesOf(params) ?? []
  return (
    <div class="stores" role="group" aria-label="Stores">
      {origins.filter(({ isStore }) => isStore).map(({ id, name }) => {
        const isOn = chosen.includes(id)
        return (
          <button key={id} aria-pressed={isOn} onClick={() => setParams(params => change(params, 'store', (isOn ? chosen.filter(other => other !== id) : [...chosen, id]).join(',')), { replace: true })}>
            <StoreMark origin={id} />{name}
          </button>
        )
      })}
    </div>
  )
}
