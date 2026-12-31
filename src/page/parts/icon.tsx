/** Drawn on a field of 24 by 24, all with one line. */
const LINES = {
  search: 'M20 20l-4-4M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  library: 'M5 4v16M10 4v16M15 5l4 15',
  follow: 'M6 4h12v16l-6-4-6 4z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  rows: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5l11 7-11 7z',
} as const

export type IconName = keyof typeof LINES

export const Icon = ({ name, size = 20 }: { name: IconName, size?: number }) => (
  <svg class={name === 'more' ? 'icon icon-dots' : 'icon'} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={LINES[name]} /></svg>
)
