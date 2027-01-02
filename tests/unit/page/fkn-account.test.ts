// Devices with tabs of their own, and two people, around one made-up FKN.
import type { FknAccount } from '../../../src/page/fkn-account.ts'
import type { GameRow, Source } from '../../../src/sources/types.ts'
import type { Kept } from '../../../src/worker/choices.ts'

import { E2E_STALE_EPOCH_MESSAGE } from '@fkn/lib/messages'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createChoices } from '../../../src/page/choices.ts'
import { createFknAccount } from '../../../src/page/fkn-account.ts'
import { parseKept, serializeKept } from '../../../src/worker/choices.ts'
import { createServer } from '../../../src/worker/server.ts'

type Person = { id: string | null, name: string }
const ANA = { id: 'a1', name: 'Ana' }
const BEN = { id: 'b2', name: 'Ben' }

let clock: number
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  clock = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
/** Long enough for all that is under way, and too short for a further try. */
const settle = () => vi.advanceTimersByTimeAsync(1_000)

/** A word that is later than all before. */
const said = (word: string, on = true): Kept => ({ [word]: { on, at: clock = Math.max(clock + 1, Date.now()) } })
/** What is on in a copy of the choices. */
const wordsOf = (text: string | undefined) => Object.entries(parseKept(text ?? '')).filter(([, { on }]) => on).map(([word]) => word)

/** What people keep at FKN. */
const createFkn = () => {
  const files = new Map<string, { text: string, stamp: string, isStale?: boolean }>()
  let stamps = 0
  return {
    files,
    put: ({ id }: Person, text: string) => { files.set(id!, { text, stamp: String(++stamps) }) },
    wordsOf: ({ id }: Person) => wordsOf(files.get(id!)?.text),
  }
}

/** What FKN or the worker was just asked for. */
type Moment = 'info' | 'encryption' | 'read' | 'learn' | 'adopt'
type Stored = { key: string, oldValue: string | null, newValue: string | null }
/** One browser, whose tabs share what it keeps. */
const createDevice = (fkn: ReturnType<typeof createFkn>, person: Person | null = null) => {
  const now = {
    person, isLocked: false, isDown: false, isUnsure: false, isFull: false, hasLocks: true,
    /** The store at which somebody is just signing in, and when a page that opens has its worker. */
    signingInAt: '', started: Promise.resolve(),
  }
  /** Who comes to FKN right after it was asked for this. */
  const comes = new Map<Moment, Person | null>()
  const storage = new Map<string, string>()
  const copies = new Map<string, readonly GameRow[]>()
  const tabs = new Set<Awaited<ReturnType<typeof open>>>()
  const signOut = vi.fn(async (_store: string) => {})
  /** When somebody's file was asked for. */
  const reads: number[] = []
  let line = Promise.resolve()

  const become = (person: Person | null) => {
    now.person = person
    for (const tab of tabs) tab.hearChange({ switched: true })
  }
  const passed = (moment: Moment) => {
    const next = comes.get(moment)
    if (comes.delete(moment)) become(next!)
  }
  const reached = () => new Promise<void>(resolve => { if (!now.isDown) resolve() })
  /** A file is that of whoever was there when it was asked for, and out of reach once they are gone. */
  const asked = async <Value>(give: (id: string) => Value) => {
    const { person } = now
    await reached()
    if (person !== now.person) throw Error('fkn:account-changed')
    return give(person!.id!)
  }
  const files = {
    availability: async () => {
      await reached()
      return now.isUnsure ? 'unknown' : now.person ? 'connected' : 'disconnected'
    },
    encryption: async () => {
      await reached()
      const answer = { unlocked: !now.isLocked }
      passed('encryption')
      return answer
    },
    isNotFound: (error: Error) => error.message === 'Not found',
    isConflict: (error: Error) => error.message === 'Concurrent update, retry',
    readFileSealed: vi.fn((_path: string) => {
      reads.push(Date.now())
      return asked(id => {
        const file = fkn.files.get(id)
        if (!file) throw Error('Not found')
        if (file.isStale) throw Error(E2E_STALE_EPOCH_MESSAGE)
        return { data: new TextEncoder().encode(file.text), updatedAt: file.stamp }
      }).finally(() => passed('read'))
    }),
    promises: {
      writeFile: vi.fn((_path: string, text: string, { ifUpdatedAt }: { ifUpdatedAt?: string | null }) => asked(id => {
        if (now.isFull) throw Error('Storage quota exceeded')
        if (ifUpdatedAt !== undefined && ifUpdatedAt !== (fkn.files.get(id)?.stamp ?? null)) throw Error('Concurrent update, retry')
        fkn.put({ id, name: '' }, text)
      })),
      unlink: vi.fn((_path: string) => asked(id => { fkn.files.delete(id) })),
    },
  }
  const info = vi.fn(async () => {
    await reached()
    const answer = now.isUnsure ? null : now.person && { ...now.person, image: null, premium: false, premiumUntil: null }
    passed('info')
    return answer
  })

  const open = async () => {
    let isOpen = true
    /** What comes while its page is busy. */
    let late: (() => void)[] | undefined
    const hear = (run: () => void) => { if (late) late.push(run); else run() }
    let hearStorage = (_event: Stored) => {}
    let hearChange = (_change: { switched: boolean }) => {}
    const told: (FknAccount | undefined)[] = []
    const startAnew = () => {
      if (!isOpen) return
      isOpen = false
      tabs.delete(tab)
      setTimeout(() => { void open() }, 50)
    }
    const choices = createChoices({
      recall: name => storage.get(name) ?? null,
      keep: (name, text) => {
        const before = storage.get(name) ?? null
        if (text === before) return true
        if (text === null) storage.delete(name)
        else storage.set(name, text)
        for (const other of tabs) if (other !== tab) setTimeout(() => other.hearStorage({ key: name, oldValue: before, newValue: text }), 5)
        return true
      },
    })
    const store = (id: string): Source => ({
      origin: { id, name: id, url: `https://${id}.test`, isStore: true },
      account: { signInUrl: `https://${id}.test/login`, domains: [], check: async () => null },
    })
    const server = createServer({
      sources: [store('gog'), store('itch')],
      page: {
        relayFetch: async () => new Response(),
        ownFetch: async () => new Response(),
        accountFetch: async () => new Response(),
        keepSession: async () => {},
        keepChoices: async text => { if (isOpen) choices.keep(text) },
      },
      copies: { read: async () => [], write: async (origin, rows) => { copies.set(origin, rows) } },
    })
    await now.started
    vi.stubGlobal('window', { addEventListener: (_name: string, listener: typeof hearStorage) => { hearStorage = listener } })
    choices.watch(text => { void server.learnChoices(text) }, server.adoptChoices, startAnew)
    await server.learnChoices(choices.read())
    const signOutOf = async (store: string) => {
      await signOut(store)
      choices.left(store)
    }
    const { sync, watch, isKnown } = createFknAccount({
      account: { info, onChange: async listener => { hearChange = listener; return () => {} } },
      loadFiles: async () => files as never,
      choices,
      learnChoices: text => server.learnChoices(text, false).finally(() => passed('learn')),
      adoptChoices: text => server.adoptChoices(text).finally(() => passed('adopt')),
      forgetLibraries: server.forgetLibraries,
      stores: Object.keys(server.places),
      leave: async store => { if (choices.isLeaving(store)) await signOutOf(store) },
      signOutUnlessBusy: async store => {
        if (store === now.signingInAt) throw Error(`Somebody is signing in at ${store}`)
        await signOutOf(store)
      },
      // A tab that is gone waits for nothing any more.
      lock: run => now.hasLocks ? line = line.then(() => new Promise(resolve => { hear(() => resolve(isOpen ? run() : undefined)) })) : run(),
      reload: startAnew,
    })
    watch(next => told.push(next))
    const tab = {
      server, choices, sync, isKnown, told,
      hearStorage: (event: Stored) => hear(() => { if (isOpen) hearStorage(event) }),
      hearChange: (change: { switched: boolean }) => hear(() => { if (isOpen) hearChange(change) }),
      /** Keeps the page busy, so that it hears nothing and has no turn until what comes back is called. */
      hold: () => {
        late = []
        return () => {
          const all = late!
          late = undefined
          for (const run of all) hear(run)
        }
      },
      /** As a press does. */
      choose: async (word: string, on = true) => {
        await server.learnChoices(serializeKept(said(word, on)), false)
        await sync()
      },
    }
    tabs.add(tab)
    void sync()
    return tab
  }

  /** The tab that was opened last, which starting anew makes another one. */
  const tab = () => [...tabs].at(-1)!
  return {
    now, comes, copies, files, info, reads, signOut, open, tab, become,
    signedOutOf: () => signOut.mock.calls.map(([store]) => store),
    /** What stands on the page, which is what the browser has for whoever is there. */
    words: async () => {
      const text = await tab().server.learnChoices('', false)
      expect(tab().choices.read()).toBe(text)
      return wordsOf(text)
    },
  }
}

test('what somebody chose on one device stands on their other one, and both end with the same', async () => {
  const fkn = createFkn()
  const [desk, phone] = [createDevice(fkn, ANA), createDevice(fkn, ANA)]
  await (await desk.open()).choose('follow gog:1')
  await (await phone.open()).choose('hide itch:2')
  await desk.tab().sync()
  const both = ['follow gog:1', 'hide itch:2']
  expect([await desk.words(), await phone.words(), fkn.wordsOf(ANA)]).toEqual([both, both, both])
  expect(desk.tab().told.at(-1)).toEqual({ state: 'SIGNED_IN', name: 'Ana' })
  // They agree, so there is nothing more to write.
  const writes = desk.files.promises.writeFile.mock.calls.length
  await desk.tab().sync()
  expect(desk.files.promises.writeFile).toHaveBeenCalledTimes(writes)
})

test('a choice made without a connection arrives later, and counts more than what another device said before it', async () => {
  const fkn = createFkn()
  const [desk, phone] = [createDevice(fkn, ANA), createDevice(fkn, ANA)]
  await desk.open()
  await (await phone.open()).choose('follow gog:1')
  desk.now.isDown = true
  void desk.tab().choose('follow gog:1', false)
  await vi.advanceTimersByTimeAsync(10_000)
  expect([desk.tab().told.at(-1), fkn.wordsOf(ANA)]).toEqual([{ state: 'FAILED' }, ['follow gog:1']])
  // Somebody who presses Retry makes it ask no more often afterwards.
  void desk.tab().sync()
  await vi.advanceTimersByTimeAsync(10_000)
  desk.now.isDown = false
  const asks = desk.info.mock.calls.length
  await vi.advanceTimersByTimeAsync(60_000)
  expect(desk.info).toHaveBeenCalledTimes(asks + 1)
  await phone.tab().sync()
  expect([await desk.words(), await phone.words(), fkn.wordsOf(ANA)]).toEqual([[], [], []])
  expect(desk.tab().told.at(-1)).toEqual({ state: 'SIGNED_IN', name: 'Ana' })
})

test('two devices that write at the same moment lose neither word', async () => {
  const fkn = createFkn()
  const [desk, phone] = [createDevice(fkn, ANA), createDevice(fkn, ANA)]
  await Promise.all([desk.open(), phone.open()])
  await settle()
  await Promise.all([desk.tab().choose('follow gog:1'), phone.tab().choose('hide itch:2')])
  expect(fkn.wordsOf(ANA)).toEqual(['follow gog:1', 'hide itch:2'])
  // One of them was refused once.
  expect([...desk.files.promises.writeFile.mock.calls, ...phone.files.promises.writeFile.mock.calls]).toHaveLength(3)
})

test('a file that others write all the time is left for later', async () => {
  const desk = createDevice(createFkn(), ANA)
  desk.files.promises.writeFile.mockRejectedValue(Error('Concurrent update, retry'))
  await desk.open()
  await settle()
  await desk.tab().choose('follow gog:1')
  expect([desk.files.promises.writeFile.mock.calls.length, desk.tab().told.at(-1), await desk.words()]).toEqual([3, { state: 'FAILED' }, ['follow gog:1']])
})

test('whoever chose nothing gets no file, and whoever is signed out keeps what this device has', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await desk.open()
  await settle()
  expect([desk.tab().told.at(-1), fkn.files.size]).toEqual([{ state: 'SIGNED_IN', name: 'Ana' }, 0])
  await desk.tab().choose('follow gog:1')
  desk.become(null)
  await settle()
  expect(desk.tab().told.slice(-2)).toEqual([undefined, { state: 'SIGNED_OUT' }])
  await desk.tab().choose('hide itch:2')
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1', 'hide itch:2'], ['follow gog:1']])
  expect(desk.signOut).not.toHaveBeenCalled()
  desk.become(ANA)
  await settle()
  expect(fkn.wordsOf(ANA)).toEqual(['follow gog:1', 'hide itch:2'])
})

test('a sign-in that FKN only renews is looked at again, and the name stays meanwhile', async () => {
  const desk = createDevice(createFkn(), ANA)
  const tab = await desk.open()
  await settle()
  tab.hearChange({ switched: false })
  await settle()
  const ana = { state: 'SIGNED_IN', name: 'Ana' }
  expect(tab.told).toEqual([undefined, ana, ana])
})

test('FKN that does not know who is there has signed nobody out, and is told of no sign-in at a store', async () => {
  const desk = createDevice(createFkn(), ANA)
  desk.now.isUnsure = true
  const tab = await desk.open()
  expect([await tab.isKnown(), tab.told]).toEqual([false, [undefined, { state: 'FAILED' }]])
  desk.now.isUnsure = false
  void tab.sync()
  expect(await tab.isKnown()).toBe(true)
})

test('another person finds nothing of the one before, and leaves nothing to them', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  fkn.put(BEN, serializeKept(said('follow itch:9')))
  const tab = await desk.open()
  await tab.choose('follow gog:1')
  await tab.choose('link gog')
  const reads = desk.reads.length
  const order: string[] = []
  desk.signOut.mockImplementation(async store => { order.push(`${store} ${desk.reads.length - reads}`) })
  desk.become(BEN)
  // A tab on its way out still puts down what she owns.
  desk.copies.set('gog', [{ uri: 'gog:1', title: 'Moon' }])
  await settle()
  // At the stores nobody is signed in any more before his choices are read.
  expect(order).toEqual(['gog 0', 'itch 0'])
  expect([await desk.words(), desk.copies.get('gog')]).toEqual([['follow itch:9'], []])
  expect(desk.tab().told.at(-1)).toEqual({ state: 'SIGNED_IN', name: 'Ben' })
  expect([fkn.wordsOf(ANA), fkn.wordsOf(BEN)]).toEqual([['follow gog:1', 'link gog'], ['follow itch:9']])
  desk.become(ANA)
  await settle()
  expect([await desk.words(), fkn.wordsOf(BEN)]).toEqual([['follow gog:1', 'link gog'], ['follow itch:9']])
})

type Hindrance = { when: string, wasThere?: boolean, begin: (desk: ReturnType<typeof createDevice>, fkn: ReturnType<typeof createFkn>) => void }
const HINDRANCES: Hindrance[] = [
  { when: 'this browser has no key to their file', begin: desk => { desk.now.isLocked = true } },
  { when: 'their file cannot be read', begin: (_desk, fkn) => fkn.put(ANA, 'no choices') },
  { when: 'FKN takes no file of theirs', begin: desk => { desk.now.isFull = true } },
  { when: 'FKN does not answer', wasThere: true, begin: desk => { desk.now.isDown = true } },
  { when: 'they are signed out', wasThere: true, begin: desk => desk.become(null) },
  { when: 'they sign out right after it', wasThere: true, begin: desk => { desk.comes.set('learn', null) } },
]
for (const { when, wasThere, begin } of HINDRANCES) {
  test(`what somebody chose while ${when} is never the next person's, and there when they are back`, async () => {
    const fkn = createFkn()
    const desk = createDevice(fkn, ANA)
    if (wasThere) await desk.open()
    await settle()
    begin(desk, fkn)
    if (!wasThere) await desk.open()
    void desk.tab().choose('follow gog:1')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fkn.wordsOf(ANA)).toEqual([])
    Object.assign(desk.now, { isLocked: false, isFull: false, isDown: false })
    fkn.files.clear()
    desk.become(BEN)
    await settle()
    expect([await desk.words(), desk.tab().told.at(-1), fkn.files.size]).toEqual([[], { state: 'SIGNED_IN', name: 'Ben' }, 0])
    desk.become(ANA)
    await settle()
    expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1'], ['follow gog:1']])
  })
}

for (const moment of ['adopt', 'learn'] as const) {
  test(`what nobody had in their account is the first one's as soon as FKN knows them, also when somebody else comes at the next ${moment}`, async () => {
    const fkn = createFkn()
    const desk = createDevice(fkn)
    await (await desk.open()).choose('hide itch:2')
    desk.comes.set(moment, BEN)
    desk.become(ANA)
    await settle()
    expect([await desk.words(), desk.tab().told.at(-1), fkn.files.size]).toEqual([[], { state: 'SIGNED_IN', name: 'Ben' }, 0])
    desk.become(ANA)
    await settle()
    expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['hide itch:2'], ['hide itch:2']])
  })
}

test('whoever connects their first account has there what was chosen in every tab, and none of them starts anew', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn)
  fkn.put(ANA, serializeKept({ ...said('follow gog:1'), ...said('link gog', false) }))
  const tabs = [await desk.open(), await desk.open()]
  await tabs[0]!.choose('hide itch:2')
  const release = tabs[1]!.hold()
  desk.become(ANA)
  void tabs[1]!.choose('follow itch:9')
  void tabs[1]!.choose('link gog')
  await settle()
  release()
  await settle()
  const all = ['follow gog:1', 'follow itch:9', 'hide itch:2']
  for (const tab of tabs) expect([tab.told.at(-1), wordsOf(await tab.server.learnChoices('', false))]).toEqual([{ state: 'SIGNED_IN', name: 'Ana' }, all])
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([all, all])
})

test('somebody else who comes without a key sees nothing of the one before, and no card of FKN', async () => {
  const desk = createDevice(createFkn(), ANA)
  const tab = await desk.open()
  await tab.choose('follow gog:1')
  const reads = desk.reads.length
  desk.comes.set('encryption', BEN)
  void tab.sync()
  await vi.waitFor(() => expect(desk.now.person).toBe(BEN))
  desk.now.isLocked = true
  await settle()
  expect([desk.reads.length, await desk.words(), desk.tab().told.at(-1)]).toEqual([reads, [], { state: 'LOCKED' }])
  // What was found out about her is no answer for him.
  expect(tab.told.at(-1)).toBeUndefined()
})

test('somebody who is back before FKN has answered for another person loses nothing', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('follow gog:1')
  desk.become(null)
  await desk.tab().choose('hide itch:2')
  desk.comes.set('info', ANA)
  desk.become(BEN)
  await settle()
  expect([await desk.words(), fkn.wordsOf(ANA), desk.signedOutOf()]).toEqual([['follow gog:1', 'hide itch:2'], ['follow gog:1', 'hide itch:2'], []])
})

test('a tab that is busy with a choice while another person comes keeps it for whoever made it', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  const busy = await desk.open()
  await settle()
  await (await desk.open()).choose('follow gog:1')
  await settle()
  const release = busy.hold()
  desk.become(BEN)
  await settle()
  void busy.choose('hide itch:2')
  await settle()
  release()
  await settle()
  expect([await desk.words(), desk.tab().told.at(-1), fkn.files.has(BEN.id)]).toEqual([[], { state: 'SIGNED_IN', name: 'Ben' }, false])
  desk.become(ANA)
  await settle()
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1', 'hide itch:2'], ['follow gog:1', 'hide itch:2']])
})

test('a second tab whose turn comes before it has heard of another person signs the one before out everywhere too', async () => {
  const desk = createDevice(createFkn(), ANA)
  await desk.open()
  await settle()
  await (await desk.open()).choose('link gog')
  desk.become(BEN)
  await settle()
  expect([desk.signedOutOf(), await desk.words()]).toEqual([['gog', 'itch'], []])
})

test('a browser without locks brings every choice to the account, and a tab in the middle of its turn none to that of the next person', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  desk.now.hasLocks = false
  const tab = await desk.open()
  for (const word of ['follow gog:1', 'hide itch:2']) await tab.choose(word)
  expect(fkn.wordsOf(ANA)).toEqual(['follow gog:1', 'hide itch:2'])

  await desk.open()
  await settle()
  const answered = Promise.withResolvers<void>()
  const read = desk.files.readFileSealed.getMockImplementation()!
  desk.files.readFileSealed.mockImplementationOnce(path => read(path).finally(() => answered.promise))
  fkn.files.clear()
  void tab.sync()
  await vi.waitFor(() => expect(desk.files.readFileSealed).toHaveBeenCalled())
  const release = tab.hold()
  desk.become(BEN)
  await settle()
  answered.resolve()
  await settle()
  release()
  await settle()
  expect([await desk.words(), fkn.files.size]).toEqual([[], 0])
})

test('what somebody chooses in a tab that was just loading when they connected their first account is there too', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn)
  await desk.open()
  const started = Promise.withResolvers<void>()
  desk.now.started = started.promise
  const loading = desk.open()
  desk.become(ANA)
  await settle()
  started.resolve()
  await (await loading).choose('follow gog:1')
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1'], ['follow gog:1']])
})

test('a tab that is just loading while another one makes room for the next person is theirs too, and the one before is signed in nowhere', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('link gog')
  const started = Promise.withResolvers<void>()
  desk.now.started = started.promise
  const loading = desk.open()
  desk.now.started = Promise.resolve()
  desk.become(BEN)
  await settle()
  started.resolve()
  await loading
  await settle()
  expect([desk.signedOutOf(), await desk.words(), desk.tab().told.at(-1)]).toEqual([['gog', 'itch'], [], { state: 'SIGNED_IN', name: 'Ben' }])
  await desk.tab().choose('follow itch:9')
  expect([fkn.wordsOf(ANA), fkn.wordsOf(BEN)]).toEqual([['link gog'], ['follow itch:9']])
})

test('a store that the one before could not be signed out of is tried again, and holds back nothing of the next person', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('link itch')
  desk.signOut.mockImplementation(async store => { if (store === 'itch') throw Error('FKN did not answer') })
  desk.become(BEN)
  await settle()
  await desk.tab().choose('follow itch:9')
  expect([desk.tab().told.at(-1), fkn.wordsOf(BEN)]).toEqual([{ state: 'SIGNED_IN', name: 'Ben' }, ['follow itch:9']])
  // Also when he has left again by then. A store that he has connected himself stays so.
  desk.become(null)
  await settle()
  await desk.tab().choose('link gog')
  const owned = [{ uri: 'gog:1', title: 'Moon' }]
  desk.copies.set('gog', owned)
  desk.signOut.mockReset().mockResolvedValue()
  desk.become(BEN)
  await settle()
  await desk.tab().sync()
  expect([desk.signedOutOf(), desk.copies.get('gog')]).toEqual([['itch'], owned])
  const his = ['follow itch:9', 'link gog']
  expect([await desk.words(), fkn.wordsOf(BEN), fkn.wordsOf(ANA)]).toEqual([his, his, ['link itch']])
})

test('whoever used two devices without an account loses no store when they connect one, whichever device comes first', async () => {
  for (const isPhoneFirst of [true, false]) {
    const fkn = createFkn()
    const [desk, phone] = [createDevice(fkn), createDevice(fkn)]
    await (await desk.open()).choose('link gog')
    await phone.open()
    const [first, second] = isPhoneFirst ? [phone, desk] : [desk, phone]
    first.become(ANA)
    await settle()
    // They only tried the store there.
    await phone.tab().choose('link gog', false)
    second.become(ANA)
    await settle()
    await desk.tab().sync()
    expect([await desk.words(), fkn.wordsOf(ANA), desk.signedOutOf()]).toEqual([['link gog'], ['link gog'], []])
  }
})

test('without the key nothing is read, so no card of FKN comes, and with it everything arrives', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  fkn.put(ANA, serializeKept(said('follow gog:1')))
  desk.now.isLocked = true
  await (await desk.open()).choose('hide itch:2')
  expect([desk.tab().told.at(-1), await desk.words(), desk.reads]).toEqual([{ state: 'LOCKED' }, ['hide itch:2'], []])
  desk.now.isLocked = false
  await desk.tab().sync()
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1', 'hide itch:2'], ['follow gog:1', 'hide itch:2']])
})

test('while nobody knows whose account it is nothing is read, written or taken away', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('follow gog:1')
  desk.become({ id: null, name: 'Ana' })
  const reads = desk.reads.length
  await desk.tab().choose('hide itch:2')
  expect([desk.tab().told.at(-1), await desk.tab().isKnown(), desk.reads.length]).toEqual([{ state: 'FAILED' }, false, reads])
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow gog:1', 'hide itch:2'], ['follow gog:1']])
})

test('a file that this Pipe cannot read is left as it is, and asked for more and more rarely', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn)
  const newer = '{"version":2,"choices":{"follow gog:1":{"on":true,"at":1}}}'
  fkn.put(ANA, newer)
  await (await desk.open()).choose('hide itch:2')
  desk.become(ANA)
  await vi.advanceTimersByTimeAsync(2_200_000)
  expect([fkn.files.get(ANA.id)!.text, await desk.words(), desk.tab().told.at(-1)]).toEqual([newer, ['hide itch:2'], { state: 'FAILED' }])
  const waits = () => desk.reads.slice(1).map((read, index) => (read - desk.reads[index]!) / 1_000)
  expect(waits()).toEqual([30, 60, 120, 240, 480, 600, 600])
  // Once it went well, a failure is a new one.
  fkn.files.clear()
  await vi.advanceTimersByTimeAsync(600_000)
  expect(fkn.wordsOf(ANA)).toEqual(['hide itch:2'])
  fkn.put(ANA, newer)
  await desk.tab().sync()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(waits().at(-1)).toBe(30)
})

test('a file whose key somebody has reset is written anew, and never that of another person', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('follow gog:1')
  fkn.files.get(ANA.id)!.isStale = true
  await desk.tab().sync()
  expect([fkn.wordsOf(ANA), desk.tab().told.at(-1)]).toEqual([['follow gog:1'], { state: 'SIGNED_IN', name: 'Ana' }])
  fkn.files.get(ANA.id)!.isStale = true
  fkn.put(BEN, serializeKept(said('follow itch:9')))
  desk.comes.set('read', BEN)
  void desk.tab().sync()
  await settle()
  expect([desk.files.promises.unlink.mock.calls.length, await desk.words()]).toEqual([1, ['follow itch:9']])
})

test('a long list arrives on a slow line, and goes the other way too', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  fkn.put(ANA, serializeKept(said('follow gog:1')))
  const slowly = new Promise<void>(resolve => { setTimeout(resolve, 20_000) })
  const [read, write] = [desk.files.readFileSealed.getMockImplementation()!, desk.files.promises.writeFile.getMockImplementation()!]
  desk.files.readFileSealed.mockImplementationOnce(path => slowly.then(() => read(path)))
  desk.files.promises.writeFile.mockImplementationOnce((...args) => new Promise<void>(resolve => { setTimeout(resolve, 20_000) }).then(() => write(...args)))
  const tab = await desk.open()
  void tab.choose('hide itch:2')
  await vi.advanceTimersByTimeAsync(40_000)
  const [ana, both] = [{ state: 'SIGNED_IN', name: 'Ana' }, ['follow gog:1', 'hide itch:2']]
  expect([tab.told, await desk.words(), fkn.wordsOf(ANA)]).toEqual([[undefined, ana, ana], both, both])
})

test('a store that was disconnected elsewhere stays connected here until its sign-in is gone, and holds back nothing else', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('link gog')
  fkn.put(ANA, serializeKept({ ...said('link gog', false), ...said('follow itch:9') }))
  desk.now.signingInAt = 'gog'
  await desk.tab().sync()
  expect([await desk.words(), fkn.wordsOf(ANA)]).toEqual([['follow itch:9', 'link gog'], ['follow itch:9']])
  expect(desk.tab().told.at(-1)).toEqual({ state: 'SIGNED_IN', name: 'Ana' })
  desk.now.signingInAt = ''
  desk.signOut.mockRejectedValueOnce(Error('FKN did not answer'))
  await desk.tab().sync()
  expect(await desk.words()).toEqual(['follow itch:9', 'link gog'])
  const during: string[][] = []
  desk.signOut.mockImplementationOnce(async () => { during.push(await desk.words()) })
  for (const _step of [1, 2]) await desk.tab().sync()
  expect([during, await desk.words()]).toEqual([[['follow itch:9', 'link gog']], ['follow itch:9']])
  expect(desk.signedOutOf()).toEqual(['gog', 'gog'])
})

test('what was connected elsewhere is known here before a store that was disconnected there is signed out of', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  await (await desk.open()).choose('link gog')
  fkn.put(ANA, serializeKept({ ...said('link gog', false), ...said('link itch') }))
  let during: string[] | undefined
  desk.signOut.mockImplementationOnce(async () => { during = wordsOf(desk.tab().choices.read()) })
  await desk.tab().sync()
  expect([desk.signedOutOf(), during, await desk.words()]).toEqual([['gog'], ['link gog', 'link itch'], ['link itch']])
})

test('any number of choices made during a step wait for one more', async () => {
  const fkn = createFkn()
  const desk = createDevice(fkn, ANA)
  const tab = await desk.open()
  await settle()
  const reads = desk.reads.length
  await Promise.all(['follow gog:1', 'follow gog:2', 'follow gog:3', 'follow gog:4'].map(word => tab.choose(word)))
  expect(fkn.wordsOf(ANA)).toHaveLength(4)
  expect(desk.reads.length - reads).toBeLessThanOrEqual(2)
})
