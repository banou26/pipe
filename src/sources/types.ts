import type { Fetch } from '../../fanout/index.ts'
import type { Download, Game, GamePageInput, Listing, Origin, SignInProcess } from '../generated/schema/types.generated.ts'

type Unknown<Type> = { [Field in keyof Type]?: Type[Field] | undefined }

/** One store's entry. Its `uri`, `origin` and `title` are the row's unless it says otherwise. */
export type ListingRow = Pick<Listing, 'url'> & Unknown<Omit<Listing, '__typename' | 'url'>>

/**
 * What one source says about one game. A field it leaves out is unknown, and stays what an earlier answer said, so a list
 * may give little and the game's own page the rest. A null takes an earlier answer back.
 */
export type GameRow = Pick<Game, 'uri' | 'title'>
  & Unknown<Omit<Game, '__typename' | 'uri' | 'title' | 'listings' | 'isOwned' | 'isFollowed' | 'isHidden'>>
  & { listing?: ListingRow | undefined }

/** Why a source has no answer for this person. It is an error's `name`, since only that and its message cross a worker. */
export type Refusal = 'NeedsExtension' | 'NeedsVisit' | 'NotAllowed' | 'SignedOut'
export const refusal = (name: Refusal) => Object.assign(Error(name), { name })

export type SourceContext = {
  /**
   * For anything public. It asks from the browser where the site allows that, else through FKN's relay, tries again when a
   * site says "not now", and keeps a GET's answer for some minutes. No cookie goes along, but an address can name a game that
   * the person owns or follows, or the words of a search.
   */
  fetch: Fetch
  /**
   * For public pages that the person's own browser opens, through FKN's extension. Without it this throws a `NeedsExtension`
   * refusal, and a `NeedsVisit` one when the site wants to look at the person first, on a page of its own.
   */
  ownFetch: Fetch
  /** Where the person is, ISO 3166, for the prices they would pay. */
  country: string
  /**
   * As the person signed in at this source, from a page at its `origin.url`. Throws a `SignedOut` refusal without one, and a
   * `NotAllowed` one when they said no to FKN's question for it.
   */
  accountFetch: Fetch
}

export type GamePageQuestion = Omit<GamePageInput, 'pages' | 'origins'> & { page: number }

/**
 * Where a person signs in at a store. Their session is that of the site at its `origin.url`. `domains` are all hosts a
 * sign-in passes. `marker` finds, as CSS, what only somebody signed in sees there, for a store whose form stands at the same
 * site as its session. `deadEnds` finds what opens a window of its own, which leads nowhere without FKN's extension.
 * `captcha` finds one that has not let the person through yet, and `captchaFailed` what the store shows once it gave up on
 * it. FKN refuses to look for what a field holds, so none of them may name its `value`.
 */
export type SignIn = { signInUrl: string, domains: string[], marker?: string, deadEnds?: string, captcha?: string, captchaFailed?: string }

export type Source = {
  origin: Origin
  /** Which addresses the browser may ask itself, since their CORS allows any page. */
  isDirect?: (url: URL) => boolean
  /** Whether an answer only means "not now", at a store that says so with status 200. */
  isBusy?: (answer: Response) => boolean
  /** Of all ids a game is known by, those to ask `game` for. */
  asksFor?: (ids: readonly string[]) => string[]
  /** The game behind one of those ids: what is known so far, the fullest answer last, nothing when there is none. */
  game?: (id: string, context: SourceContext) => AsyncIterable<GameRow>
  /** Null for a question it has no way to answer, such as a filter the store does not know. */
  gamePage?: (question: GamePageQuestion, context: SourceContext) => Promise<{ games: GameRow[], hasMore: boolean } | null>
  /** What cards say now of these entries of its own, some at a time. */
  cards?: (uris: readonly string[], context: SourceContext) => AsyncIterable<GameRow[]>
  account?: SignIn & {
    /** Who is signed in, or null for nobody. */
    check: (context: SourceContext) => Promise<{ name?: string | undefined } | null>
  }
  /** Signs in with one of `origin.providers`. Its last address counts for whoever was at the `signInUrl` of the account before. */
  signInWith?: (provider: string, context: SourceContext) => AsyncIterable<SignInProcess>
  /**
   * Every game the person owns, page after page, with `listing.isOwned`. A product of theirs that the store does not name has
   * an empty title, and is asked for with `unnamed`.
   */
  library?: (context: SourceContext) => AsyncIterable<GameRow[]>
  /** What another place knows of such a product, beside all that the person owns here. One that is no game keeps the empty title. */
  unnamed?: (uri: string, owned: ReadonlySet<string>, context: SourceContext) => Promise<GameRow>
  /** A fresh address for one part of a file, null when the store gives this person none. */
  download?: (file: string, part: string, context: SourceContext) => Promise<Download | null>
}
