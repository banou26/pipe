import { expect, test } from 'vite-plus/test'

import { gamesdb } from '../../../src/sources/gamesdb.ts'
import { checked, fakeContext, spoiled, taken, told } from './context.ts'
import { saved } from './gog-context.ts'

const setup = (id: string, answer: object | number) => {
  const [platform, number] = id.split(/(?:-id)?:/)
  const { context, asked } = fakeContext({ [`gamesdb.gog.com/platforms/${platform}/external_releases/${number}`]: answer })
  const given = () => Array.fromAsync(gamesdb.game!(id, context))
  return { asked, given, rows: async () => checked(gamesdb, await given()) }
}

test('it is no store, and is asked once for a game, by its number at GOG or else at itch.io', () => {
  expect(gamesdb.origin).toEqual({ id: 'gamesdb', name: 'GamesDB', url: 'https://www.gogalaxy.com', isStore: false })
  const asksFor = gamesdb.asksFor!
  expect(asksFor(['itch:adamgryu.a-short-hike', 'itch-id:424895', 'gog-slug:a_short_hike', 'gog:2044653500', 'gog:1'])).toEqual(['gog:2044653500'])
  expect(asksFor(['itch:adamgryu.a-short-hike', 'itch-id:424895', 'itch-id:1'])).toEqual(['itch-id:424895'])
  // The pack that GOG sells The Witcher 3 as, which it knows nothing of, and the game inside.
  expect(asksFor(['gog:1640424747', 'gog:1495134320'])).toEqual(['gog:1495134320'])
  expect(asksFor(['itch:adamgryu.a-short-hike', 'gog-slug:a_short_hike', 'gog:a', 'gog:1/2', 'itch-id:', 'gamesdb:gog.1'])).toEqual([])
})

test('a game is told in short, with its page on Steam', async () => {
  const { asked, rows } = setup('gog:2044653500', saved('gamesdb-a-short-hike'))
  const cover = 'https://images.gog-statics.com/7cffad16560764af2a9cfdb34df54b12bd3e042913e7219b9a8f7e647a053097'
  const [row, ...others] = await rows()
  expect(others).toEqual([])
  expect(row).toEqual({
    uri: 'gamesdb:gog.2044653500',
    ids: ['gog:2044653500'],
    title: 'A Short Hike',
    summary: 'A bird walks up a mountain. It waits for a phone call.',
    releaseDate: '2019-07-30',
    genres: ['Adventure', 'Indie'],
    covers: [{ url: `${cover}_product_tile_180x240_2x.webp`, width: 360, height: 480, preview: `${cover}_product_tile_117h_2x.webp` }],
    links: [{ name: 'Steam', url: 'https://store.steampowered.com/app/1055540' }],
  })
  expect(asked.map(({ href }) => href)).toEqual(['https://gamesdb.gog.com/platforms/gog/external_releases/2044653500'])
})

test('a game of itch.io names the number it was asked by and no other', async () => {
  const [row] = await setup('itch-id:216996', saved('gamesdb-celeste-from-itch')).rows()
  expect(row).toMatchObject({
    uri: 'gamesdb:itch.216996',
    ids: ['itch-id:216996'],
    title: 'Celeste',
    summary: 'Climb a mountain! Be brave',
    releaseDate: '2018-01-25',
    links: [{ name: 'Steam', url: 'https://store.steampowered.com/app/504230' }],
  })
})

test('of the ids filed under Steam only its first number is linked', async () => {
  const answer = saved('gamesdb-witcher-3')
  const linked = async () => (await setup('gog:1207664643', answer).rows())[0]!.links
  expect(await linked()).toEqual([{ name: 'Steam', url: 'https://store.steampowered.com/app/292030' }])
  const filed = (platform_id: string, external_id: string) => ({ platform_id, external_id })
  answer.game.releases = [filed('epic', '1'), filed('steam', 'steam_292030'), filed('steam', '292030')]
  expect(await linked()).toEqual([{ name: 'Steam', url: 'https://store.steampowered.com/app/292030' }])
  answer.game.releases.pop()
  expect(await linked()).toBeUndefined()
})

test('a description that stands where a summary should is cut to its first two sentences', async () => {
  const [row] = await setup('gog:2093619782', saved('gamesdb-cyberpunk-pack')).rows()
  expect(row!.summary).toBe('Cyberpunk 2077 is a story in a city. It is large.')
})

test('the summary is that of the game, not what a store says of its own release', async () => {
  const answer = saved('gamesdb-a-short-hike')
  answer.summary['*'] = 'Now you can experience this fantastic walk on Mac and PC!'
  expect((await setup('gog:2044653500', answer).rows())[0]!.summary).toBe('A bird walks up a mountain. It waits for a phone call.')
})

test('a summary that nobody has filled in is none', async () => {
  const answer = saved('gamesdb-cyberpunk-pack')
  const summaryOf = async (text: string) => {
    answer.game.summary['*'] = text
    return (await setup('gog:1274966284', answer).rows())[0]!.summary
  }
  expect(await summaryOf('product_description_1274966284\n<br>product_feature_1274966284')).toBeUndefined()
  expect(await summaryOf('Fight. Win.\r\n<br>product_feature_2100574330')).toBe('Fight. Win.')
})

test('whatever one field turns into, the rest of the game stays', async () => {
  const answer = saved('gamesdb-a-short-hike')
  const whole = told((await setup('gog:2044653500', answer).rows())[0]!)
  for (const { copy, change } of spoiled(answer, ({ game }) => game)) {
    const { rows: [row] } = taken(gamesdb, await setup('gog:2044653500', copy).given())
    const lost = whole.filter(name => !told(row!).includes(name))
    expect(lost.length, `${change} costs ${lost.join(', ')}`).toBeLessThanOrEqual(1)
  }
})

test('what it does not know of a game is left out', async () => {
  const [row] = await setup('itch-id:362459', saved('gamesdb-goodbye-doggy-from-itch')).rows()
  expect(row).toEqual({ uri: 'gamesdb:itch.362459', ids: ['itch-id:362459'], title: 'goodbye, doggy', genres: [], covers: [] })
})

test('a game it does not have is no failure, and a failure is one', async () => {
  expect(await setup('gog:999999999', 404).rows()).toEqual([])
  await expect(setup('gog:1', 500).rows()).rejects.toThrow(/^gamesdb\.gog\.com answered 500$/)
})
