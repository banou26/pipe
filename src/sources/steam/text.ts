import type { TextBlock } from '../../generated/schema/types.generated.ts'

import { textBlocks, tidy } from '../html.ts'
import { pictureUrl } from './entry.ts'

const TAGS: Readonly<Record<string, string>> = { '*': 'li', list: 'ul', olist: 'ol' }

/**
 * A description in Steam's own markup, by way of the HTML it stands for. Every `[` in it that is not of a tag has a backslash,
 * and `<` and `&` are only letters.
 */
export const blocksOf = (markup: string, appid: number): TextBlock[] => textBlocks(markup
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('\\[', '&#91;')
  .replaceAll('{STEAM_APP_IMAGE}', pictureUrl(`steam/apps/${appid}`))
  // The still picture of one that moves.
  .replace(/ src="[^"]*" poster=/g, ' src=')
  // Old ones have their address between the tags as well.
  .replace(/(\[img [^\]]*\])[^[]*/g, '$1')
  .replace(/\[(\/?)(\*|\w+)([^\]]*)\]/g, (_tag, end: string, name: string, rest: string) => `<${end}${TAGS[name] ?? name}${rest}>`)
  .replaceAll('\n', '<br>'), 'https://store.steampowered.com')

/**
 * The lines of requirements in markup, as old games have them. A few hold HTML, and some of Valve's own only a word that starts
 * with `#`, for its page to fill in. That they are the minimum stands above them on ours.
 */
export const linesOf = (markup: string) => markup
  .replace(/(?: \*)?:\[\/b\]/g, ': ')
  .replace(/\[\/?[biu]\]|<\/?strong>/g, '')
  .split(/\\?\[[^\]]*\]|<[^>]*>|\n/)
  .flatMap(line => tidy(line.replace(/^\s*(#.*|minimum( system)?( requirements)?:|(minimum|recommended|required):?\s*$)/i, '')) ?? [])
