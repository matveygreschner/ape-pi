// The Codex hook's own tests: node codex/check.ts. Not named .test.ts, as `claude plugin test` would pick it up and it is Node's.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { answer, readChat, rewrite } from './ape-pi.ts'
import { onDisk } from './examples.ts'

const ROUGH = 'fix the bug on the login page please'
const BETTER = 'Find out why the login page fails, fix the cause, and show me the check you ran.'
const row = (role: string, ...text: string[]) => JSON.stringify({ type: 'response_item', payload: { type: 'message', role, content: text.map(t => ({ type: 'input_text', text: t })) } })

const setUp = (meta: object = { source: 'vscode', thread_source: 'user' }, rows: string[] = []) => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  const transcript_path = join(dir, 'chat.jsonl')
  writeFileSync(transcript_path, [JSON.stringify({ type: 'session_meta', payload: { id: 's', ...meta } }), ...rows, ''].join('\n'))
  const asked: { typed: string; rows: readonly { role: string; text: string }[] }[] = []
  const ai = async (typed: string, rows: readonly { role: string; text: string }[]) => {
    asked.push({ typed, rows })

    return { final: BETTER, kind: 'task', goal: 'You want to log in.', saw: 'this chat', doubt: '', fired: [] }
  }
  const say = (prompt: string, use: unknown = ai) => answer({ prompt, session_id: 's-1', cwd: dir, transcript_path }, join(dir, 'data'), use as never) as Promise<Record<string, any> | undefined>

  return { dir, asked, say, held: () => (existsSync(join(dir, 'data/held')) ? readdirSync(join(dir, 'data/held')) : []) }
}
const given = (out?: Record<string, any>) => /<approved_prompt>\n([\s\S]*)\n<\/approved_prompt>/.exec(out?.hookSpecificOutput?.additionalContext ?? '')?.[1]

test('a rough prompt is held and the whole rewrite is shown', async () => {
  const t = setUp()
  const out = await t.say(ROUGH)
  assert.equal(out?.decision, 'block')
  for (const part of ['a task', 'You want to log in.', BETTER, '"send"', 'this chat']) assert.ok(out.reason.includes(part), part)
})

test('send delivers the rewrite, and only once', async () => {
  const t = setUp()
  await t.say(ROUGH)
  const out = await t.say('Send')
  assert.equal(given(out), BETTER)
  assert.equal(out?.decision, undefined)
  assert.deepEqual(t.held(), [])
  assert.equal(await t.say('send'), undefined)
})

test('send, but a change: the rewrite goes and the change is said to win', async () => {
  const t = setUp()
  await t.say(ROUGH)
  const out = await t.say('send, but leave the styles alone')
  assert.equal(given(out), BETTER)
  assert.match(out?.hookSpecificOutput.additionalContext, /the change they typed just now, which wins/)
  assert.equal(t.asked.length, 1)
})

test('original delivers what was typed, and discard sends nothing', async () => {
  const t = setUp()
  await t.say(ROUGH)
  assert.equal(given(await t.say('original')), ROUGH)
  await t.say(ROUGH)
  assert.match((await t.say('discard'))?.reason, /Nothing was sent/)
  assert.deepEqual(t.held(), [])
})

test('a new prompt takes the place of the held one', async () => {
  const t = setUp()
  await t.say(ROUGH)
  await t.say('add a dark mode to the settings page')
  assert.equal(t.asked.length, 2)
  // A short reply goes as typed and drops what was held, so a later "yes" to Codex is only a yes.
  assert.equal(await t.say('wait'), undefined)
  assert.equal(await t.say('yes'), undefined)
})

test('short replies, commands, $skills, @files and very long prompts go as typed', async () => {
  const t = setUp()
  for (const prompt of ['yes', 'do it', '/review the last commit for bugs', '!ls -la in this folder now', '$deploy the site to the test server', 'look at @src/app.ts and fix the bug', 'a b c d e f '.repeat(2000)]) assert.equal(await t.say(prompt), undefined, prompt.slice(0, 40))
  assert.equal(t.asked.length, 0)
})

test('a run with nobody there is never held', async () => {
  for (const meta of [{ source: 'exec' }, { source: 'mcp' }, { source: { subagent: 'review' } }, { source: 'vscode', thread_source: 'automation' }, {}]) {
    const t = setUp(meta)
    assert.equal(await t.say(ROUGH), undefined, JSON.stringify(meta))
    assert.equal(t.asked.length, 0)
  }
  assert.equal(await answer({ prompt: ROUGH, session_id: 's', cwd: '/', transcript_path: null }, mkdtempSync(join(tmpdir(), 'ape-pi-'))), undefined)
})

test('a failed rewrite never holds the prompt, and says why', async () => {
  const t = setUp()
  const out = await t.say(ROUGH, async () => {
    throw new Error('Codex stopped with exit code 1\nsecret second line')
  })
  assert.equal(out?.decision, undefined)
  assert.match(out?.systemMessage, /went as typed, as Codex stopped with exit code 1\.$/)
  assert.deepEqual(t.held(), [])
})

test('ape-pi off, on and the settings are kept, and an unknown word changes nothing', async () => {
  const t = setUp()
  assert.match((await t.say('ape-pi off'))?.reason, /Ape-PI is off/)
  assert.equal(await t.say(ROUGH), undefined)
  assert.match((await t.say('Ape-PI on'))?.reason, /is on/)
  assert.match((await t.say('ape-pi claude'))?.reason, /Claude, which gets your prompt only/)
  assert.match((await t.say('ape-pi tidy'))?.reason, /Claude.*Style: tidy/)
  assert.match((await t.say('ape-pi constructor'))?.reason, /Style: tidy/)
})

test('the chat leaves out what Codex wrote in the person\'s name, and takes an approved rewrite as theirs', () => {
  const t = setUp({ source: 'cli' }, [
    row('user', '# AGENTS.md instructions for /x', '<environment_context>\n</environment_context>'),
    row('developer', 'You are in plan mode'),
    row('user', 'send'),
    row('developer', `The person read this.\n\n<approved_prompt>\n${BETTER}\n</approved_prompt>`),
    row('assistant', 'Done.'),
    '{"half a line',
  ])
  const chat = readChat(join(t.dir, 'chat.jsonl'))
  assert.equal(chat?.source, 'cli')
  assert.deepEqual(chat?.rows, [{ role: 'user', text: 'send' }, { role: 'user', text: BETTER }, { role: 'assistant', text: 'Done.' }])
})

test('a prompt left in a chat nobody came back to is erased after a day', async () => {
  const t = setUp()
  await t.say(ROUGH)
  const old = join(t.dir, 'data/held/old.json')
  writeFileSync(old, '{}')
  utimesSync(old, 1, 1)
  await t.say('yes thanks')
  assert.equal(existsSync(old), false)
})

test('the session id cannot name a file elsewhere', async () => {
  const t = setUp()
  const data = join(t.dir, 'data')
  await answer({ prompt: ROUGH, session_id: '../../out', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }, data, (async () => ({ final: BETTER, kind: '', goal: '', saw: '', doubt: '', fired: [] })) as never)
  assert.deepEqual(readdirSync(join(data, 'held')), ['out.json'])
})

// The same recorded rewrites the Claude tests pin (check/examples.ts), read here from a chat file and a folder on disk.
for (const p of onDisk())
  for (const x of p.recorded)
    test(`example ${x.id}, recorded rewrite ${x.draw}: the checks say what they say in Claude Code`, async () => {
      let given = { isClaude: true, system: '', text: '' }
      const r = await rewrite(p.prompt, p.rows, p.cwd, {}, async (isClaude, system, text) => {
        given = { isClaude, system, text }

        return `Kind: ${x.kind}\nGoal: ${x.goal}\n\n${x.rewrite}`
      })
      assert.deepEqual(r.fired, x.fired)
      // No mend here: what is still flagged is said, and a stop nobody asked for is cut.
      assert.equal(Boolean(r.doubt), x.fired.some(id => ['added', 'lost', 'limit', 'renamed', 'count'].includes(id)))
      assert.equal(r.final === x.rewrite, !(x.fired as string[]).includes('ask'))
      assert.doesNotMatch(given.system, /Claude|Anthropic/)
      assert.ok(given.text.includes(p.prompt))
      assert.equal(given.text.includes('<project>'), Boolean(p.project))
      assert.equal(given.text.includes('<chat>'), Boolean(p.chat))
    })

test('Claude as the rewriter gets the typed prompt and nothing else', async () => {
  const p = onDisk().find(q => q.chat && q.project)
  assert.ok(p)
  let given = ''
  await rewrite(p.prompt, p.rows, p.cwd, { ai: 'claude' }, async (_, system, text) => {
    given = text
    assert.doesNotMatch(system, /<project>|<chat>/)

    return BETTER
  })
  assert.equal(given, p.prompt)
})

test('the hook runs as Codex runs it, and both manifests carry one version', () => {
  const root = join(import.meta.dirname, '..')
  const t = setUp()
  const command = JSON.parse(readFileSync(join(root, 'codex/hooks.json'), 'utf8')).hooks.UserPromptSubmit[0].hooks[0].command
  const out = execFileSync('sh', ['-c', command], { env: { ...process.env, PLUGIN_ROOT: root, PLUGIN_DATA: join(t.dir, 'data') }, input: JSON.stringify({ prompt: 'ape-pi', session_id: 's', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }), encoding: 'utf8' })
  assert.match(JSON.parse(out).reason, /Ape-PI is on/)
  const version = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8')).version
  assert.equal(version('.codex-plugin/plugin.json'), version('.claude-plugin/plugin.json'))
})
