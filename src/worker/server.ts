import type { Fetch } from '../../fanout/index.ts'
import type { Resolvers } from '../generated/schema/types.generated.ts'
import type { SignIn, Source, SourceContext } from '../sources/types.ts'
import type { Kept } from './choices.ts'
import type { KnownIds } from './known-ids.ts'
import type { LibraryCopies } from './library.ts'

import { createSchema, createYoga } from 'graphql-yoga'

import { liveAnswers, withBackoff, withBusy, withDirectFetch, withMemory } from '../../fanout/index.ts'
import { typeDefs } from '../generated/schema/typeDefs.generated.ts'
import { GENRES } from '../sources/genres.ts'
import { createAccounts } from './accounts.ts'
import { isUrl } from './check.ts'
import { adopt, choicesOf, join, link, mark, mergeKept, parseKept, serializeKept, split } from './choices.ts'
import { viewerCountry } from './country.ts'
import { readKnownIds } from './known-ids.ts'
import { createLibrary, deviceCopies } from './library.ts'
import { createQuestions } from './questions.ts'
import { createStore } from './store.ts'

/** What the page does for its worker, which has no window: every request, and keeping the person's choices. */
export type PageFunctions = {
  relayFetch: Fetch
  ownFetch: Fetch
  accountFetch: (origin: string, ...request: Parameters<Fetch>) => Promise<Response>
  /** Somebody was found signed in there. */
  keepSession: (origin: string) => Promise<void>
  /** `isNew` says that the person has just chosen something here. */
  keepChoices: (text: string, isNew?: boolean) => Promise<void>
}

type Context = { request: Request }

/** The GraphQL server the page asks. `sources` stand in the order in which their word counts. */
export const createServer = ({ sources, page, browserFetch = (...request) => fetch(...request), copies = deviceCopies }: {
  sources: readonly Source[]
  page: PageFunctions
  browserFetch?: Fetch
  copies?: LibraryCopies
}) => {
  const country = viewerCountry()
  const fetches = new Map(sources.map(source => [source, {
    fetch: withMemory(withBackoff(withBusy(withDirectFetch(page.relayFetch, browserFetch, source.isDirect ?? (() => false)), source.isBusy ?? (() => false)))),
    ownFetch: withMemory(page.ownFetch),
    accountFetch: ((...request) => page.accountFetch(source.origin.id, ...request)) as Fetch,
  }]))
  const contextOf = (source: Source, signal: AbortSignal): SourceContext => {
    const { fetch, ownFetch, accountFetch } = fetches.get(source)!
    const within = (fetch: Fetch): Fetch => (input, init) => fetch(input, { signal, ...init })
    return { country, fetch: within(fetch), ownFetch: within(ownFetch), accountFetch: within(accountFetch) }
  }
  const sourceOf = (uri: string) => sources.find(({ origin }) => uri.startsWith(`${origin.id}:`))

  let kept: Kept = {}
  let choices = choicesOf(kept)
  let knownIds: KnownIds = () => []
  const store = createStore(sources, () => choices, id => knownIds(id))
  const accounts = createAccounts(sources, contextOf, page.keepSession)
  const questions = createQuestions({ store, sources, contextOf })
  const library = createLibrary({ sources, accounts, store, contextOf, copies })

  const take = (next: Kept) => {
    kept = next
    choices = choicesOf(kept)
    store.changed()
    for (const { origin } of sources) accounts.link(origin.id, choices.links.has(origin.id))
  }
  /** With the cards of games that came from elsewhere. */
  const takeAll = (next: Kept) => {
    take(next)
    for (const source of sources) store.recall(source, choices.rows.filter(({ uri }) => sourceOf(uri) === source))
    return serializeKept(kept)
  }
  /**
   * Takes in choices and answers with all there are. The page's storage gets what it lacks: `text` stands there, whichever tab wrote
   * it, unless `isStored` is false and it comes from another device.
   */
  const learnChoices = async (text: string, isStored = true) => {
    const stored = isStored ? text : serializeKept(kept)
    const all = takeAll(mergeKept(kept, parseKept(text)))
    if (all && all !== stored) await page.keepChoices(all)
    return all
  }
  /** Makes nobody's those of a person who chose `text` here, and answers with all there are, which the page then keeps as theirs. */
  const adoptChoices = async (text: string) => takeAll(adopt(kept, parseKept(text)))
  /** Empties the copies on this device, when somebody else comes. */
  const forgetLibraries = async (origins: readonly string[]) => { await Promise.all(origins.map(origin => copies.write(origin, []))) }
  /** Takes in the table of ids, which need not be there for the first page. */
  const learnIds = (table: string) => {
    knownIds = readKnownIds(table)
    store.changed()
  }
  const choose = async (next: Kept) => {
    take(next)
    await page.keepChoices(serializeKept(kept), true)
    return true
  }

  const live = <Answer>(answers: (args: never, signal: AbortSignal) => AsyncIterable<Answer>) => ({
    subscribe: (_parent: unknown, args: unknown, { request }: Context) => answers(args as never, request.signal),
    resolve: (answer: Answer) => answer,
  })
  /** Of its stores. What a place that only knows games says goes with the entry it says it of. */
  const urisOf = (uri: string) => store.entries(uri).filter(({ isStore }) => isStore).map(row => row.uri)
  const resolvers = {
    Query: {
      origins: () => sources.map(({ origin }) => origin),
      genres: () => GENRES,
    },
    Subscription: {
      game: live(({ uri }: { uri: string }, signal) => questions.game(uri, signal)),
      gamePage: live(({ input }: { input: Parameters<typeof questions.gamePage>[0] }, signal) => questions.gamePage(input, signal)),
      shelves: live(({ inputs }: { inputs: Parameters<typeof questions.shelves>[0] }, signal) => questions.shelves(inputs, signal)),
      library: live((_args, signal) => library(signal)),
      accounts: live((_args, signal) => liveAnswers(wake => ({ read: accounts.all, close: accounts.onChange(wake) }), { signal })),
      signIn: live(({ origin, provider }: { origin: string, provider: string }, signal) => {
        const source = sources.find(source => source.origin.id === origin)!
        return source.signInWith!(provider, contextOf(source, signal))
      }),
    },
    Mutation: {
      follow: (_parent, { uri, on }) => choose(mark(kept, 'follow', store.entries(uri), on)),
      hide: (_parent, { uri, on }) => choose(mark(kept, 'hide', store.entries(uri), on)),
      join: (_parent, { uris }) => choose(join(kept, [...new Set(uris.flatMap(urisOf))])),
      split: (_parent, { uris }) => choose(split(kept, uris, uris.flatMap(urisOf).filter(other => !uris.includes(other)))),
      download: async (_parent, { file, part }, { request }: Context) => {
        const source = sourceOf(file)
        const found = await source?.download?.(file, part, contextOf(source, request.signal))
        return found && isUrl(found.url) ? found : null
      },
      connect: async (_parent, { origin }) => {
        const account = await accounts.check(origin)
        // Also where the store's answer is kept back: somebody is in there, and only a connected store has a Disconnect.
        if (account && account.state !== 'SIGNED_OUT') await choose(link(kept, origin, true))
        return accounts.of(origin) ?? null
      },
      disconnect: (_parent, { origin }) => choose(link(kept, origin, false)),
    },
  } satisfies Resolvers

  const yoga = createYoga({
    schema: createSchema({ typeDefs, resolvers }),
    maskedErrors: false,
    logging: 'warn',
  })

  return {
    handleRequest: async (input: RequestInfo | URL, init?: RequestInit) => yoga.handleRequest(new Request(input, init), {}),
    learnChoices,
    adoptChoices,
    forgetLibraries,
    learnIds,
    /** Each store that has accounts, and where a person signs in there. */
    places: Object.fromEntries(sources.flatMap(({ origin, account }): [string, SignIn & { url: string }][] => {
      if (!account) return []
      const { check: _check, ...signIn } = account
      return [[origin.id, { ...signIn, url: origin.url }]]
    })),
  }
}
