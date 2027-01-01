import type { Source } from '../types.ts'

import { cards, gamePage } from './catalogue.ts'
import { account, download, library } from './library.ts'
import { gameIds } from './packs.ts'
import { game } from './product.ts'
import { signInWith } from './sign-in.ts'

export const gog: Source = {
  origin: {
    id: 'gog', name: 'GOG', url: 'https://www.gog.com', isStore: true,
    providers: ['Google', 'Steam', 'Discord', 'Xbox'], providersUrl: 'https://www.gog.com/account/settings/security',
  },
  asksFor: gameIds,
  game,
  gamePage,
  cards,
  account,
  signInWith,
  library,
  download,
}
