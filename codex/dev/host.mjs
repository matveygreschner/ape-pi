// SPDX-License-Identifier: AGPL-3.0-only
// A stand-in for the ChatGPT app, for trying the panel without it: node dev/host.mjs, then open the address it prints.
// It starts the real server the way the app does and shows the real panel in a frame. Messages sent to the chat are listed, and go nowhere.
import { createServer } from 'node:http'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { build } from 'esbuild'

const client = new Client({ name: 'dev-host', version: '1' }, { capabilities: {} })
await client.connect(new StdioClientTransport({ command: 'node', args: ['dist/server.js'], env: process.env }))
const tool = (await client.listTools()).tools.find(t => t._meta?.['openai/ui']?.entrypoints?.[0]?.type === 'thread')
const page = async () => (await client.readResource({ uri: tool._meta.ui.resourceUri })).contents[0].text
const bridge = (await build({ stdin: { resolveDir: process.cwd(), contents: `
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'
const q = new URLSearchParams(location.search)
const frame = document.querySelector('iframe')
window.sent = []
const b = new AppBridge(null, { name: 'dev', version: '1' }, { openLinks: {}, serverTools: {}, message: { text: {} }, experimental: { 'openai/message': {} } }, { hostContext: { theme: q.get('theme') ?? 'dark' } })
b.oncalltool = p => fetch('/call', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json())
b.onmessage = async p => {
  if (window.refuse) return { isError: true }
  window.sent.push(p)
  document.querySelector('pre').textContent = JSON.stringify(window.sent, null, 1)
  if (window.timeout) throw Object.assign(new Error('Request timed out'), { code: -32001 })
  return {}
}
b.onopenlink = async p => { window.opened = p.url; return {} }
await b.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow))
frame.src = '/panel'
` }, bundle: true, format: 'esm', write: false })).outputFiles[0].text

const server = createServer(async (req, res) => {
  const origin = 'http://127.0.0.1:' + server.address().port
  if (req.headers.host !== new URL(origin).host || (req.url === '/call' && (req.method !== 'POST' || req.headers.origin !== origin))) {
    return res.writeHead(403).end()
  }
  const body = await new Promise(done => { let s = ''; req.on('data', d => (s += d)).on('end', () => done(s)) })
  const send = (type, text) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(text)
  if (req.url === '/call') return send('application/json', JSON.stringify(await client.callTool(JSON.parse(body)).catch(e => ({ isError: true, content: [{ type: 'text', text: e.message }] }))))
  // The policy the app would put on it: no site can be reached from inside the panel.
  if (req.url === '/panel') return res.setHeader('content-security-policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"), send('text/html', await page())
  if (req.url === '/bridge.js') return send('text/javascript', bridge)
  send('text/html', '<body style="margin:0;background:#888"><iframe style="width:100%;height:92vh;border:0"></iframe><pre style="font:11px monospace;white-space:pre-wrap"></pre><script type="module" src="/bridge.js"></script>')
})
server.listen(Number(process.env.PORT ?? 8791), '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`))
