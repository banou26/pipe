import type { Source } from '../types.ts'

import { isBusy } from './ask.ts'
import { cards, gamePage } from './catalogue.ts'
import { account, library, unnamed } from './library.ts'
import { game } from './product.ts'

export const steam: Source = {
  origin: { id: 'steam', name: 'Steam', url: 'https://store.steampowered.com', isStore: true },
  isBusy,
  asksFor: ids => ids.filter(id => /^steam:\d+$/.test(id)),
  game,
  gamePage,
  cards,
  account,
  library,
  unnamed,
}
