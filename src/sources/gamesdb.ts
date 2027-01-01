import type { Source, SourceContext } from './types.ts'

import { fieldsOf } from './fields.ts'
import { askJson } from './gog/ask.ts'
import { gameIds } from './gog/packs.ts'
import { dayOf, namesOf, pictures } from './gog/words.ts'
import { textBlocks, tidy } from './html.ts'

type Words = { '*': string }
type Release = {
  type: string
  title: Words
  first_release_date: string | null
  game: {
    title: Words
    summary: Words
    first_release_date: string | null
    genres: { name: Words }[]
    developers: { name: string }[]
    publishers: { name: string }[]
    vertical_cover?: { url_format: string }
    releases: { platform_id: string, external_id: string }[]
  }
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' })

/** The first two sentences. For some products it is GOG's whole description, HTML and all, for some packs `product_description_<id>`. */
const summaryOf = (text: string) => {
  const written = text.replace(/product_(description|feature)_\d+/g, '')
  const paragraph = textBlocks(written, '').find(({ paragraph }) => paragraph)?.paragraph ?? ''
  return tidy([...sentences.segment(paragraph)].slice(0, 2).map(({ segment }) => segment).join(''))
}

const askRelease = (platform: string, number: string, context: SourceContext) =>
  askJson<Release>(`https://gamesdb.gog.com/platforms/${platform}/external_releases/${number}`, context, 404)

const fieldsOfRelease = ({ title, game }: Release) => fieldsOf({
  title: () => tidy(title['*'])!,
  summary: () => summaryOf(game.summary['*']),
  releaseDate: () => dayOf(game.first_release_date),
  genres: () => namesOf(game.genres.map(({ name }) => name['*'])),
  // The one size that is the same for every cover it has.
  covers: () => pictures(game.vertical_cover?.url_format, 'product_tile_180x240_2x', 'product_tile_117h_2x', { width: 360, height: 480 }),
})

/**
 * The game itself at Steam, which was the first number each time. Behind it stand its test servers, and ids that people's
 * programs filed, such as "steam_292030" and "42069".
 */
const steamRelease = ({ game }: Release) => game.releases.find(({ platform_id, external_id }) => platform_id === 'steam' && /^\d+$/.test(external_id))

/**
 * The game that has this number at Steam, undefined for a tool, an add-on or the test server of a game. `isOwned` tells whether
 * the person has another number.
 */
export const askSteamGame = async (number: string, isOwned: (number: string) => boolean, context: SourceContext) => {
  const release = await askRelease('steam', number, context)
  if (release?.type !== 'game') return undefined
  const { title, first_release_date, game } = release
  const main = steamRelease(release)?.external_id
  // A game that got a new number keeps its name under the old one, and an edition that stood beside the plain game, such as
  // "Pirates of Black Cove Gold", has one of its own.
  const isOld = title['*'] === game.title['*'] && !isOwned(main!)
  if (main !== number && !isOld && !/\b(edition|gold)\W*$/i.test(title['*'])) return undefined
  // Some test servers have an entry of their own, such as "Just Survive Test Server". "Test Drive Unlimited 2" is a game.
  if (/\b(beta|demo|playtest|server|test)\W*$/i.test(title['*'])) return undefined
  return {
    ...fieldsOfRelease(release),
    ...fieldsOf({
      // The day of the game can be that of a later one with its name: 2019 for GRID of 2008.
      releaseDate: () => dayOf(first_release_date ?? game.first_release_date),
      developers: () => namesOf(game.developers),
      publishers: () => namesOf(game.publishers),
    }),
  }
}

/**
 * GOG's catalogue of games in every store. Which entries it files under one game is wrong too often to merge by, so a row
 * names the one id it was asked by. Its links leave out Epic, whose ids there lead to no page.
 */
export const gamesdb: Source = {
  origin: { id: 'gamesdb', name: 'GamesDB', url: 'https://www.gogalaxy.com', isStore: false },
  asksFor: ids => [...gameIds(ids), ...ids.filter(id => /^itch-id:\d+$/.test(id))].slice(0, 1),
  game: async function* (id, context) {
    const [, platform, number] = /^(gog|itch)(?:-id)?:(\d+)$/.exec(id)!
    const release = await askRelease(platform!, number!, context)
    if (!release) return
    yield {
      uri: `gamesdb:${platform}.${number}`,
      ids: [id],
      ...fieldsOfRelease(release),
      ...fieldsOf({
        links: () => {
          const steam = steamRelease(release)
          return steam && [{ name: 'Steam', url: `https://store.steampowered.com/app/${steam.external_id}` }]
        },
      }),
    }
  },
}
