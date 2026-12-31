import type { Fetch } from '../../fanout/index.ts'
import type { Resolvers } from '../generated/schema/types.generated.ts'
import type { Source, SourceContext } from '../sources/types.ts'
import type { Kept } from './choices.ts'
import type { KnownIds } from './known-ids.ts'

import { createSchema, createYoga } from 'graphql-yoga'

import { createWakes, liveAnswers, withBackoff, withDirectFetch, withMemory } from '../../fanout/index.ts'
import { typeDefs } from '../generated/schema/typeDefs.generated.ts'
import { GENRES } from '../sources/genres.ts'
import { createAccounts } from './accounts.ts'
import { choicesOf, follow, hide, join, mergeKept, parseKept, serializeKept, split } from './choices.ts'
import { viewerCountry } from './country.ts'
import { readKnownIds } from './known-ids.ts'
import { createQuestions } from './questions.ts'
import { createStore } from './store.ts'

/** What the page does for its worker, which has no window: every request, and keeping the person's choices. */
export type PageFunctions = {
  relayFetch: Fetch
  ownFetch: Fetch
  accountFetch: (origin: string, ...request: Parameters<Fetch>) => Promise<Response>
  keepChoices: (text: string) => Promise<void>
}

type Context = { request: Request }

/** The GraphQL server the page asks. `sources` stand in the order in which their word counts. */
export const createServer = ({ sources, page, browserFetch = (...request) => fetch(...request) }: {
  sources: readonly Source[]
  page: PageFunctions
  browserFetch?: Fetch
}) => {
  const country = viewerCountry()
  const fetches = new Map(sources.map(source => [source, {
    fetch: withMemory(withBackoff(withDirectFetch(page.relayFetch, browserFetch, source.isDirect ?? (() => false)))),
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
  const accounts = createAccounts(sources, contextOf)
  const questions = createQuestions({ store, accounts, sources: () => sources, contextOf })
  accounts.onChange(({ origin, state }) => state === 'SIGNED_OUT' ? store.disown(origin) : store.changed())

  /** Takes in choices from the page's storage, or from another tab or device, and gives back what that copy lacks. */
  const learnChoices = async (text: string) => {
    kept = mergeKept(kept, parseKept(text))
    choices = choicesOf(kept)
    for (const source of sources) store.put(source, choices.rows.filter(({ uri }) => sourceOf(uri) === source && !store.has(uri)))
    store.changed()
    if (Object.keys(kept).length && serializeKept(kept) !== text) await page.keepChoices(serializeKept(kept))
  }
  /** Takes in the table of ids, which need not be there for the first page. */
  const learnIds = (table: string) => {
    knownIds = readKnownIds(table)
    store.changed()
  }
  const choose = async (next: Kept) => {
    kept = next
    choices = choicesOf(kept)
    store.changed()
    await page.keepChoices(serializeKept(kept))
    return true
  }

  const live = <Answer>(answers: (args: never, signal: AbortSignal) => AsyncIterable<Answer>) => ({
    subscribe: (_parent: unknown, args: unknown, { request }: Context) => answers(args as never, request.signal),
    resolve: (answer: Answer) => answer,
  })
  const urisOf = (uri: string) => store.entries(uri).map(row => row.uri)
  const resolvers = {
    Query: {
      origins: () => sources.map(({ origin }) => origin),
      genres: () => GENRES,
    },
    Subscription: {
      game: live(({ uri }: { uri: string }, signal) => questions.game(uri, signal)),
      gamePage: live(({ input }: { input: Parameters<typeof questions.gamePage>[0] }, signal) => questions.gamePage(input, signal)),
      library: live((_args, signal) => questions.library(signal)),
      accounts: live((_args, signal) => liveAnswers(createWakes(accounts.onChange, { signal }), accounts.all, () => {})),
    },
    Mutation: {
      follow: (_parent, { uri, on }) => choose(follow(kept, store.entries(uri), on)),
      hide: (_parent, { uri, on }) => choose(hide(kept, urisOf(uri), on)),
      join: (_parent, { uris }) => choose(join(kept, [...new Set(uris.flatMap(urisOf))])),
      split: (_parent, { uri }) => choose(split(kept, uri, urisOf(uri).filter(other => other !== uri))),
      download: async (_parent, { file, part }, { request }: Context) => {
        const source = sourceOf(file)
        return await source?.download?.(file, part, contextOf(source, request.signal)) ?? null
      },
      checkAccount: (_parent, { origin }) => accounts.check(origin),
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
    learnIds,
    checkAccount: accounts.check,
  }
}
