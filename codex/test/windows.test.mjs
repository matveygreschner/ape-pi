import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { temp } from './temp.mjs'
import { build } from 'esbuild'

const load = async entry => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@hooks': fileURLToPath(new URL('../shared/hooks', import.meta.url)) } })
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)
}

test('codex.exe is looked for by full path: the app first, then the installer, PATH and the npm package, never a .cmd file', async () => {
  const { codexOnWindows } = await load('shared/hooks/windows.ts')
  const all = codexOnWindows({ path: 'relative;C:tools;"C:\\tools\\";;D:\\npm', local: 'C:\\L', installed: 'E:\\own' }, ['d5f4c71927a04589', '.staging', 'codex-old'])
  assert.deepEqual(all.slice(0, 5), ['C:\\L\\OpenAI\\Codex\\bin\\d5f4c71927a04589\\codex.exe', 'E:\\own\\codex.exe', 'C:\\L\\Programs\\OpenAI\\Codex\\bin\\codex.exe', 'C:\\tools\\codex.exe', 'D:\\npm\\codex.exe'])
  for (const at of ['codex\\node_modules\\@openai\\codex-win32-x64', 'codex-win32-x64', 'codex']) assert.ok(all.includes(`D:\\npm\\node_modules\\@openai\\${at}\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe`), at)
  for (const bad of ['codex', '.\\codex', 'C:codex']) assert.deepEqual(codexOnWindows({ path: bad, local: bad, roaming: bad, installed: bad }, ['aaaaaaaa']), [], bad)
  assert.ok(all.every(p => /^[A-Z]:\\.*\\codex\.exe$/.test(p)))
})

test('on a Windows computer the newest app build is tried first, and a link beside it never', { skip: process.platform !== 'win32' && 'needs Windows' }, async () => {
  const { onWindows } = await load('src/codex.ts')
  const LOCALAPPDATA = temp('ape-win-')
  assert.deepEqual(onWindows({ LOCALAPPDATA, PATH: '' }), [join(LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe')])
  const put = (file, at) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '')
    utimesSync(file, at, at)
    return file
  }
  const app = join(LOCALAPPDATA, 'OpenAI', 'Codex', 'bin')
  const old = put(join(app, 'ffffffff', 'codex.exe'), 1000)
  const now = put(join(app, 'aaaaaaaa', 'codex.exe'), 2000)
  symlinkSync(dirname(put(join(LOCALAPPDATA, 'other', 'codex.exe'), 9000)), join(app, 'deadbeef'), 'junction')
  const npm = join(LOCALAPPDATA, 'npm')
  put(join(npm, 'codex.cmd'), 3000)
  const inNpm = put(join(npm, 'node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe'), 3000)
  const all = onWindows({ LOCALAPPDATA, PATH: npm })
  assert.deepEqual(all.slice(0, 2), [now, old])
  assert.ok(all.includes(inNpm) && !all.some(f => /deadbeef|\.cmd$/.test(f)))
})

test('a skill file with a name Windows reads as something else is refused there, and only there', async () => {
  const { checkFiles } = await load('src/skills.ts')
  const files = (path, name = 'pdf') => [{ path: 'SKILL.md', contents: `---\nname: ${name}\n---\nx` }, { path, contents: 'x' }]
  for (const path of ['.. /x', 'a/.. /x', 'SKILL.md.', 'NUL', 'NUL .txt', 'a/con.txt', 'com1.md', 'COM¹.md', 'CONOUT$', 'a|b', 'what?.md', 'x'.repeat(256)]) assert.throws(() => checkFiles(files(path), 'pdf', true), /bad path/, path)
  for (const path of ['console.md', 'docs/null.md', '.hidden', 'a b.md', 'v1.2/notes.md']) assert.equal(checkFiles(files(path), 'pdf', true).length, 2, path)
  for (const path of ['docs/aux.md', 'what?.md', 'notes.']) assert.equal(checkFiles(files(path), 'pdf', false).length, 2, path)
  assert.throws(() => checkFiles(files('a.md', 'aux'), 'aux', true), /bad skill/)
})
