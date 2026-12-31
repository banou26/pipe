/**
 * The sites that a person's own browser reaches from Pipe, by whom they belong to. A page of Pipe itself asks those of `own`,
 * and each has to stand in package.json's `fkn.network` too. Those of `inside` are asked by a frame or a download of them.
 */
export const HOSTS: Readonly<Record<string, { own: readonly string[], inside?: readonly string[] }>> = {
  GOG: { own: ['*.gog-statics.com', 'images.gog.com', 'items.gog.com', 'www.gog.com'] },
  'itch.io': {
    own: ['itch.io', '*.itch.io', 'img.itch.zone', 'static.itch.io'],
    inside: ['html-classic.itch.zone', 'www.googletagmanager.com', 'itchio-mirror.cb031a832f44726753d6267436f3b414.r2.cloudflarestorage.com'],
  },
  Steam: { own: ['shared.fastly.steamstatic.com', 'video.fastly.steamstatic.com', 'store.steampowered.com'] },
  YouTube: {
    own: ['www.youtube-nocookie.com', 'i.ytimg.com'],
    inside: ['*.googlevideo.com', '*.gstatic.com', 'www.google.com', 'jnn-pa.googleapis.com', 'yt3.ggpht.com'],
  },
  Vimeo: {
    own: ['player.vimeo.com'],
    inside: ['vimeo.com', 'arclight.vimeo.com', '*.vimeocdn.com', 'www.gstatic.com', 'challenges.cloudflare.com', 'wv.service.expressplay.com'],
  },
}
