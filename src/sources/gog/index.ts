import type { Source } from '../types.ts'

import { cards, gamePage } from './catalogue.ts'
import { account, download, library } from './library.ts'
import { gameIds } from './packs.ts'
import { game } from './product.ts'

export const gog: Source = {
  origin: { id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true },
  asksFor: gameIds,
  game,
  gamePage,
  cards,
  account,
  library,
  download,
}
