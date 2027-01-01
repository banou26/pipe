import { parseKept } from '../worker/choices.ts'
import { keep, recall } from './kept.ts'
import { say } from './parts/toast.tsx'

const KEY = 'pipe.choices'

/** What the browser did not take, which holds until the page is closed. */
let unsaved: string | undefined

/** The person's choices on this device, as the worker writes them. */
export const readChoices = () => unsaved ?? recall(KEY) ?? ''

/** Whether the store is connected, as said last in any tab. */
export const isConnected = (origin: string) => parseKept(readChoices())[`link ${origin}`]?.on === true

export const keepChoices = async (text: string) => {
  unsaved = keep(KEY, text) ? undefined : text
  if (unsaved) say('Your browser did not save this')
}

/** Hears what another tab has kept. Without a key all that the site keeps was cleared, which an open page would put back. */
export const watchChoices = (listener: (text: string) => void) => {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === null) location.reload()
    else if (key === KEY && newValue) listener(newValue)
  })
}
