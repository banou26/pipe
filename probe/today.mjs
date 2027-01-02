// Today's way, as Pipe has it: the address of a free file from itch.io, and a link to it that is pressed. What the browser says to each file.
//   node today.mjs <browser> <games.json> <new folder for the files> <out.json>
// One request at a time, with a pause. The games stand by their numbers at itch.io.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WINDOWS, askedOf, serve, setPrefs, sleep, start } from './drive.mjs'

const [program, list, to, out] = process.argv.slice(2)
const headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36' }
const ask = async (address, init) => { await sleep(700); const answer = await fetch(address, { headers, ...init }); if (!answer.ok) throw Error(`${new URL(address).host} answered ${answer.status}`); return answer }
mkdirSync(to, { recursive: true })
const base = realpathSync.native(mkdtempSync(join(WINDOWS ? process.cwd() : tmpdir(), 'today-')))
const [profile, downloads] = [join(base, 'profile'), join(base, 'downloads')]
mkdirSync(downloads)
setPrefs(profile, { profilePrefs: { 'download.default_directory': downloads, 'download.prompt_for_download': false }, localState: { internal_only_uis_enabled: true } })
const site = await serve()
const browser = await start({ program, profile })
const all = { browser: browser.version, system: process.platform, games: [] }
const ROWS = `[...document.querySelector('downloads-manager').shadowRoot.querySelectorAll('downloads-item')].map(({ data }) => data && ({ id: data.id, fileName: data.fileName, state: data.state, danger: data.dangerType })).filter(Boolean)`
const STATES = ['going on', 'called off', 'done', 'paused', 'HELD BACK', 'broken off', 'HELD BACK, insecure', 'being looked at', 'ASKS TO BE SCANNED', 'ASKS FOR A PASSWORD']
const DANGERS = ['none', 'type of file', 'bad address', 'DANGEROUS', 'COOKIE THEFT', 'UNCOMMON', 'DANGEROUS HOST', 'UNWANTED']
try {
  const watcher = await browser.tab('chrome://safe-browsing/').catch(() => null)
  const rows = await browser.tab('chrome://downloads/').catch(() => null)
  const page = await browser.tab(`${site.origin}/`)
  for (const { number, file, as, known } of JSON.parse(readFileSync(list, 'utf8'))) {
    const one = { as, known: !!known }
    all.games.push(one)
    try {
      const card = (await (await ask(`https://itch.io/embed/${number}`)).text()).replaceAll(/https:\/\/static\.itch\.io\/[\w-]+/g, '')
      const game = /https:\/\/[\w-]+\.itch\.io\/[\w-]+/.exec(card)[0]
      const { url } = await (await ask(`${game}/file/${file}?source=view_game`, { method: 'POST' })).json()
      // The list draws only the rows that fit, and the newest stands first.
      const before = rows && (await rows.run(ROWS))[0]?.id
      await page.run(url => { document.body.innerHTML = '<a style="font-size:40px">get it</a>'; document.querySelector('a').href = url }, { with: [url] })
      await page.front()
      const began = Date.now()
      await page.click('a')
      let row
      for (let n = 0; n < 900; n++) {
        await sleep(300)
        const now = rows ? await rows.run(ROWS) : []
        if (now.length && now[0].id !== before) { row = now[0]; if (![0, 7].includes(row.state)) break }
      }
      one.seconds = Math.round((Date.now() - began) / 100) / 10
      Object.assign(one, row ? { said: STATES[row.state] ?? row.state, danger: DANGERS[row.danger] ?? row.danger } : { said: 'no row in the list of downloads' })
      const saved = row && join(downloads, row.fileName)
      if (row?.state === 2) { one.size = statSync(saved).size; renameSync(saved, join(to, as)) }
      else one.lies = readdirSync(downloads)
    } catch (error) { one.error = String(error).slice(0, 300) }
    console.log(JSON.stringify(one))
  }
  await sleep(1500)
  if (watcher) {
    all.google = await askedOf(watcher)
    all.google.sent.forEach((each, index) => console.log(`  Google: ${all.google.got[index]?.verdict} for ${each.size} bytes, ${each.type}, looked into ${each.archive ?? '-'} ${each.inside ?? 0}, press ${each.press}, ${each.url?.split('/')[2]}`))
  }
} catch (error) { all.error = String(error.stack ?? error); console.log(all.error) }
await browser.stop(); site.stop()
writeFileSync(out, JSON.stringify(all, null, 1))
rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 })
process.exit(0)
