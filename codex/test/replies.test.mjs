import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { temp } from './temp.mjs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const cwd = fileURLToPath(new URL('..', import.meta.url))
const prompt = 'Which way of taking payments fits, and why?'
const reply = 'Kind: question\nGoal: You want to know.\n\n' + prompt
async function connect(t, home) {
  const client = new Client({ name: 'mailbox-test', version: '1' })
  const env = { PATH: process.env.PATH, HOME: home, APE_PI_HOME: join(home, '.ape-pi-panel'), APE_PI_CODEX: join(cwd, 'dev/fake-codex.mjs') }
  await client.connect(new StdioClientTransport({ command: 'node', args: ['--import', './test/net.mjs', 'dist/server.js'], cwd, env }))
  t.after(() => client.close())
  return (name, args) => client.callTool({ name, arguments: args })
}
async function fixture(t) {
  const home = temp('ape-mail-')
  const panel = await connect(t, home)
  const chat = await connect(t, home)
  await panel('panel_set', { by: 'chat', target: 'chatgpt' })
  const { id, message } = (await panel('panel_rewrite', { prompt, by: 'chat', model: '', target: 'chatgpt', style: 'sharpen', skills: false })).structuredContent
  assert.ok(message.includes(id))
  return { panel, chat, home, id, dir: join(home, '.ape-pi-panel', 'replies') }
}

test('a second panel changing defaults does not change a pending request, and only one reply wins', async t => {
  const { panel, chat, id, dir } = await fixture(t)
  await chat('panel_set', { target: 'codex', skills: false })
  assert.match((await chat('rewrite_rules', { id })).content[0].text, /What you know about ChatGPT/)
  const deliveries = await Promise.all([chat, panel].map(call => call('deliver_rewrite', { id, reply })))
  assert.equal(deliveries.filter(r => r.isError).length, 1)
  const first = (await panel('panel_job', { id })).structuredContent
  assert.equal(first.result.answer, prompt)
  assert.deepEqual((await panel('panel_job', { id })).structuredContent, first)
  assert.equal((await chat('deliver_rewrite', { id, reply })).isError, true)
  assert.deepEqual(readdirSync(dir), [])
})

test('unknown ids and cancellation before or after delivery leave no answer', async t => {
  const { panel, chat, id, dir } = await fixture(t)
  await panel('panel_cancel', { id })
  for (const key of [id, 'a'.repeat(24)]) {
    assert.equal((await chat('rewrite_rules', { id: key })).isError, true)
    assert.equal((await chat('deliver_rewrite', { id: key, reply })).isError, true)
  }
  const next = (await panel('panel_rewrite', { prompt, by: 'chat', model: '', target: 'chatgpt', style: 'sharpen', skills: false })).structuredContent.id
  assert.ok(!(await chat('deliver_rewrite', { id: next, reply })).isError)
  await panel('panel_cancel', { id: next })
  assert.deepEqual(readdirSync(dir), [])
})

test('expiry blocks delivery and a restart cleans up abandoned answers only', async t => {
  const { panel, chat, home, id, dir } = await fixture(t)
  const request = join(dir, id + '.pending', 'request')
  const snapshot = readFileSync(request, 'utf8')
  assert.ok(!snapshot.includes(prompt))
  writeFileSync(request, JSON.stringify({ ...JSON.parse(snapshot), expires: 0 }))
  assert.equal((await chat('deliver_rewrite', { id, reply })).isError, true)
  assert.equal((await panel('panel_job', { id })).structuredContent.state, 'failed')
  const next = (await panel('panel_rewrite', { prompt, by: 'chat', model: '', target: 'chatgpt', style: 'sharpen', skills: false })).structuredContent.id
  assert.ok(!(await chat('deliver_rewrite', { id: next, reply })).isError)
  writeFileSync(join(dir, 'keep'), 'unrelated')
  utimesSync(join(dir, next + '.pending', 'request'), 1, 1)
  utimesSync(join(dir, next + '.pending', 'ready'), 1, 1)
  utimesSync(join(dir, 'keep'), 1, 1)
  await connect(t, home)
  assert.deepEqual(readdirSync(dir), ['keep'])
})

test('a credential-shaped chat reply is rejected before saving', async t => {
  const { chat, id, dir } = await fixture(t)
  assert.equal((await chat('deliver_rewrite', {id, reply:'sk-proj-' + 'a1'.repeat(15)})).isError, true)
  assert.deepEqual(readdirSync(join(dir,id+'.pending')), ['request'])
})
