// The live check for Codex: a fresh rewrite of each example by this machine's Codex, through the hook's own code.
//     node codex/live.ts [draws]
// Saved in check/runs/, which git ignores, in the shape check/loop.py reads: `python3 check/loop.py score <file>` gives the same scores the Claude version gets.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { rewrite } from './ape-pi.ts'
import { onDisk } from './examples.ts'

const draws = Number(process.argv[2] ?? 1)
const jobs = Array.from({ length: draws }, (_, i) => onDisk().map(p => ({ ...p, draw: i + 1 }))).flat()
const results: object[] = []
const work = async () => {
  for (let p = jobs.shift(); p; p = jobs.shift()) {
    const from = Date.now()
    const base = { id: p.id, draw: p.draw, prompt: p.prompt }
    const r = await rewrite(p.prompt, p.rows, p.cwd, {}).then(
      got => ({ ...base, ms: Date.now() - from, answer: got.final, saw: got.saw, kind: got.kind, goal: got.goal, doubt: got.doubt, mended: '', fired: got.fired }),
      (err: Error) => ({ ...base, ms: Date.now() - from, error: err.message.split('\n')[0] }),
    )
    results.push(r)
    console.log(`${p.id.padEnd(4)}${p.draw}  ${'error' in r ? `FAILED: ${r.error}` : `${r.kind.padEnd(10)}${(r.ms / 1000).toFixed(1).padStart(5)} s  ${r.fired.join(', ') || 'nothing fired'}`}`)
  }
}
await Promise.all([work(), work(), work(), work()])
const when = new Date().toISOString().slice(0, 19).replaceAll(':', '-')
const dir = join(import.meta.dirname, '../check/runs')
mkdirSync(dir, { recursive: true })
const file = join(dir, `${when}Z-codex.json`)
writeFileSync(file, JSON.stringify({ when, kind: 'codex', draws, results }, null, 1))
console.log(`\n${results.length} rewrites, ${results.filter(r => 'error' in r).length} failed. Saved in ${relative(process.cwd(), file)}`)
