import type { ChildNode, Document, Element } from 'domhandler'
import type { TextBlock } from '../generated/schema/types.generated.ts'

import { selectAll, selectOne } from 'css-select'
import { getAttributeValue, isTag, isText, textContent } from 'domutils'
import { parseDocument } from 'htmlparser2'

// A worker has no DOMParser. A store's HTML never reaches the page: what is read out of it here is text and addresses.

export type { Element } from 'domhandler'

export const parseHtml = (html: string): Document => parseDocument(html)

export const all = (query: string, within: Document | Element) => selectAll<ChildNode, Element>(query, within)
export const one = (query: string, within: Document | Element) => selectOne<ChildNode, Element>(query, within) ?? undefined
export const attribute = (element: Element | undefined, name: string) => element && getAttributeValue(element, name)

/** On one line, without the characters nobody sees, which creators put in titles. Undefined when nothing is left. */
export const tidy = (text: string) => text.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim() || undefined
export const textOf = (element: Element | undefined) => element && tidy(textContent(element))

const absolute = (address: string | undefined, base: string) => address && URL.canParse(address, base) ? new URL(address, base).href : undefined

const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'center', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr'])
const SKIPPED = new Set(['audio', 'button', 'canvas', 'form', 'iframe', 'noscript', 'object', 'script', 'select', 'style', 'svg', 'template', 'textarea', 'video'])
/** A line in bold that is longer than this is a sentence, not a heading. */
const HEADING_LENGTH = 80

/** The words of some nodes for one line, apart where a break or a block parts them. */
const wordsOf = (nodes: readonly ChildNode[]): string => nodes.map(node => {
  if (isText(node)) return node.data
  if (!isTag(node) || SKIPPED.has(node.name)) return ''
  return node.name === 'br' || BLOCKS.has(node.name) ? ` ${wordsOf(node.children)} ` : wordsOf(node.children)
}).join('')

/** What a store's description says, as plain text and pictures. A break in the text ends a line, and an empty line a paragraph. */
export const textBlocks = (html: string | Element, base: string): TextBlock[] => {
  const blocks: TextBlock[] = []
  let lines: { text: string, isBold: boolean }[][] = [[]]

  const flush = (isHeading = false) => {
    let paragraph: string[] = []
    const end = () => {
      if (paragraph.length) blocks.push({ paragraph: paragraph.join('\n') })
      paragraph = []
    }
    for (const line of lines) {
      const text = tidy(line.map(run => run.text).join(''))
      const isTitle = isHeading || line.every(run => run.isBold || !run.text.trim()) && (text?.length ?? 0) <= HEADING_LENGTH
      if (text && !isTitle) paragraph.push(text)
      else end()
      if (text && isTitle) blocks.push({ heading: text })
    }
    end()
    lines = [[]]
  }

  const itemsOf = (list: Element): string[] => list.children.filter(isTag).flatMap(item => {
    const isList = (node: ChildNode): node is Element => isTag(node) && (node.name === 'ul' || node.name === 'ol')
    const text = tidy(wordsOf(item.children.filter(child => !isList(child))))
    return [...text ? [text] : [], ...item.children.filter(isList).flatMap(itemsOf)]
  })

  const read = (node: ChildNode, isBold: boolean): void => {
    if (isText(node)) lines.at(-1)!.push({ text: node.data, isBold })
    if (!isTag(node) || SKIPPED.has(node.name)) return
    if (node.name === 'br') lines.push([])
    else if (node.name === 'img') {
      const image = absolute(getAttributeValue(node, 'src'), base)
      if (!image) return
      flush()
      blocks.push({ image })
    } else if (node.name === 'ul' || node.name === 'ol') {
      flush()
      const items = itemsOf(node)
      if (items.length) blocks.push({ items })
    } else {
      const isBlock = BLOCKS.has(node.name)
      if (isBlock) flush()
      for (const child of node.children) read(child, isBold || node.name === 'b' || node.name === 'strong')
      if (isBlock) flush(/^h\d$/.test(node.name))
    }
  }
  for (const node of (typeof html === 'string' ? parseHtml(html) : html).children) read(node, false)
  flush()
  return blocks
}
