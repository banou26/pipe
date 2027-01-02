// Stands in for the page FKN puts around a site: https://fkn.app/api?page=attach-frame in an iframe, /attach-window in a window.
// The site inside is a document of its own origin, which the test answers.
import { expose } from '/osra.js'

const query = new URL(location.href).searchParams
const isWindow = location.pathname === '/attach-window'
const app = isWindow ? opener : parent
const start = query.get('blank') ?? query.get('url') ?? ''
let site
/** What ends each question that the site's document has not answered yet. */
const unanswered = new Set()
addEventListener('message', event => {
  // Each document of the site says so itself, also those it went to by its own link or redirect.
  if (!event.data?.loaded || event.source !== site?.contentWindow) return
  for (const end of unanswered) end(Error('frame: this frame no longer holds the document the app attached it to'))
  app.postMessage({ type: 'fkn-frame-message', attach: query.get('attach'), kind: 'document', origin: event.origin }, '*')
}, true)

const tell = async (name, args = {}) => {
  const { value, error } = await (await fetch('/state', { method: 'POST', body: JSON.stringify({ name, isWindow, ...args }) })).json()
  if (error) throw Error(error)
  return value
}
const load = async url => {
  const next = document.createElement('iframe')
  next.src = url
  await new Promise(done => { next.onload = done; site?.remove(); site = next; document.body.append(next) })
}
const inside = (source, arg) => new Promise((resolve, reject) => {
  const { port1, port2 } = new MessageChannel()
  unanswered.add(reject)
  port1.onmessage = ({ data }) => {
    unanswered.delete(reject)
    if (data.error) reject(Object.assign(Error(data.error.message), { name: data.error.name }))
    else resolve(data.value)
  }
  site.contentWindow.postMessage({ source, arg }, '*', [port2])
})

/** What FKN looks for only with a card: what a field holds, where the pointer is, and a piece of an attribute. */
const TELLS = /\/\*|\[\s*value\b|:(?:checked|indeterminate|[\w-]*valid|placeholder-shown|hover|active|focus|target)|[~|^$*]=/i

expose({
  ready: async () => { if (query.get('blank')) await load(start) },
  blank: () => query.get('blank') ?? '',
  messaging: () => true,
  navigationRefusals: () => 'available',
  documentHost: async () => site ? new URL(await inside('() => location.href')).hostname : '',
  goto: load,
  executeLocator: (parts, operation, args) => {
    if (operation === 'evaluate') return inside(args[0], args[1]).then(async answer => {
      // FKN's page takes the cookies of an answer in itself, so nothing comes of one once that page is gone.
      if (args[1]?.url?.endsWith('/login/settoken') && JSON.parse(answer.text).result === 1) await tell('take')
      return answer
    })
    if (operation === 'addStyleTag') return inside("({ content }) => { document.head.append(Object.assign(document.createElement('style'), { textContent: content })) }", args[0])
    const [selector] = parts.at(-1).args
    if (operation === 'exists' && TELLS.test(selector)) throw Object.assign(Error(`exists: ${selector} needs a consent-gated operation`), { name: 'LocatorDeniedError' })
    if (operation === 'exists') return inside('selector => Boolean(document.querySelector(selector))', selector)
    throw Error(`This stand-in has no ${operation}`)
  },
  flushCookies: async options => { if (options?.signedIn) await tell('keep', { site: new URL(start).hostname }) },
  clearCookies: () => tell('clear', { domains: query.get('domains').split(',') }),
  ping: () => {},
  sweepStorage: () => {},
  requestConsent: rows => tell('consent', { rows }),
}, { key: isWindow ? 'fkn-attach-window' : 'fkn-attach-frame', transport: { receive: window, emit: app } })
