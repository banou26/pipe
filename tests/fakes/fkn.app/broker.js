// Stands in for FKN's hidden page, https://fkn.app/api, which the real @fkn/lib talks to. The test answers `/state`.
import { expose } from '/osra.js'

const ask = async (name, args = {}) => (await (await fetch('/state', { method: 'POST', body: JSON.stringify({ name, ...args }) })).json()).value

expose({
  account: { info: () => null, login: () => true, onChange: () => {} },
  shell: { isAppTab: () => false },
  frameConsent: { request: rows => ask('consent', { rows }) },
  cloud: {
    fetch: (url, init = {}) => fetch('/relay', { method: 'POST', signal: init.signal, body: JSON.stringify({ url: String(url), method: init.method ?? 'GET' }) }),
  },
}, { key: 'fkn-api', transport: { receive: window, emit: parent } })
