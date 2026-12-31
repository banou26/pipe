/** A text kept on this device. Where a browser keeps nothing for a site, even a look at `localStorage` throws. */
export const recall = (name: string) => {
  try { return localStorage.getItem(name) } catch { return null }
}

/** Keeps a text on this device, and null forgets it. False where the browser did not take it. */
export const keep = (name: string, text: string | null) => {
  try {
    if (text === null) localStorage.removeItem(name)
    else localStorage.setItem(name, text)
    return true
  } catch { return false }
}
