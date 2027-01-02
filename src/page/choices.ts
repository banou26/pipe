// What people chose, as this browser keeps it. Whoever connects an FKN account has a place of their own, so that a tab which comes late
// writes nothing into somebody else's.
import { parseKept } from '../worker/choices.ts'
import * as browser from './kept.ts'
import { say } from './parts/toast.tsx'

const KEY = 'pipe.choices'
const OWNER = 'pipe.account'
/** Those that nobody's account has yet stand under the plain name. */
const nameOf = (id: string | null) => id ? `${KEY} ${id}` : KEY
/** One for each store, or two tabs could write a store back in that the other has just struck off. */
const leavingOf = (store: string) => `pipe.leaving ${store}`
const begunOf = (store: string) => `pipe.begun ${store}`

export const createChoices = ({ keep, recall }: Pick<typeof browser, 'keep' | 'recall'>) => {
  /** What the browser did not take, which holds until the page is closed. */
  const unsaved = new Map<string, string | null>()
  const read = (name: string) => {
    const text = unsaved.get(name)
    return text === undefined ? recall(name) : text
  }
  const write = (name: string, text: string | null) => {
    const isKept = keep(name, text)
    if (isKept) unsaved.delete(name)
    else unsaved.set(name, text)
    return isKept
  }

  /** The FKN account whose choices are shown here, null for nobody's. It stays when they disconnect, or the next person would take theirs over. */
  const readOwner = () => read(OWNER)
  /** Whose choices this page knows, whatever another tab has done since. */
  let mine = readOwner()
  const isOutdated = () => mine !== readOwner()

  return {
    readOwner,
    isOutdated,
    read: () => read(nameOf(mine)) ?? '',
    /** `isNew` for what the person has just chosen here. */
    keep: (text: string, isNew = false) => {
      if (!write(nameOf(mine), text || null) && isNew) say('Your browser did not save this')
    },
    /** Whether the store is connected, as said last in any tab. */
    isConnected: (origin: string) => parseKept(read(nameOf(mine)) ?? '')[`link ${origin}`]?.on === true,

    /** Nobody's are this person's from now on, `text` as the worker took them over. */
    become: (id: string, text: string) => {
      mine = id
      // First, since a browser that is nearly full has no room for both.
      write(KEY, null)
      if (text) write(nameOf(id), text)
      write(OWNER, id)
    },
    /** From the next start on this person is here, and finds nothing of the one before, whose choices stay theirs. */
    makeRoom: (id: string, stores: readonly string[]) => {
      write(KEY, null)
      for (const store of stores) write(leavingOf(store), 'yes')
      write(OWNER, id)
    },
    /** Whether the one before may still be signed in there. */
    isLeaving: (store: string) => read(leavingOf(store)) !== null,
    /** Whether a sign-in began there that nobody has been signed out of since. Its page can have gone in the middle of it. */
    hasBegun: (store: string) => read(begunOf(store)) !== null,
    begin: (store: string) => { write(begunOf(store), 'yes') },
    /** Nobody is signed in there any more. */
    left: (store: string) => { for (const name of [leavingOf(store), begunOf(store)]) write(name, null) },

    /**
     * Hears what another tab keeps. Where that one has just made nobody's choices somebody's, this page goes on with them: `adopt`
     * takes what the person chose, and answers with that and what was chosen here. Any other page of somebody else has to start
     * anew, since it would put back what is gone.
     */
    watch: (learn: (text: string) => void, adopt: (text: string) => Promise<string>, startAnew: () => void) => {
      // Somebody may have come since the page began to load, and nothing has been chosen here yet.
      mine = readOwner()
      window.addEventListener('storage', ({ key, oldValue, newValue }) => {
        if (key === nameOf(mine) && newValue) learn(newValue)
        else if (key === OWNER && !mine && !oldValue && newValue && newValue === readOwner()) {
          const name = nameOf(mine = newValue)
          const text = read(name) ?? ''
          // With nothing to add it writes nothing, since the other tab may have kept more meanwhile.
          void adopt(text).then(all => { if (all !== text) write(name, all) })
        } else if (key === null || key === OWNER && (oldValue === mine || isOutdated()) || mine && key === nameOf(mine)) {
          // No key: all that the browser keeps for the site was cleared. The old value: somebody else was here and has signed this person
          // out at the stores, even if they are back by now. Nobody's may go, since they become somebody's.
          startAnew()
        }
      })
    },
  }
}

export const choices = createChoices(browser)
