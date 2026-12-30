// SPDX-License-Identifier: AGPL-3.0-only
// Builds dist/: one server file and one page, with everything in them, so an install needs no npm.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'

// Local snapshot of the shared Ape-PI rules, artwork and skill search.
const HOOKS = resolve(process.env.APE_PI_HOOKS ?? 'shared/hooks')
const { version } = JSON.parse(await readFile('.codex-plugin/plugin.json', 'utf8'))
const shared = { bundle: true, format: 'esm', target: 'es2023', alias: { '@hooks': HOOKS }, define: { VERSION: JSON.stringify(version) }, legalComments: 'inline', logLevel: 'warning' }

await mkdir('dist', { recursive: true })
const program = await build({ ...shared, entryPoints: ['src/server.ts'], platform: 'node', outfile: 'dist/server.js', metafile: true })
const page = await build({ ...shared, format: 'iife', entryPoints: ['src/panel.ts'], platform: 'browser', minify: true, write: false, metafile: true })
const [html, base, css] = await Promise.all(['src/panel.html', 'node_modules/@openai/mcp-extensions/dist/styles.css', 'src/panel.css'].map(f => readFile(f, 'utf8')))
await writeFile('dist/panel.html', html
  .replace('<!-- STYLES -->', () => `<style>${base}\n${css}</style>`)
  .replace('<!-- SCRIPT -->', () => `<script>${page.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`))

// release/ is what a person installs: a marketplace with the one plugin in it, and nothing else.
const OUT = 'release/plugins/ape-pi'
await rm('release', { recursive: true, force: true })
for (const f of ['dist', 'assets', 'skills', '.codex-plugin', '.mcp.json', 'LICENSE', 'NOTICE', 'TRADEMARK.md']) await cp(f, `${OUT}/${f}`, { recursive: true })
await writeFile(`${OUT}/package.json`, `${JSON.stringify({ name: 'ape-pi', version, private: true, type: 'module', license: 'AGPL-3.0-only' }, null, 2)}\n`)
await mkdir('release/.agents/plugins', { recursive: true })
await writeFile('release/.agents/plugins/marketplace.json', `${JSON.stringify({ name: 'ape-pi-panel', interface: { displayName: 'Ape-PI' }, plugins: [{ name: 'ape-pi', source: { source: 'local', path: './plugins/ape-pi' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }] }, null, 2)}\n`)

// The licences of the packages that ended up in the two files, which ask to travel with them.
const used = new Set([program, page].flatMap(r => Object.keys(r.metafile.inputs)).flatMap(f => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1] ?? []).concat('node_modules/@openai/mcp-extensions'))
let notices = 'Ape-PI includes these packages, each under its own licence.\n'
for (const dir of [...used].sort()) {
  const { name, version: v, license } = JSON.parse(await readFile(`${dir}/package.json`, 'utf8'))
  const file = (await readdir(dir)).find(f => /^licen[cs]e/i.test(f))
  notices += `\n---- ${name} ${v} (${license ?? 'see below'})\n${file ? await readFile(`${dir}/${file}`, 'utf8') : ''}`
}
await writeFile(`${OUT}/THIRD-PARTY.txt`, notices)
