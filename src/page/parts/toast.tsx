import { useEffect, useState } from 'preact/hooks'

type Toast = { text: string, action?: { label: string, run: () => void } }

const SHOWN_MS = 6_000
let show = (_toast: Toast) => {}

/** One short line at the bottom of the page, gone after a while, with one thing to press at most. */
export const say = (text: string, action?: Toast['action']) => show({ text, ...action && { action } })

export const Toasts = () => {
  const [toast, setToast] = useState<Toast>()
  const [isHeld, setHeld] = useState(false)
  show = setToast
  useEffect(() => {
    if (!toast || isHeld) return
    const timer = setTimeout(() => setToast(undefined), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [toast, isHeld])
  return (
    <div class="toasts" role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocusIn={() => setHeld(true)} onFocusOut={() => setHeld(false)}>
      {toast && <p>{toast.text}{toast.action && <button onClick={() => { toast.action!.run(); setToast(undefined); setHeld(false) }}>{toast.action.label}</button>}</p>}
    </div>
  )
}
