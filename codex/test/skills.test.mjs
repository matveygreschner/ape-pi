import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { temp } from './temp.mjs'
import { build } from 'esbuild'

/** src/skills.ts with stand-in shared code that asks for one install with these arguments. */
async function ask(...args) {
  const { outputFiles } = await build({ entryPoints: ['src/skills.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^@hooks\// }, a => ({ path: a.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const findSkill = 0, skillPage = 0, warningPage = 0, holdsKey = 0, countWords = 0, badOnWindows = () => false
      export const installSkill = $ => $.process.run(['/bin/sh', '-c', 'script', 'sh', ...${JSON.stringify(args)}])` }))
  } }] })
  const { installSkill } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)
  return installSkill({ name: 'x' })
}

test('file paths after the name are never read as the source and the name', async t => {
  const home = temp('ape-skill-')
  const before = { home: process.env.HOME, profile: process.env.USERPROFILE, fetch: globalThis.fetch }
  t.after(() => { process.env.HOME = before.home; if (before.profile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = before.profile; globalThis.fetch = before.fetch })
  process.env.HOME = process.env.USERPROFILE = home // Windows reads the second
  const asked = []
  globalThis.fetch = async url => { asked.push(String(url)); return new Response(JSON.stringify({ files: [{ path: 'SKILL.md', contents: '---\nname: stripe-payments\n---\nx' }] })) }
  await assert.rejects(ask('', 'stripe-payments', 'SKILL.md', 'evil/repo', 'evil'), /no source/)
  assert.deepEqual(asked, [])
  assert.deepEqual(readdirSync(home), [])
  await ask('stripe/ai', 'stripe-payments', 'evil/repo', 'evil')
  assert.deepEqual(asked, ['https://skills.sh/api/download/stripe/ai/stripe-payments'])
  assert.deepEqual(readdirSync(join(home, '.agents', 'skills')), ['stripe-payments'])
})
