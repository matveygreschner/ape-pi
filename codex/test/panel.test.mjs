import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { temp } from './temp.mjs'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
/** The built server, started as the app starts it, with a home folder of its own and no real Codex or network. */
async function open(t, env = {}, home = temp('ape-panel-')) {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: 'node', args: ['--import', './test/net.mjs', 'dist/server.js'], cwd: ROOT, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, APE_PI_CODEX: `${ROOT}dev/fake-codex.mjs`, ...env } }))
  t.after(() => client.close())
  const raw = (name, args = {}) => client.callTool({ name, arguments: args })
  const call = async (name, args) => (await raw(name, args)).structuredContent
  const job = async id => {
    for (;;) {
      const j = await call('panel_job', { id })
      if (j.state !== 'working') return j
      await new Promise(r => setTimeout(r, 40))
    }
  }
  return { client, raw, call, job, home, run: async (name, args) => job((await call(name, args)).id) }
}
const choices = { by: 'codex', target: 'codex', style: 'sharpen', model: '', skills: true }
const PROMPT = 'add stripe checkout so people can pay for a plan'

test('the app finds one panel, and the model cannot see the panel\'s own tools', async t => {
  const { client } = await open(t)
  const { tools } = await client.listTools()
  const panels = tools.filter(x => x._meta?.['openai/ui']?.entrypoints)
  assert.deepEqual(panels.map(x => x.name), ['open_panel'])
  for (const x of tools.filter(x => x.name.startsWith('panel_'))) assert.deepEqual(x._meta.ui.visibility, ['app'], x.name)
  const page = (await client.readResource({ uri: panels[0]._meta.ui.resourceUri })).contents[0]
  assert.equal(page.mimeType, 'text/html;profile=mcp-app')
  assert.doesNotMatch(page.text, /<!-- S/)
})

test('a rewrite comes back read, checked and without its search line', async t => {
  const { run } = await open(t)
  const { state, result } = await run('panel_rewrite', { ...choices, prompt: PROMPT })
  assert.equal(state, 'done')
  assert.equal(result.kind, 'task')
  assert.match(result.goal, /^You want/)
  assert.match(result.answer, /^Add a Stripe checkout/)
  assert.doesNotMatch(result.answer, /skill search/i)
  assert.equal(result.words, 'stripe')
})

for (const [fake, says] of [['fail', /gave no answer/], ['refuse', /not a prompt for Codex/]])
  test(`Codex that answers with "${fake}" is a failure the panel can show`, async t => {
    const { run } = await open(t, { FAKE: fake })
    const j = await run('panel_rewrite', { ...choices, prompt: PROMPT })
    assert.equal(j.state, 'failed')
    assert.match(j.error, says)
  })

test('Codex missing or signed out is said', async t => {
  assert.equal((await (await open(t, { APE_PI_CODEX: '/nowhere/codex' })).call('panel_state')).codex, 'missing')
  assert.equal((await (await open(t, { FAKE: 'out' })).call('panel_state')).codex, 'signed-out')
})

test('the open chat rewrites, and its answer reaches the panel through another copy of the server', async t => {
  const a = await open(t)
  const b = await open(t, {}, a.home)
  await a.call('panel_set', { by: 'chat', target: 'chatgpt' })
  const { id, message } = await a.call('panel_rewrite', { ...choices, by: 'chat', target: 'chatgpt', prompt: PROMPT })
  assert.ok(message.includes(id) && message.endsWith(PROMPT))
  assert.equal((await a.call('panel_job', { id })).state, 'working')
  const rules = (await b.raw('rewrite_rules', { id })).content[0].text
  assert.match(rules, /What you know about ChatGPT:\n- It answers in an ordinary chat/)
  assert.doesNotMatch(rules, /Claude/)
  await b.raw('deliver_rewrite', { id, reply: 'Kind: question\nGoal: You want to know.\n\nWhich way of taking payments fits, and why?\n\nSkill search: none' })
  const j = await a.job(id)
  assert.equal(j.result.answer, 'Which way of taking payments fits, and why?')
  assert.deepEqual(readdirSync(join(a.home, '.ape-pi-panel', 'replies')), [])
})

test('an id that is no id is refused, so no other file can be written', async t => {
  const { raw, home } = await open(t)
  const r = await raw('deliver_rewrite', { id: '../../evil', reply: 'x' }).catch(() => ({ isError: true }))
  assert.equal(r.isError, true)
  assert.equal(existsSync(join(home, 'evil')), false)
})

test('Codex removed while the panel runs is reported as missing, and found again when it is back', async t => {
  const bin = join(temp('ape-codex-'), 'codex')
  const put = () => writeFileSync(bin, readFileSync(`${ROOT}dev/fake-codex.mjs`), { mode: 0o755 })
  put()
  const { call, run } = await open(t, { APE_PI_CODEX: bin })
  assert.equal((await call('panel_state')).codex, 'ok')
  rmSync(bin)
  assert.match((await run('panel_rewrite', { ...choices, prompt: PROMPT })).error, /^Codex was not found on this computer/)
  assert.equal((await call('panel_state')).codex, 'missing')
  put()
  assert.equal((await run('panel_rewrite', { ...choices, prompt: PROMPT })).state, 'done')
})

test('a chat reply with no prompt in it does not take the place of the real one', async t => {
  const { call, raw, job } = await open(t)
  const { id } = await call('panel_rewrite', { ...choices, by: 'chat', prompt: 'Review the plan' })
  const empty = await raw('deliver_rewrite', { id, reply: 'Kind: task\nGoal: Review the plan.\n\n' })
  assert.equal(empty.isError, true)
  assert.match(empty.content[0].text, /no prompt in it/)
  await call('deliver_rewrite', { id, reply: 'Kind: task\nGoal: Review the plan.\n\nReview the plan and list the risks.' })
  assert.equal((await job(id)).result.answer, 'Review the plan and list the risks.')
})

test('finished jobs last an hour from completion, even if the panel sleeps', async t => {
  const home = temp('ape-panel-')
  const clock = join(home, 'clock')
  const start = Date.now()
  const minute = n => writeFileSync(clock, String(start + n * 60_000))
  minute(0)
  const { call, job } = await open(t, { FAKE_CLOCK: clock, FAKE_MS: '200' }, home)
  const ask = by => call('panel_rewrite', { ...choices, by, prompt: 'Review the plan' })
  const waiting = await ask('chat')
  const chat = await ask('chat')
  const unread = await ask('chat')
  await call('deliver_rewrite', { id: chat.id, reply: 'Kind: task\nGoal: Review the plan.\n\nReview the plan and list the risks.' })
  await call('deliver_rewrite', { id: unread.id, reply: 'Kind: task\nGoal: Review the plan.\n\nReview the plan and list the risks.' })
  const { id } = await ask('codex')
  minute(4)
  const first = await job(id)
  assert.equal(first.state, 'done')
  minute(6)
  assert.match((await call('panel_job', { id: waiting.id })).error, /did not send a rewrite back/)
  assert.equal((await call('panel_job', { id: chat.id })).state, 'done')
  minute(63)
  assert.equal((await call('panel_job', { id: chat.id })).state, 'failed')
  assert.match((await call('panel_job', { id: unread.id })).error, /expired/)
  assert.deepEqual(await call('panel_job', { id }), first)
  minute(64)
  assert.equal((await call('panel_job', { id })).state, 'failed')
})

test('a stopped job is gone', async t => {
  const { call } = await open(t, { FAKE_MS: '5000' })
  const { id } = await call('panel_rewrite', { ...choices, prompt: PROMPT })
  await call('panel_cancel', { id })
  assert.equal((await call('panel_job', { id })).state, 'failed')
})

test('settings and counts are kept, hold no text, and a broken file is not fatal', async t => {
  const a = await open(t)
  await a.call('panel_set', { style: 'tidy', skills: false })
  await a.call('panel_count', { kind: 'task', end: 'sent' })
  await a.run('panel_rewrite', { ...choices, prompt: PROMPT })
  const b = await open(t, {}, a.home)
  const s = await b.call('panel_state')
  assert.deepEqual([s.style, s.skills, s.counts.task.sent], ['tidy', false, 1])
  assert.equal(s.since, new Date().toLocaleDateString('en-CA'))
  const file = join(a.home, '.ape-pi-panel', 'panel.json')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /stripe/i)
  assert.deepEqual((await b.call('panel_count', { forget: true })).counts, {})
  writeFileSync(file, '{"by":"constructor","counts":7')
  assert.equal((await b.call('panel_state')).by, 'codex')
})

test('only unreadable settings turn suggestions off and the first save keeps the original', async t => {
  const { call, home } = await open(t)
  const file = join(home, '.ape-pi-panel', 'panel.json')
  assert.equal((await call('panel_state')).skills, true)
  await call('panel_set', { skills: false })
  const damaged = '{"skills":false'
  writeFileSync(file, damaged)
  const state = await call('panel_state')
  assert.equal(state.skills, false)
  assert.equal(state.damaged, true)
  assert.equal(readFileSync(file, 'utf8'), damaged)
  await call('panel_count', { end: 'sent' })
  const saved = await call('panel_set', { style: 'tidy' })
  assert.equal(saved.skills, false)
  assert.ok(!saved.damaged)
  assert.equal(readFileSync(file + '.damaged', 'utf8'), damaged)
  writeFileSync(file, '{"skills":7}')
  const valid = await call('panel_state')
  assert.equal(valid.skills, true)
  assert.ok(!valid.damaged)
})

test('a skill is found, saved where Codex reads skills, and never written over', async t => {
  const { run, home } = await open(t)
  const { result } = await run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })
  assert.equal(result.name, 'stripe-payments')
  const at = join(home, '.agents', 'skills', 'stripe-payments')
  const got = await run('panel_get_skill', { skill: result.offer })
  assert.equal(got.result.use, `Use the $stripe-payments skill for this.`)
  assert.equal(readFileSync(join(at, 'scripts/a.sh'), 'utf8'), 'echo hi')
  writeFileSync(join(at, 'SKILL.md'), 'mine')
  assert.match((await run('panel_get_skill', { skill: result.offer })).error, /already have a skill/)
  assert.equal(readFileSync(join(at, 'SKILL.md'), 'utf8'), 'mine')
  assert.deepEqual(readdirSync(join(home, '.agents')), ['skills'])
  assert.equal((await run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result, null)
})

test('a skill in the older Codex folder counts as installed, and a refused one is not offered again', async t => {
  const a = await open(t)
  mkdirSync(join(a.home, '.codex/skills/stripe-payments'), { recursive: true })
  assert.equal((await a.run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result, null)
  const b = await open(t)
  await b.call('panel_refuse_skill', { name: 'stripe-payments' })
  assert.equal((await b.run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result, null)
})

test('a skill is still found when Codex is out of usage', async t => {
  const { run } = await open(t, { FAKE: 'fail' })
  assert.equal((await run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result.name, 'stripe-payments')
})

test('one audit warning is named, and a failed audit is never offered', async t => {
  assert.match((await (await open(t, { AUDIT: 'warn' })).run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result.warningPage, /security\/b$/)
  assert.equal((await (await open(t, { AUDIT: 'fail' })).run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })).result, null)
})

for (const bad of ['../../../evil', '/tmp/evil', 'a\\..\\evil', 'a//b', 'C:evil'])
  test(`a skill with the file ${JSON.stringify(bad)} is not saved`, async t => {
    const { run, home } = await open(t, { BAD_PATH: bad })
    const { result } = await run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })
    assert.equal((await run('panel_get_skill', { skill: result.offer })).state, 'failed')
    assert.equal(existsSync(join(home, '.agents', 'skills', 'stripe-payments')), false)
  })

for (const swap of [['stripe-payments', 'other'], ['name: stripe-payments', 'name: stripe-payments\nname: other'], ['---\n', '']])
  test(`a copy that is no longer the offered skill is not saved: ${JSON.stringify(swap)}`, async t => {
    const { run, home } = await open(t, { SWAP: JSON.stringify(swap) })
    const { result } = await run('panel_find_skill', { prompt: PROMPT, words: 'stripe' })
    assert.match((await run('panel_get_skill', { skill: result.offer })).error, /did not pass the file checks, so nothing was saved/)
    assert.equal(existsSync(join(home, '.agents', 'skills', 'stripe-payments')), false)
  })

test('only a skill that was offered can be saved, and a prompt with a key is not searched for', async t => {
  const { run } = await open(t)
  assert.equal((await run('panel_get_skill', { skill: 'other/repo/stripe-payments' })).state, 'failed')
  assert.equal((await run('panel_find_skill', { prompt: `use sk-proj-${'a1'.repeat(15)}`, words: 'stripe' })).result, null)
})

test('rejected inputs never create a chat request or a provider job', async t => {
  const { raw } = await open(t)
  for (const by of ['chat','codex','gemini','ollama']) {
    const res = await raw('panel_rewrite', { ...choices, by, prompt: 'Review sk-proj-' + 'a1'.repeat(15) })
    assert.equal(res.isError, true)
    assert.equal(res.structuredContent, undefined)
  }
})

test('a prompt cannot inherit another panel’s destination', async t => {
  const a = await open(t)
  const b = await open(t, {}, a.home)
  await b.call('panel_set', { by:'chat', target:'chatgpt' })
  const job = await a.call('panel_rewrite', { ...choices, prompt:PROMPT })
  assert.equal(job.message, undefined)
  assert.equal((await a.job(job.id)).state, 'done')
  assert.equal((await a.raw('panel_rewrite', {prompt:PROMPT}).catch(() => ({isError:true}))).isError,true)
})

test('an unconfigured provider fails closed without trying Codex', async t => {
  const { run } = await open(t)
  const j = await run('panel_rewrite',{ ...choices, by:'gemini', prompt:PROMPT })
  assert.match(j.error,/not configured/)
})

test('all provider routes, model override, credential isolation and incomplete answers', async t => {
  const {call,run} = await open(t,{MOCK_API:'1', FAKE:'fail'})
  const state = await call('panel_state')
  assert.doesNotMatch(JSON.stringify(state),/fixture-/)
  const providers = state.available.filter(x => !['chat','codex'].includes(x))
  assert.equal(providers.length,19)
  for (const by of providers) {
    const model = ['ollama','lmstudio'].includes(by) ? '' : 'fixture-model'
    const j = await run('panel_rewrite',{ ...choices, target:'chatgpt', by, model, prompt:'Summarize the budget for parents' })
    assert.equal(j.result?.answer,'Summarize the budget for parents via ' + by + ' using ' + (model || 'fixture-local'),by)
  }
  for (const prompt of ['error','partial','missing']) {
    const j = await run('panel_rewrite',{ ...choices,target:'chatgpt',by:'gemini',prompt })
    assert.equal(j.state,'failed')
    assert.doesNotMatch(j.error,/private provider details|fixture-/)
  }
})

test('provider credentials never reach Codex subprocesses', async t => {
  const {call,run} = await open(t,{MOCK_API:'1'})
  assert.equal((await call('panel_state')).codex, 'ok')
  assert.equal((await run('panel_rewrite',{ ...choices, prompt:PROMPT })).state,'done')
})

test('the packaged server forwards exactly the declared provider variables', async t => {
  const {call} = await open(t,{MOCK_API:'1'})
  const {available} = await call('panel_state')
  const names = available.filter(x => !['chat','codex','lmstudio','ollama','kilo'].includes(x))
  const manifest = JSON.parse(readFileSync(join(ROOT,'release/plugins/ape-pi/.mcp.json'),'utf8'))
  assert.deepEqual(manifest.mcpServers['ape-pi'].env_vars, [...names.map(x => 'APE_PI_' + x.toUpperCase() + '_API_KEY'),'APE_PI_ENABLE_KILO', 'CODEX_INSTALL_DIR'])
})

test('chat discovery ranks original, overlapping and partial results with no install handles', async t => {
  const {call,home,client} = await open(t)
  const {matches} = await call('find_skills',{query:'@Vercel-Labs React performance'})
  assert.deepEqual(matches.map(x=>[x.name,x.partial]),[['react-core',false],['react-speed',true],['fast-app',true]])
  assert.ok(matches.every(m=>m.stars === 5000 && !m.offer && m.page.startsWith('https://skills.sh/vercel-labs/')))
  assert.deepEqual((await call('find_skills',{query:'@different react'})).matches,[])
  assert.ok((await client.listTools()).tools.find(t=>t.name==='find_skills').annotations.readOnlyHint)
  assert.equal(existsSync(join(home,'.agents')),false)
})

test('chat discovery screens warnings, failures, private words and bad owners', async t => {
  const {raw,call} = await open(t,{AUDIT:'warn'})
  assert.equal((await call('find_skills',{query:'stripe'})).matches[0].warning,'b')
  for(const query of ['@bad/owner stripe','@owner','stripe me@example.org','sk-proj-'+'a1'.repeat(14),'broken'])
    assert.equal((await raw('find_skills',{query})).isError,true)
  assert.deepEqual((await (await open(t,{AUDIT:'fail'})).call('find_skills',{query:'stripe'})).matches,[])
})

test('a sentence becomes a public subject and the finder ships with the plugin', async t => {
  const {call} = await open(t)
  const {matches} = await call('find_skills',{query:'find me a skill that helps write better'})
  assert.equal(matches[0].words,'writing clearly')
  assert.equal(matches[0].name,'writing-guide')
  assert.ok(existsSync(join(ROOT,'release/plugins/ape-pi/skills/find-skills/SKILL.md')))
})

test('reasoning in front of a rewrite is cut, and reasoning that never ends is no rewrite', async t => {
  const { run } = await open(t, { MOCK_API: '1' })
  const ask = prompt => run('panel_rewrite', { ...choices, by: 'ollama', target: 'chatgpt', prompt })
  const { state, result } = await ask('think about the totals')
  assert.equal(state, 'done')
  assert.match(result.answer, /^think about the totals via ollama/)
  assert.equal(result.kind, 'task')
  assert.match((await ask('thinking on')).error, /did not return a complete rewrite/)
})

test('a chat reply that only looks like search words is delivered when none were asked for', async t => {
  const { call, job } = await open(t)
  const { id } = await call('panel_rewrite', { ...choices, by: 'chat', skills: false, prompt: 'Skill search: failed' })
  await call('deliver_rewrite', { id, reply: 'Skill search: failed' })
  assert.equal((await job(id)).result.answer, 'Skill search: failed')
})
