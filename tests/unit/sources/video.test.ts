import { expect, test } from 'vite-plus/test'

import { videoOf } from '../../../src/sources/video.ts'

test('every form of an address gives one video, and other addresses none', () => {
  const same = ['//www.youtube.com/embed/iofYDsA2yhY?rel=0', 'https://www.youtube.com/watch?t=4&v=iofYDsA2yhY', 'https://youtu.be/iofYDsA2yhY', 'https://www.youtube-nocookie.com/embed/iofYDsA2yhY']
  for (const address of same) {
    expect(videoOf(address)).toEqual({ embedUrl: 'https://www.youtube-nocookie.com/embed/iofYDsA2yhY?autoplay=1', thumbnail: 'https://i.ytimg.com/vi/iofYDsA2yhY/hqdefault.jpg' })
  }
  expect(videoOf('https://player.vimeo.com/video/12345?h=1')).toEqual({ embedUrl: 'https://player.vimeo.com/video/12345?autoplay=1' })
  for (const address of ['', 'https://www.youtube.com/@channel', 'https://example.test/embed/iofYDsA2yhY']) expect(videoOf(address)).toBeUndefined()
})
