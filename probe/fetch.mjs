// The files of some free games of itch.io, by this script alone and one after another, so that no browser has asked anybody about them yet.
//   node fetch.mjs <games.json> <new folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [list, to] = process.argv.slice(2)
const headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36' }
const ask = async (address, init) => { await new Promise(done => setTimeout(done, 700)); const answer = await fetch(address, { headers, ...init }); if (!answer.ok) throw Error(`${answer.status}`); return answer }
const ENDINGS = { '504b': 'zip', '4d5a': 'exe', '5261': 'rar', '377a': '7z' }
mkdirSync(to, { recursive: true })
for (const { number, file, as } of JSON.parse(readFileSync(list, 'utf8'))) {
  try {
    const card = (await (await ask(`https://itch.io/embed/${number}`)).text()).replaceAll(/https:\/\/static\.itch\.io\/[\w-]+/g, '')
    const game = /https:\/\/[\w-]+\.itch\.io\/[\w-]+/.exec(card)[0]
    const { url } = await (await ask(`${game}/file/${file}?source=view_game`, { method: 'POST' })).json()
    const began = Date.now()
    const bytes = Buffer.from(await (await ask(url)).arrayBuffer())
    const name = `${as}.${ENDINGS[bytes.toString('hex', 0, 2)] ?? 'bin'}`
    writeFileSync(join(to, name), bytes)
    console.log(name, bytes.length, `${(bytes.length / (Date.now() - began) / 1000).toFixed(2)} MB/s`)
  } catch (error) { console.log(as, 'not fetched:', String(error).slice(0, 200)) }
}
