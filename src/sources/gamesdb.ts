import type { Source } from './types.ts'

import { fieldsOf } from './fields.ts'
import { askJson } from './gog/ask.ts'
import { gameIds } from './gog/packs.ts'
import { dayOf, namesOf, pictures } from './gog/words.ts'
import { textBlocks, tidy } from './html.ts'

type Words = { '*': string }
type Release = {
  title: Words
  game: {
    summary: Words
    first_release_date: string | null
    genres: { name: Words }[]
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

/**
 * GOG's catalogue of games in every store. Which entries it files under one game is wrong too often to merge by, so a row
 * names the one id it was asked by. Its links leave out Epic, whose ids there lead to no page.
 */
export const gamesdb: Source = {
  origin: { id: 'gamesdb', name: 'GamesDB', url: 'https://www.gogalaxy.com', isStore: false },
  asksFor: ids => [...gameIds(ids), ...ids.filter(id => /^itch-id:\d+$/.test(id))].slice(0, 1),
  game: async function* (id, context) {
    const [, platform, number] = /^(gog|itch)(?:-id)?:(\d+)$/.exec(id)!
    const release = await askJson<Release>(`https://gamesdb.gog.com/platforms/${platform}/external_releases/${number}`, context, 404)
    if (!release) return
    const { title, game } = release
    yield {
      uri: `gamesdb:${platform}.${number}`,
      ids: [id],
      ...fieldsOf({
        title: () => tidy(title['*'])!,
        summary: () => summaryOf(game.summary['*']),
        releaseDate: () => dayOf(game.first_release_date),
        genres: () => namesOf(game.genres.map(({ name }) => name['*'])),
        // The one size that is the same for every cover it has.
        covers: () => pictures(game.vertical_cover?.url_format, 'product_tile_180x240_2x', 'product_tile_117h_2x', { width: 360, height: 480 }),
        links: () => {
          // People's programs filed ids such as "steam_292030" and "42069" beside the right one, which was the first number each time.
          const steam = game.releases.find(({ platform_id, external_id }) => platform_id === 'steam' && /^\d+$/.test(external_id))
          return steam && [{ name: 'Steam', url: `https://store.steampowered.com/app/${steam.external_id}` }]
        },
      }),
    }
  },
}
