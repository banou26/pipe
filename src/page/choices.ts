import { keep, recall } from './kept.ts'
import { say } from './parts/toast.tsx'

const KEY = 'pipe.choices'

/** The person's choices on this device, as the worker writes them. */
export const readChoices = () => recall(KEY) ?? ''

export const keepChoices = async (text: string) => { if (!keep(KEY, text)) say('Your browser did not save this') }

/** Hears what another tab has kept. */
export const watchChoices = (listener: (text: string) => void) => {
  window.addEventListener('storage', ({ key, newValue }) => { if (key === KEY && newValue) listener(newValue) })
}
