// What the browser does with files that a page writes into an allowed folder, and with the same files as its own download. My own try.
//   node check.mjs <browser> <folder with files> <out.json> <arm> [<arm> ...]
// An arm is a list of words joined by +:
//   folder   the page writes the files and closes them          own      the browser's own download of them, from this computer
//   press    each close within a press of a person              quiet    more than 5 seconds after any press, as after a long download
//   here     the page is at this computer's address             example  at https://example.com, which Google knows      below    at a name below it
//   made, other, clean   at an address that nobody has registered. From `clean` nothing but real games is ever written
//   high     Chrome's "Enhanced protection"                     off      without any check, a control            plain    as it comes
// Any other word (first, again, later) only tells two runs of the same arm apart.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { WINDOWS, allowBefore, askedOf, permit, serve, setPrefs, sleep, start } from './drive.mjs'

const [program, from, out, ...arms] = process.argv.slice(2)
const ADDRESSES = { made: 'https://games-in-a-folder-4417.com', other: 'https://kept-games-on-a-shelf-8812.net', clean: 'https://small-games-kept-7731.com', example: 'https://example.com', below: 'https://games.example.com' }
const names = readdirSync(from).filter(name => statSync(join(from, name)).isFile()).sort()
const all = { system: process.platform, arms: {} }

/** A picture of the whole screen. */
const shot = name => { try { execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'shot.ps1'), '-To', `pictures/${name}.png`]) } catch (error) { console.log('no picture', String(error).slice(0, 200)) } }

const tryArm = async arm => {
  const is = word => arm.split('+').includes(word)
  // Chrome gives a page no folder where Windows keeps temporary files, so everything stands beside this script there.
  const base = realpathSync.native(mkdtempSync(join(WINDOWS ? process.cwd() : tmpdir(), 'arm-')))
  const [profile, folder, downloads] = ['profile', 'folder', 'downloads'].map(name => join(base, name))
  for (const each of [profile, folder, downloads]) mkdirSync(each)
  const site = await serve((request, answer) => {
    const name = decodeURIComponent(request.url.slice(1))
    if (!names.includes(name)) return false
    const bytes = readFileSync(join(from, name))
    answer.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length, 'content-disposition': `attachment; filename="${name}"` }).end(bytes)
    return true
  })
  const made = Object.keys(ADDRESSES).find(is)
  const origin = made ? ADDRESSES[made] : site.origin
  setPrefs(profile, { profilePrefs: { 'download.default_directory': downloads, 'download.prompt_for_download': false, 'savefile.default_directory': downloads }, localState: { internal_only_uis_enabled: true } })
  if (!WINDOWS) allowBefore(profile, origin, folder)
  const browser = await start({ program, profile })
  const found = { browser: browser.version, origin, files: [] }
  try {
    if (is('high') || is('off')) {
      // The same switch as in the settings of the browser, set by the settings' own page.
      const settings = await browser.tab('chrome://settings/security')
      found.level = await settings.run(async level => {
        const set = await new Promise(done => chrome.settingsPrivate.setPref('generated.safe_browsing', level, '', done))
        const { value } = await new Promise(done => chrome.settingsPrivate.getPref('generated.safe_browsing', done))
        return { set, value, enhanced: (await new Promise(done => chrome.settingsPrivate.getPref('safebrowsing.enhanced', done)))?.value }
      }, { with: [is('high') ? 2 : 0] }).catch(error => String(error).slice(0, 200))
      await settings.close()
    }
    const watcher = await browser.tab('chrome://safe-browsing/').catch(() => null)
    const page = await browser.tab(`${origin}/`, { made: !!made })
    found.secure = await page.run('isSecureContext')
    if (is('folder')) {
      found.dropped = await page.drop(folder)
      found.asked = await permit(page, browser)
      if (found.asked.answer !== 'granted') throw Error(`no permission: ${found.asked.answer}`)
      await page.give(names.map(name => join(resolve(from), name)))
      if (is('quiet')) await sleep(6500)
      for (const name of names) {
        const one = await page.run(async name => {
          const file = window.files[name]
          try {
            const writing = await (await window.dir.getFileHandle(name, { create: true })).createWritable()
            await file.stream().pipeTo(writing, { preventClose: true })
            const active = navigator.userActivation.isActive
            const began = performance.now()
            const answer = await writing.close().then(() => 'done', error => `${error.name}: ${error.message}`)
            return { name, size: file.size, answer, active, close: Math.round(performance.now() - began) }
          } catch (error) { return { name, size: file.size, answer: `not written, ${error.name}: ${error.message}` } }
        }, { press: is('press'), with: [name] })
        one.lies = statSync(join(folder, name), { throwIfNoEntry: false })?.size ?? 'nothing'
        found.files.push(one)
      }
    } else {
      const list = await browser.tab('chrome://downloads/')
      const isListed = await list.run(`!!document.querySelector('downloads-manager')`)
      for (const name of names) {
        await page.run(name => { document.body.innerHTML = `<a style="font-size:40px" href="/${encodeURIComponent(name)}">get it</a>` }, { with: [name] })
        await page.front()
        await page.click('a')
        let item
        for (let n = 0; n < 60; n++) {
          await sleep(500)
          item = (await list.run(ITEMS)).find(({ fileName }) => fileName === name)
          if (item && !['going on', 'being looked at'].includes(item.state)) break
          // Edge shows its list in another way, so there only the disk tells.
          if (!item && !isListed && (readdirSync(downloads).includes(name) ? n > 2 : n > 16)) break
        }
        found.files.push({ name, size: statSync(join(from, name)).size, answer: item, lies: readdirSync(downloads).includes(name) ? statSync(join(downloads, name)).size : `nothing by this name, ${readdirSync(downloads).filter(each => each.endsWith('.crdownload')).length} held back so far` })
      }
    }
    await sleep(1500)
    if (WINDOWS) shot(`${basename(program, '.exe')}-${arm.replaceAll('+', '-')}`)
    if (watcher) found.google = await askedOf(watcher)
  } catch (error) { found.error = String(error.stack ?? error).slice(0, 900) }
  await browser.stop(); site.stop()
  rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 })
  return found
}

/** The rows of the browser's own list of downloads. */
const ITEMS = `[...document.querySelector('downloads-manager')?.shadowRoot.querySelectorAll('downloads-item') ?? []].map(({ data }) => data && ({
  fileName: data.fileName, state: typeof data.state === 'number' ? ['going on', 'called off', 'done', 'paused', 'HELD BACK', 'broken off', 'HELD BACK, insecure', 'being looked at', 'ASKS TO BE SCANNED', 'ASKS FOR A PASSWORD'][data.state] ?? data.state : data.state, danger: ['none', 'type of file', 'bad address', 'DANGEROUS', 'COOKIE THEFT', 'UNCOMMON', 'DANGEROUS_HOST', 'UNWANTED'][data.dangerType] ?? data.dangerType, text: data.progressStatusText || data.lastReasonText || undefined, isDangerous: data.isDangerous, insecure: data.isInsecure })).filter(Boolean)`

for (const arm of arms) {
  const found = await tryArm(arm)
  all.arms[arm] = found
  console.log(`\n== ${arm}: ${found.browser}, page at ${found.origin}, secure ${found.secure}, level ${JSON.stringify(found.level)}, asked ${JSON.stringify(found.asked)} ${found.error ?? ''}`)
  const verdicts = found.google?.sent.map((one, index) => ({ ...one, verdict: found.google.got[index]?.verdict })) ?? []
  for (const file of found.files) {
    const asked = verdicts.find(one => one.name === file.name && one.size === file.size)
    console.log(`  ${file.name.padEnd(34)} ${String(file.size).padStart(10)} ${typeof file.answer === 'string' ? file.answer : JSON.stringify(file.answer)}${file.close === undefined ? '' : ` in ${file.close} ms, press ${file.active}`} | on the disk ${file.lies} | Google ${asked ? `${asked.verdict}, ${asked.type}, looked into ${asked.archive ?? '-'} ${asked.inside ?? 0}, press ${asked.press}, ${asked.url?.slice(0, 60)}` : 'not asked'}`)
  }
  writeFileSync(out, JSON.stringify(all, null, 1))
}
process.exit(0)
