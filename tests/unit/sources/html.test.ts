import { expect, test } from 'vite-plus/test'

import { textBlocks, tidy } from '../../../src/sources/html.ts'

const blocks = (html: string) => textBlocks(html, 'https://store.test/game/one')

test('breaks end a line, an empty line ends a paragraph, and blocks stand alone', () => {
  expect(blocks('One <i>and</i>\n more.<br>Next line.<br>\n<br>Second.<p>Third.</p>Fourth.')).toEqual([
    { paragraph: 'One and more.\nNext line.' }, { paragraph: 'Second.' }, { paragraph: 'Third.' }, { paragraph: 'Fourth.' },
  ])
})

test('a heading is one by its tag, or as a short line in bold', () => {
  const long = 'A sentence somebody wanted to be seen by everyone, and so they put all of it in bold letters.'
  expect(blocks(`<h3>Story</h3><b>Features </b><br>Farm.<br><strong>Co-op</strong><p><b>${long}</b></p><p><b>Bold</b> start.</p>`)).toEqual([
    { heading: 'Story' }, { heading: 'Features' }, { paragraph: 'Farm.' }, { heading: 'Co-op' }, { paragraph: long }, { paragraph: 'Bold start.' },
  ])
})

test('lists give their items, those of a list inside a list as well', () => {
  expect(blocks('Before<ul>\n<li><b>Farm.</b> Grow\n crops.<br><br></li><li> </li><li>Cave<ul><li>Deep</li></ul></li></ul><ol><li>First</li></ol><ul></ul>')).toEqual([
    { paragraph: 'Before' }, { items: ['Farm. Grow crops.', 'Cave', 'Deep'] }, { items: ['First'] },
  ])
})

test('the words of an item stay apart where a break or a block parts them', () => {
  expect(blocks('<ul><li>One<br>two</li><li><p>Three</p><p>fo<b>ur</b></p></li><li><div>Five</div>six<style>p{}</style></li></ul>')).toEqual([
    { items: ['One two', 'Three four', 'Five six'] },
  ])
})

test('pictures keep their place and get a whole address, and what runs or asks is left out', () => {
  expect(blocks('Look:<img src="/a.png"> <a href="javascript:x()">here</a><figure><img src="//cdn.test/b.png"></figure><img><script>bad()</script><style>p{}</style><iframe src="https://x.test"></iframe><form>Mail <button>Send</button></form>')).toEqual([
    { paragraph: 'Look:' }, { image: 'https://store.test/a.png' }, { paragraph: 'here' }, { image: 'https://cdn.test/b.png' },
  ])
})

test('entities are read, and markup that is written as text stays text', () => {
  expect(blocks('Rock &amp; roll&nbsp;&lt;b&gt; &#39;95')).toEqual([{ paragraph: "Rock & roll <b> '95" }])
  expect(blocks('')).toEqual([])
})

test('a title loses the characters nobody sees', () => {
  expect(tidy('\u200b Our  Life:\n Beginnings\ufeff ')).toBe('Our Life: Beginnings')
  expect(tidy(' \u200b ')).toBeUndefined()
})
