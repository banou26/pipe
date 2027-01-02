// What came of each real game in each arm of check.mjs, and a list of those that were refused at least once.
//   node refused.mjs <games.json> <refused.json> <check's out.json> ...
import { readFileSync, writeFileSync } from 'node:fs'
const [list, out, ...checks] = process.argv.slice(2)
const games = JSON.parse(readFileSync(list, 'utf8'))
const table = {}
for (const path of checks) {
  for (const [arm, { files, google, error }] of Object.entries(JSON.parse(readFileSync(path, 'utf8')).arms)) {
    if (error) console.log(`${arm}: ${error.slice(0, 200)}`)
    const verdicts = google?.sent.map((one, index) => ({ ...one, verdict: google.got[index]?.verdict })) ?? []
    for (const { name, size, answer } of files) {
      const verdict = verdicts.find(one => one.name === name && one.size === size)?.verdict ?? 'not asked'
      const isFine = answer === 'done' || answer?.state === 'done'
      ;(table[name] ??= {})[arm] = `${isFine ? 'passes' : 'REFUSED'} ${verdict}`
    }
  }
}
for (const [name, arms] of Object.entries(table)) console.log(name.padEnd(24), Object.values(arms).some(answer => answer.startsWith('REFUSED')) ? 'refused in some' : 'passes in all', JSON.stringify(arms))
const refused = games.filter(({ as }) => Object.entries(table).some(([name, arms]) => name.replace(/\.[^.]*$/, '') === as && Object.values(arms).some(answer => answer.startsWith('REFUSED'))))
writeFileSync(out, JSON.stringify(refused))
console.log(`\n${refused.length} of ${games.length} real games were refused at least once: ${refused.map(({ as }) => as).join(', ')}`)
