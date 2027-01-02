// Stands in for FKN's hidden page, https://fkn.app/api, which the real @fkn/lib talks to. The test answers `/state`.
import { expose } from '/osra.js'

const ask = async (name, args = {}) => {
  const { value, error } = await (await fetch('/state', { method: 'POST', body: JSON.stringify({ name, ...args }) })).json()
  // Nothing but its message reaches the app.
  if (error) throw Error(error)
  return value
}

/** Every page of the app hears that somebody else may be there now, in each tab. */
const changes = new Set()
const tabs = new BroadcastChannel('account')
const tell = () => { for (const change of changes) change({ switched: true }) }
tabs.onmessage = tell
const become = async name => {
  const value = await ask(name)
  tabs.postMessage(name)
  tell()
  return value
}

expose({
  account: { info: () => ask('info'), login: () => become('login'), logout: () => become('logout'), onChange: async change => { changes.add(change); if (await ask('isEager')) change({ switched: true }) } },
  shell: { isAppTab: () => false },
  frameConsent: { request: rows => ask('consent', { rows }) },
  cloud: {
    fetch: (url, init = {}) => fetch('/relay', { method: 'POST', signal: init.signal, body: JSON.stringify({ url: String(url), method: init.method ?? 'GET' }) }),
    fs: {
      availability: () => ask('availability'),
      encryption: () => ask('encryption'),
      unlock: () => ask('unlock'),
      accountPin: () => ask('pin'),
      readFileSealed: async (path, { accountPin }) => {
        const { text, stamp } = await ask('read', { path, accountPin })
        return { bytes: new TextEncoder().encode(text), sealedAt: null, updatedAt: stamp }
      },
      writeFileIf: (path, bytes, _type, ifUpdatedAt, { accountPin }) => ask('write', { path, accountPin, ifUpdatedAt, text: new TextDecoder().decode(bytes) }),
    },
  },
}, { key: 'fkn-api', transport: { receive: window, emit: parent } })
