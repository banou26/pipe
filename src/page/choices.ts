const KEY = 'pipe.choices'

/** The person's choices on this device, as the worker writes them. */
export const readChoices = () => localStorage.getItem(KEY) ?? ''

export const keepChoices = async (text: string) => { localStorage.setItem(KEY, text) }

/** Hears what another tab has kept. */
export const watchChoices = (listener: (text: string) => void) => {
  window.addEventListener('storage', ({ key, newValue }) => { if (key === KEY && newValue) listener(newValue) })
}
