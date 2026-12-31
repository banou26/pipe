/** The sites a page of Pipe makes the browser ask by itself, by whom they belong to. Each has to stand in package.json's `fkn.network` too. */
export const ASKED_BY_THE_BROWSER = {
  GOG: ['*.gog-statics.com', 'images.gog.com', 'items.gog.com'],
  'itch.io': ['itch.io', '*.itch.io', 'img.itch.zone', 'static.itch.io', 'html-classic.itch.zone'],
  Steam: ['shared.fastly.steamstatic.com', 'video.fastly.steamstatic.com'],
  YouTube: ['www.youtube-nocookie.com', 'i.ytimg.com'],
  Vimeo: ['player.vimeo.com'],
}
