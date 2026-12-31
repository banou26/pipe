/** Typed events of one realm. */
export const createBus = <Events extends Record<string, unknown>>() => {
  const target = new EventTarget()
  return {
    emit: <Type extends keyof Events & string>(type: Type, detail: Events[Type]) => {
      target.dispatchEvent(new CustomEvent(type, { detail }))
    },
    /** Returns what stops the listening. */
    listen: <Type extends keyof Events & string>(type: Type, listener: (detail: Events[Type]) => void) => {
      const handle = (event: Event) => listener((event as CustomEvent<Events[Type]>).detail)
      target.addEventListener(type, handle)
      return () => target.removeEventListener(type, handle)
    },
  }
}
