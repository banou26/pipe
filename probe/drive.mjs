// My own small lead for a real Chrome or Edge over its debugging port, with a fresh profile and none of a test tool's switches.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join } from 'node:path'

export const WINDOWS = process.platform === 'win32'
export const sleep = ms => new Promise(done => setTimeout(done, ms))
const HERE = import.meta.dirname

/** Before the start: settings of the profile and of the browser, as `a.b.c` and a value. */
export const setPrefs = (profile, { profilePrefs = {}, localState = {} }) => {
  for (const [file, all] of [[join(profile, 'Default', 'Preferences'), profilePrefs], [join(profile, 'Local State'), localState]]) {
    mkdirSync(join(profile, 'Default'), { recursive: true })
    const now = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    for (const [path, value] of Object.entries(all)) {
      const keys = path.split('.')
      keys.slice(0, -1).reduce((at, key) => at[key] ??= {}, now)[keys.at(-1)] = value
    }
    writeFileSync(file, JSON.stringify(now))
  }
}

/** What Chrome keeps of a folder that somebody allowed on every visit. Linux alone takes it from the file, on Windows a person is asked. */
export const allowBefore = (profile, origin, folder) => {
  const { protocol, hostname, port } = new URL(origin)
  const site = `${protocol}//${hostname}:${port || (protocol === 'https:' ? 443 : 80)},*`
  const now = String((Date.now() + 11644473600000) * 1000)
  const path = realpathSync.native(folder)
  setPrefs(profile, { profilePrefs: {
    'profile.content_settings.exceptions': {
      file_system_access_extended_permission: { [site]: { last_modified: now, setting: 1 } },
      file_system_access_chooser_data: { [site]: { last_modified: now, setting: { 'chosen-objects': [{ 'display-name': basename(path), 'is-directory': true, path, readable: true, writable: true }] } } },
    },
  } })
}

export const start = async ({ program, profile, headless = !WINDOWS, args = [], env = {} }) => {
  const mark = join(profile, 'DevToolsActivePort')
  rmSync(mark, { force: true })
  const child = spawn(program, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--lang=en-US', '--window-size=1400,900',
    ...headless ? ['--headless=new', ...WINDOWS ? [] : ['--ozone-platform=headless']] : [], ...args, 'about:blank',
  ], { stdio: 'ignore', env: { ...process.env, WAYLAND_DISPLAY: '', NIXOS_OZONE_WL: '', ...env } })
  for (let n = 0; !(existsSync(mark) && readFileSync(mark, 'utf8').includes('\n')); n++) {
    if (n > 400) throw Error('the browser did not start')
    await sleep(100)
  }
  const [port, path] = readFileSync(mark, 'utf8').split('\n')
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  const open = new Map(), hearing = new Set()
  let last = 0
  socket.onmessage = ({ data }) => {
    const { id, error, result, ...event } = JSON.parse(data)
    if (!id) return hearing.forEach(hear => hear(event))
    const { done, fail } = open.get(id); open.delete(id)
    error ? fail(Error(error.message)) : done(result)
  }
  socket.onclose = () => { for (const { fail } of open.values()) fail(Error('the browser is gone')); open.clear() }
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => { open.set(++last, { done, fail }); socket.send(JSON.stringify({ id: last, method, params, sessionId })) })
  const version = (await send('Browser.getVersion')).product

  /**
   * A tab. `made`: an address that no server has, for which the browser gets an empty page from here, so that no site is named to anybody.
   * `window`: in a window of its own.
   */
  const tab = async (address, { made = false, window: own = false } = {}) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: own })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => send(method, params, sessionId)
    const hear = listener => { const one = event => { if (event.sessionId === sessionId) listener(event) }; hearing.add(one); return () => hearing.delete(one) }
    await call('Page.enable'); await call('Runtime.enable')
    if (made) {
      await call('Fetch.enable', { patterns: [{ urlPattern: `${new URL(address).origin}/*` }] })
      hear(({ method, params }) => {
        if (method === 'Fetch.requestPaused') void call('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }], body: Buffer.from(EMPTY).toString('base64') }).catch(() => {})
      })
    }
    const go = async to => {
      const loaded = new Promise(done => { const off = hear(({ method }) => { if (method === 'Page.loadEventFired') { off(); done() } }) })
      const { errorText } = await call('Page.navigate', { url: to })
      if (errorText) throw Error(`${to}: ${errorText}`)
      await Promise.race([loaded, sleep(20_000)])
    }
    if (address) await go(address)
    /** Runs a function of the page. `press`: as if within a press of a person, which the browser counts for 5 seconds. */
    const run = async (code, { press = false, with: all = [] } = {}) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', {
        expression: typeof code === 'string' ? code : `(${code})(...${JSON.stringify(all)})`, awaitPromise: true, returnByValue: true, userGesture: press,
      })
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    }
    /** A folder of the disk, dropped on the page: `dir`. */
    const drop = async path => {
      await run(() => {
        window.came = new Promise(done => {
          for (const type of ['dragenter', 'dragover', 'drop']) addEventListener(type, event => { event.preventDefault(); if (type === 'drop') done(event.dataTransfer.items[0].getAsFileSystemHandle()) }, { once: type === 'drop' })
        })
      })
      const data = { items: [], files: [realpathSync.native(path)], dragOperationsMask: 1 }
      for (const type of ['dragEnter', 'dragOver', 'drop']) await call('Input.dispatchDragEvent', { type, x: 200, y: 200, data })
      return run(async () => { window.dir = await Promise.race([window.came, new Promise(done => setTimeout(done, 8000, null))]); return window.dir ? window.dir.queryPermission({ mode: 'readwrite' }) : 'no folder came' })
    }
    /** Files of this computer for the page: `files[name]`. */
    const give = async paths => {
      await run(() => { document.querySelector('#in')?.remove(); document.body.insertAdjacentHTML('beforeend', '<input id=in type=file multiple>') })
      const { root } = await call('DOM.getDocument')
      const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#in' })
      await call('DOM.setFileInputFiles', { nodeId, files: paths.map(path => realpathSync.native(path)) })
      return run(() => { window.files = Object.fromEntries([...document.querySelector('#in').files].map(file => [file.name, file])); return Object.keys(window.files).length })
    }
    /** A real click in the middle of what the selector finds. */
    const click = async selector => {
      const at = await run(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }, { with: [selector] })
      for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
    }
    return { targetId, sessionId, call, hear, go, run, drop, give, click, close: () => send('Target.closeTarget', { targetId }), front: () => send('Target.activateTarget', { targetId }) }
  }
  const stop = async () => {
    await Promise.race([send('Browser.close').catch(() => {}), sleep(4000)])
    await Promise.race([new Promise(done => child.exitCode === null ? child.once('exit', done) : done()), sleep(6000)])
    child.kill('SIGKILL')
  }
  return { child, version, send, tab, stop }
}

const EMPTY = '<!doctype html><meta charset=utf-8><title>page</title><body style="height:800px">page'
/** An empty page at this computer's own address. `more` answers other addresses first. */
export const serve = async more => {
  const server = createServer((request, answer) => { if (!more?.(request, answer)) answer.setHeader('content-type', 'text/html').end(EMPTY) })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { origin: `http://127.0.0.1:${server.address().port}`, stop: () => { server.closeAllConnections(); server.close() } }
}

/** Write permission for `dir`. On Windows the browser asks, and its button is pressed through Windows' own automation. Answers the words of the question. */
export const permit = async (tab, browser) => {
  const now = await tab.run(() => window.dir.queryPermission({ mode: 'readwrite' }))
  if (now === 'granted') return { answer: now }
  await tab.front()
  const asked = tab.run(() => window.dir.requestPermission({ mode: 'readwrite' }).catch(error => `${error.name}: ${error.message}`), { press: true })
  const words = []
  for (let n = 0; n < 5; n++) {
    await sleep(2500)
    const answer = await Promise.race([asked, sleep(50)])
    if (answer) return { answer, words }
    try { words.push(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'answer.ps1'), '-Of', String(browser.child.pid)], { encoding: 'utf8' }).trim()) } catch (error) { words.push(`not pressed: ${error.stdout ?? error}`) }
    const then = await Promise.race([asked, sleep(2500)])
    if (then) return { answer: then, words }
  }
  return { answer: 'nobody answered', words }
}

/** What Chrome asked Google and what came back, since its own page for that is open. */
export const askedOf = async watcher => watcher.run(() => {
  const read = id => [...document.getElementById(id)?.children ?? []].map(each => { try { return JSON.parse(each.textContent) } catch { return { raw: each.textContent.slice(0, 200) } } })
  return {
    sent: read('sent-client-download-requests-list').map(({ file_basename: name, length, download_type: type, url, user_initiated: press, archived_binary: inside, archive_summary: archive, digests, referrer_chain: chain, ...rest }) =>
      ({ name, size: Number(length), type, url, press, inside: inside?.length, archive: archive?.parser_status, sum: digests?.sha256?.slice(0, 12), chain: chain?.length, keys: Object.keys(rest).join(' ') })),
    got: read('received-client-download-response-list').map(({ verdict, raw, ...rest }) => ({ verdict: verdict ?? raw ?? 'none', more: Object.keys(rest).join(' ') || undefined })),
  }
})
