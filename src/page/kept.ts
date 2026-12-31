type Place = 'localStorage' | 'sessionStorage'

/** A text kept on this device, or for this tab alone. Where a browser keeps nothing for a site, even a look at `localStorage` throws. */
export const recall = (name: string, place: Place = 'localStorage') => {
  try { return globalThis[place].getItem(name) } catch { return null }
}

/** Keeps a text on this device, and null forgets it. False where the browser did not take it. */
export const keep = (name: string, text: string | null, place: Place = 'localStorage') => {
  try {
    if (text === null) globalThis[place].removeItem(name)
    else globalThis[place].setItem(name, text)
    return true
  } catch { return false }
}
