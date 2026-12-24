// The Codex hook's own tests: node codex/check.ts. Not named .test.ts, as `claude plugin test` would pick it up and it is Node's.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { answer, chatOnScreen, improve, openRow, readChat, recentChats, rewrite, rowChannel, rowVersion, startRow } from './ape-pi.ts'
import { onDisk } from './examples.ts'

const ROUGH = 'fix the bug on the login page please'
const BETTER = 'Find out why the login page fails, fix the cause, and show me the check you ran.'
const row = (role: string, ...text: string[]) => JSON.stringify({ type: 'response_item', payload: { type: 'message', role, content: text.map(t => ({ type: 'input_text', text: t })) } })

const setUp = (meta: object = { source: 'vscode', thread_source: 'user' }, rows: string[] = []) => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  const transcript_path = join(dir, 'chat.jsonl')
  writeFileSync(transcript_path, [JSON.stringify({ type: 'session_meta', payload: { id: 's', ...meta } }), ...rows, ''].join('\n'))
  let closed = 0
  const asked: { typed: string; rows: readonly { role: string; text: string }[] }[] = []
  const ai = async (typed: string, rows: readonly { role: string; text: string }[]) => {
    asked.push({ typed, rows })

    return { final: BETTER, kind: 'task', goal: 'You want to log in.', saw: 'this chat', doubt: '', fired: [] }
  }
  // The typed way, unless a test presses buttons: no test may open a real window.
  const say = (prompt: string, use: unknown = ai, ...pressed: { choice: string; text: string }[]) => answer({ prompt, session_id: 's-1', cwd: dir, transcript_path }, join(dir, 'data'), use as never, async () => (pressed.length > 0 ? { working: () => new Promise(() => undefined), ready: async () => pressed.shift(), close: () => void (closed += 1) } : undefined)) as Promise<Record<string, any> | undefined>

  return { dir, asked, say, closed: () => closed, held: () => (existsSync(join(dir, 'data/held')) ? readdirSync(join(dir, 'data/held')) : []) }
}
const given = (out?: Record<string, any>) => /<approved_prompt>\n([\s\S]*)\n<\/approved_prompt>/.exec(out?.hookSpecificOutput?.additionalContext ?? '')?.[1]

test('the row: send gives the text as edited, original goes as typed, discard and an emptied box send nothing', async () => {
  const t = setUp()
  assert.equal(given(await t.say(ROUGH, undefined, { choice: 'send', text: `${BETTER} Use tabs.\n` })), `${BETTER} Use tabs.`)
  assert.equal(await t.say(ROUGH, undefined, { choice: 'original', text: BETTER }), undefined)
  for (const pressed of [{ choice: 'discard', text: BETTER }, { choice: 'send', text: ' ' }]) assert.match((await t.say(ROUGH, undefined, pressed))?.reason, /Nothing was sent/)
  assert.deepEqual(t.held(), [])
})

test('the row: push further asks again, bolder, and cancel drops the prompt while the rewrite is made', async () => {
  const t = setUp()
  const pushes: unknown[] = []
  const ai = async (...args: unknown[]) => (pushes.push(args[4]), { final: `${BETTER} ${pushes.length}`, kind: 'task', goal: '', saw: '', doubt: '', fired: [] })
  assert.equal(given(await t.say(ROUGH, ai, { choice: 'push', text: '' }, { choice: 'send', text: 'the bolder one' })), 'the bolder one')
  assert.deepEqual(pushes, [false, true])
  assert.equal(t.closed(), 1)
  const out = await answer({ prompt: ROUGH, session_id: 's', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }, join(t.dir, 'data'), () => new Promise(() => undefined), async () => ({ working: async () => ({ choice: 'discard', text: '' }), ready: async () => undefined, close: () => undefined }))
  assert.match((out as { reason: string }).reason, /Nothing was sent/)
})

test('the row: a push that fails keeps the rewrite, and a push starts from what was edited', async () => {
  const t = setUp()
  const sources: string[] = []
  const shown: string[] = []
  const ai = (async (source: string) => {
    sources.push(source)
    if (sources.length > 1) throw new Error('timed out')

    return { final: BETTER, kind: 'task', goal: '', saw: '', doubt: '', fired: [] }
  }) as never
  const presses = [{ choice: 'push', text: 'y'.repeat(30_000) }, { choice: 'push', text: 'my own edit' }, { choice: 'send', text: 'x'.repeat(30_000) }, { choice: 'send', text: 'short enough' }]
  const out = await answer({ prompt: ROUGH, session_id: 's', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }, join(t.dir, 'data'), ai, async () => ({
    working: () => new Promise(() => undefined),
    ready: async (_: string, r: { final: string }, warning = '') => (shown.push(`${warning}|${r.final.slice(0, 20)}`), presses.shift()),
    close: () => undefined,
  }) as never)
  assert.deepEqual(sources, [ROUGH, 'my own edit'])
  assert.match(shown[1] ?? '', /^That is too long to send: 30000/)
  assert.match(shown[2] ?? '', /^Pushing further failed.*\|my own edit$/)
  assert.match(shown[3] ?? '', /^That is too long to send: 30000/)
  assert.equal(given(out as never), 'short enough')
})

test('yes does not send a rewrite that was held for more than a day', async () => {
  const t = setUp()
  await t.say(ROUGH)
  const file = join(t.dir, 'data/held/s-1.json')
  utimesSync(file, 1, 1)
  assert.equal(await t.say('yes'), undefined)
})

/** The row's own box with a made-up screen: `seen` is what each look finds, the last one again and again. */
const improving = () => {
  const t = setUp()
  const data = join(t.dir, 'data')
  const copied: string[] = []
  const sent: string[][] = []
  const opened: string[] = []
  const shown: string[] = []
  const chats: number[] = []
  const folders: string[] = []
  const sources: string[] = []
  mkdirSync(data, { recursive: true })
  const go = async (seen: (string | undefined)[], presses: { choice: string; text: string; windows?: number; to?: string }[], o: { windows?: number; isRefused?: boolean; isSlow?: boolean; final?: string; offAtPress?: boolean; typed?: string } = {}) => {
    writeFileSync(join(data, 'rough.json'), JSON.stringify({ typed: o.typed ?? ROUGH, windows: o.windows ?? 1 }))
    let where = ''
    const look = async () => {
      const session = seen.length > 1 ? seen.shift() : seen[0]

      return session ? { session, name: `Chat ${session}` } : undefined
    }
    await improve(data, (async (source: string, rows: unknown[], cwd: string) => (sources.push(source), folders.push(cwd), chats.push(rows.length), { final: o.final ?? BETTER, kind: 'task', goal: '', saw: '', doubt: '', fired: [] })) as never, {
      waitMs: 0,
      onScreen: look,
      copy: async said => void copied.push(said),
      openUrl: async url => void opened.push(url),
      chats: () => [{ session: 'A', name: 'Chat A' }, { session: 'C', name: 'Chat C' }],
      queue: async (session, said) => {
        if (o.isRefused) throw new Error('no')
        if (o.isSlow) throw Object.assign(new Error('stopped'), { killed: true })
        sent.push([session, said])
      },
      open: (async (_: string, _session: string, to: string) => ((where = to), { working: () => new Promise(() => undefined), ready: async (_typed: string, _r: object, warning = '') => (shown.push(`${where}|${warning}`), o.offAtPress && writeFileSync(join(data, 'settings.json'), '{"isOff":true}'), { windows: 1, ...presses.shift()! }), aim: (to: string) => void (where = to), close: () => undefined })) as never,
    })
  }

  return { t, data, copied, sent, opened, shown, chats, folders, sources, go, told: () => JSON.parse(readFileSync(join(data, 'note.json'), 'utf8')).text }
}

test("the row's own box: the rewrite goes to the chat on screen and passes the hook", async () => {
  const { t, data, copied, sent, shown, go, told } = improving()
  await go(['A'], [{ choice: 'send', text: BETTER }])
  assert.deepEqual([sent, copied, shown], [[['A', BETTER]], [], ['Chat A|']])
  assert.match(told(), /^Handed to "Chat A"\./)
  // It passes in the chat it was sent to, once, and nowhere else.
  const again = async () => ({ final: 'again', kind: '', goal: '', saw: '', doubt: '', fired: [] })
  assert.match((await t.say(BETTER, again))?.reason, /Answer "send"/)
  const inA = () => answer({ prompt: BETTER, session_id: 'A', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }, data, again as never, async () => undefined)
  assert.equal(await inA(), undefined)
  assert.match((await inA() as { reason: string }).reason, /Answer "send"/)
  await go(['A'], [{ choice: 'discard', text: BETTER }])
  assert.equal(sent.length, 1)
})

test("the row's own box: after a switch nothing is sent until the new chat was shown and Send pressed again", async () => {
  const { sent, copied, shown, go } = improving()
  await go(['A', 'A', 'B'], [{ choice: 'send', text: BETTER }, { choice: 'discard', text: '' }])
  assert.deepEqual([sent, copied], [[], []])
  assert.match(shown[1] ?? '', /^Chat B\|Not sent: the chat on screen is now "Chat B"\. This was written for "Chat A"/)
  await go(['A', 'A', 'B'], [{ choice: 'original', text: '' }, { choice: 'send', text: BETTER }])
  assert.deepEqual(sent, [['B', BETTER]])
})

test("the row's own box: a chat that is not certain gets nothing, and the text is copied", async () => {
  const { t, data, sent, copied, shown, go, told } = improving()
  // A new chat, a switch under way, two windows at the start, a second window opened before Send.
  await go([undefined], [{ choice: 'copy', text: `${BETTER}\n\nOne more line.` }])
  await go(['A', 'B'], [{ choice: 'copy', text: BETTER }])
  await go(['A'], [{ choice: 'copy', text: BETTER }], { windows: 2 })
  assert.deepEqual(shown, ['|', '|', '|'])
  await go(['A'], [{ choice: 'send', text: BETTER, windows: 2 }, { choice: 'copy', text: BETTER }])
  assert.match(shown.at(-1) ?? '', /^\|Not sent: Ape-PI cannot tell/)
  // A prompt that needed no rewrite is shown too, and still goes with one press.
  await go(['A'], [{ choice: 'send', text: ROUGH }], { final: ROUGH })
  assert.match(shown.at(-1) ?? '', /^Chat A\|Nothing to improve/)
  assert.deepEqual(sent.splice(0), [['A', ROUGH]])
  await go(['A'], [{ choice: 'send', text: BETTER }], { isRefused: true })
  assert.match(told(), /did not take it, so it is copied/)
  assert.deepEqual([sent, copied.length], [[], 5])
  // Only the copied text itself passes the hook, whatever the chat box did to its line ends, and only once.
  await go([undefined], [{ choice: 'copy', text: `${BETTER}\n\nOne more line.` }])
  for (const name of readdirSync(join(data, 'approved'))) assert.ok(!readFileSync(join(data, 'approved', name), 'utf8').includes('login'))
  assert.match((await t.say(`${BETTER} One more line.`))?.reason, /Answer "send"/)
  t.asked.length = 0
  assert.equal(await t.say(`${BETTER}\r\n\r\nOne more line.\n`), undefined)
  assert.equal(t.asked.length, 0)
  assert.match((await t.say(`${BETTER}\n\nOne more line.`, async () => ({ final: 'again', kind: '', goal: '', saw: '', doubt: '', fired: [] })))?.reason, /Answer "send"/)
})

test("the row's own box: with no chat that is certain, a new chat gets it unsent, or the chat that is picked gets it", async () => {
  const { t, sent, copied, opened, shown, go, told } = improving()
  await go([undefined], [{ choice: 'new', text: `${BETTER} 50% & more?` }])
  assert.deepEqual([sent, copied, opened.splice(0)], [[], [], [`codex://threads/new?prompt=${encodeURIComponent(`${BETTER} 50% & more?`)}`]])
  assert.match(told(), /Press Enter there/)
  // It passes the hook when Enter is pressed, wherever that new chat's id comes from.
  assert.equal(await t.say(`${BETTER} 50% & more?`), undefined)
  // Picking only names the chat. Send sends, also with two windows, and edits are kept.
  await go(['A'], [{ choice: 'aim', text: 'my edit', to: 'C', windows: 2 }, { choice: 'discard', text: '' }], { windows: 2 })
  assert.deepEqual([shown.at(-1), sent, opened], ['Chat C|This goes to "Chat C" when you press Send.', [], []])
  await go(['A'], [{ choice: 'aim', text: 'my edit', to: 'C', windows: 2 }, { choice: 'send', text: 'my edit', windows: 2 }], { windows: 2 })
  assert.deepEqual([sent, opened, copied], [[['C', 'my edit']], ['codex://threads/C'], []])
  await go(['A'], [{ choice: 'aim', text: '', to: 'gone' }, { choice: 'discard', text: '' }])
  assert.equal(shown.at(-1), 'Chat A|That chat was not found.')
})

test("the row's own box: a Codex that does not answer may have the text, so nothing says to paste it unseen", async () => {
  const { sent, copied, go, told } = improving()
  await go(['A'], [{ choice: 'send', text: BETTER }], { isSlow: true })
  assert.deepEqual([sent, copied], [[], [BETTER]])
  assert.match(told(), /may have it\. Look in "Chat A" first/)
})

test("the row's own box: a rewrite nobody settled goes back in the box, with its edits", async () => {
  const { data, sent, copied, go, told } = improving()
  await go(['A'], [{ choice: 'kept', text: 'my edit' }])
  assert.deepEqual([sent, copied], [[], []])
  assert.equal(JSON.parse(readFileSync(join(data, 'draft.json'), 'utf8')).text, 'my edit')
  assert.match(told(), /back in this box/)
  await go(['A'], [{ choice: 'kept', text: 'x'.repeat(30_000) }])
  assert.equal(JSON.parse(readFileSync(join(data, 'draft.json'), 'utf8')).text.length, 30_000)
})

test("the row's own box: pushed further for another chat, it is written without the first one", async t => {
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  mkdirSync(join(home, 'sessions'))
  writeFileSync(join(home, 'sessions/A.jsonl'), [JSON.stringify({ type: 'session_meta', payload: { source: 'vscode' } }), row('user', 'a secret of this chat')].join('\n'))
  const before = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  t.after(() => (before === undefined ? delete process.env.CODEX_HOME : (process.env.CODEX_HOME = before)))
  const { chats, go } = improving()
  await go(['A'], [{ choice: 'push', text: '' }, { choice: 'discard', text: '' }])
  await go(['A'], [{ choice: 'aim', text: BETTER, to: 'C' }, { choice: 'push', text: '' }, { choice: 'discard', text: '' }])
  await go(['A', 'A', 'B'], [{ choice: 'send', text: BETTER }, { choice: 'push', text: '' }, { choice: 'discard', text: '' }])
  assert.deepEqual(chats, [1, 1, 1, 0, 1, 0])
})

test('"ape-pi off" ends what was held, and of two answers at once only one gets it', async () => {
  const t = setUp()
  await t.say(ROUGH)
  await t.say('ape-pi off')
  expectEnded(await t.say('yes'))
  assert.equal(await t.say('yes'), undefined)
  // Off by the row's own menu, which only writes the setting.
  await t.say('ape-pi on')
  await t.say(ROUGH)
  writeFileSync(join(t.dir, 'data/settings.json'), '{"isOff":true}')
  expectEnded(await t.say('yes'))
  assert.equal(await t.say('yes'), undefined)
  await t.say('ape-pi on')
  await t.say(ROUGH)
  assert.equal((await Promise.all([t.say('yes'), t.say('yes')])).filter(Boolean).length, 1)
  assert.deepEqual(t.held(), [])
})

test('the list of chats: the last used first, by name, without runs that have nobody at them', () => {
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  mkdirSync(join(home, 'sessions/2026'), { recursive: true })
  const ids = [1, 2, 3, 4].map(n => `01a290d8-8c60-7341-81e7-84fa3fba096${n}`)
  ids.forEach((id, i) => {
    const file = join(home, 'sessions/2026', `rollout-${id}.jsonl`)
    writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { source: i === 2 ? 'exec' : 'vscode' } }))
    utimesSync(file, 1000 + i, 1000 + i)
  })
  writeFileSync(join(home, 'session_index.jsonl'), ids.map((id, i) => JSON.stringify({ id, thread_name: i === 3 ? 'Pantry' : i === 0 ? 'Pantry' : 'Shelf' })).join('\n'))
  const index = join(home, 'session_index.jsonl')
  const valid = readFileSync(index, 'utf8')
  writeFileSync(index, '{"incomplete":\n' + valid)
  const list = recentChats(home)
  assert.deepEqual(list.map(c => c.session), [ids[3], ids[1], ids[0]])
  assert.match(list[2]?.name ?? '', /^Pantry \(.+\)$/)
  assert.deepEqual(recentChats(join(home, 'none')), [])
})

test("the chat on screen is read from Codex's own note, and nothing is guessed from another kind of page", async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  const id = '01a290d8-8c60-7341-81e7-84fa3fba0964'
  assert.equal(await chatOnScreen(home), undefined)
  const db = new DatabaseSync(join(home, '.codex-global-state.sqlite'))
  db.exec('create table settings (scope text, key text, value text)')
  writeFileSync(join(home, 'session_index.jsonl'), [`{"id":"${id}","thread_name":"Old name"}`, `{"id":"${id}","thread_name":"Pantry"}`, ''].join('\n'))
  const put = (...routes: (string | object)[]) => {
    db.exec('delete from settings')
    for (const route of routes) db.prepare("insert into settings values ('s', 'desktop-last-route-v1', ?)").run(JSON.stringify(route))
  }
  put(`/local/${id}`)
  assert.deepEqual(await chatOnScreen(home), { session: id, name: 'Pantry' })
  // How Codex writes it after a click in the sidebar.
  put({ route: `/local/${id}`, row: { sidebarThreadLocationId: 'chats' } })
  assert.deepEqual(await chatOnScreen(home), { session: id, name: 'Pantry' })
  for (const routes of [[], ['/dot'], [{ route: '/dot' }], [{}], [`/remote/${id}`], [`/local/${id}`, '/local/01a290b6-786f-72a0-827b-a0a9d25d4b08']]) {
    put(...routes)
    assert.equal(await chatOnScreen(home), undefined)
  }
  // Its id in another chat's name is not its own line, and a chat with no name is not offered.
  put(`/local/${id}`)
  writeFileSync(join(home, 'session_index.jsonl'), [`{"id":"${id}","thread_name":"Pantry"}`, `{"id":"x","thread_name":"about ${id}"}`].join('\n'))
  assert.equal((await chatOnScreen(home))?.name, 'Pantry')
  writeFileSync(join(home, 'session_index.jsonl'), `{"id":"${id}","thread_name":" "}`)
  assert.equal(await chatOnScreen(home), undefined)
})

test("the row's own box: a copy button never sends, Off rewrites nothing, and a second Improve leaves the first alone", async () => {
  const { data, sent, copied, shown, go, told } = improving()
  for (const choice of ['copy', 'copy-original']) await go(['A'], [{ choice, text: BETTER }])
  assert.deepEqual([sent, copied], [[], [BETTER, ROUGH]])
  // This process is alive, so it counts as an Improve under way.
  writeFileSync(join(data, 'improve.lock'), String(process.pid))
  await go(['A'], [{ choice: 'send', text: BETTER }])
  assert.equal(shown.length, 2)
  // One left by a run that died is taken over.
  writeFileSync(join(data, 'improve.lock'), '99999999')
  writeFileSync(join(data, 'settings.json'), '{"isOff":true}')
  await go(['A'], [{ choice: 'send', text: BETTER }])
  assert.deepEqual([sent, shown.length, existsSync(join(data, 'improve.lock'))], [[], 2, false])
  assert.match(told(), /is off/)
})

test('a message from the row is no answer to a rewrite that is held in that chat', async () => {
  const { t, data, go } = improving()
  await t.say(ROUGH)
  await go(['s-1'], [{ choice: 'send', text: 'yes' }])
  assert.equal(await t.say('yes'), undefined)
  // The held one still waits for the person's own answer.
  assert.equal(given(await t.say('yes')), BETTER)
  // A short text that was only copied leaves nothing behind that could answer later.
  await go([undefined], [{ choice: 'copy', text: 'yes' }])
  assert.deepEqual(readdirSync(join(data, 'approved')), [])
})

test('the row: a Cancel as the rewrite comes in counts, and edits outlive a row that went away', { skip: process.platform !== 'darwin' }, async t => {
  const data = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  // A row that is said to be there already, so no window opens.
  const isRow = (pid: number) => writeFileSync(join(data, 'row.json'), JSON.stringify({ pid, version: rowVersion() }))
  const id = () => JSON.parse(readFileSync(join(data, `ask-s-${process.pid}.json`), 'utf8')).id
  const r = { final: BETTER, kind: 'task', goal: '', saw: '', doubt: '', fired: [] } as never
  // Another program with the row's old number is not the row.
  mkdirSync(join(data, 'Ape-PI.app/Contents/MacOS'), { recursive: true })
  const applet = join(data, 'Ape-PI.app/Contents/MacOS/applet')
  writeFileSync(applet, '')
  isRow(process.pid)
  assert.equal(await startRow(data), false)
  rmSync(applet)
  symlinkSync('/bin/sleep', applet)
  const stand = spawn(applet, ['30'])
  t.after(() => stand.kill())
  isRow(Number(stand.pid))
  const late = await openRow(data, 's')
  void late?.working()
  const working = id()
  const ready = late?.ready(ROUGH, r)
  writeFileSync(join(data, `answer-s-${process.pid}.json`), JSON.stringify({ id: working, choice: 'discard', text: '' }))
  assert.equal((await ready)?.choice, 'discard')
  late?.close()
  const gone = await openRow(data, 's')
  const waits = gone?.ready(ROUGH, r)
  writeFileSync(join(data, `edit-s-${process.pid}.json`), JSON.stringify({ id: id(), text: 'my edit' }))
  isRow(99999999)
  assert.deepEqual(await waits, { choice: 'kept', text: 'my edit' })
  gone?.close()
  assert.deepEqual(readdirSync(data).filter(n => /^(ask|answer|edit)-/.test(n)), [])
  const u = setUp()
  assert.match((await u.say(ROUGH, undefined, { choice: 'kept', text: 'my edit' }))?.reason, /my edit/)
  assert.equal(given(await u.say('send')), 'my edit')
  assert.ok(existsSync(join(u.dir, 'data/prompt.json')))
})

test('a row nobody answered, or "ape-pi typed", leaves the typed way', async () => {
  const t = setUp()
  assert.match((await t.say(ROUGH, undefined, { choice: 'late', text: BETTER }))?.reason, /Answer "send"/)
  assert.equal(given(await t.say('send')), BETTER)
  assert.match((await t.say('ape-pi typed'))?.reason, /by typing/)
  assert.match((await t.say(ROUGH, undefined, { choice: 'original', text: '' }))?.reason, /Answer "send"/)
})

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
  await answer({ prompt: ROUGH, session_id: '../../out', cwd: t.dir, transcript_path: join(t.dir, 'chat.jsonl') }, data, (async () => ({ final: BETTER, kind: '', goal: '', saw: '', doubt: '', fired: [] })) as never, async () => undefined)
  assert.deepEqual(readdirSync(join(data, 'held')), ['out.json'])
})

// The same recorded rewrites the Claude tests pin (check/examples.ts), read here from a chat file and a folder on disk.
for (const p of onDisk())
  for (const x of p.recorded)
    test(`example ${x.id}, recorded rewrite ${x.draw}: the checks say what they say in Claude Code`, async () => {
      let given = { isClaude: true, system: '', text: '' }
      const r = await rewrite(p.prompt, p.rows, p.cwd, {}, false, async (isClaude, system, text) => {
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
  await rewrite(p.prompt, p.rows, p.cwd, { ai: 'claude' }, false, async (_, system, text) => {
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

test('only a route change while continuously alone can resolve an uncertain window', () => {
  const source = readFileSync(join(import.meta.dirname, 'row.js'), 'utf8')
  const guard = source.slice(source.indexOf('  let alone'), source.indexOf('\n  }', source.indexOf('  const isOneChat =')) + 4)
  let seen = [1, 2]
  let record = JSON.stringify('/local/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
  const check = new Function('codexWindows', 'readRecord', guard + '\nreturn isOneChat')(
    () => ({ seen, total: 2 }), () => record)
  assert.equal(check(), false)
  seen = [1]
  assert.equal(check(), false)
  record = JSON.stringify({ route: JSON.parse(record), row: 1 })
  assert.equal(check(), false)
  seen = []
  assert.equal(check(), false)
  seen = [1]
  record = JSON.stringify('/local/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')
  assert.equal(check(), false)
  record = JSON.stringify('/local/cccccccc-cccc-cccc-cccc-cccccccccccc')
  assert.equal(check(), true)
  // A new chat, and then a chat opened from there in the same window.
  record = ''
  check()
  record = JSON.stringify('/local/dddddddd-dddd-dddd-dddd-dddddddddddd')
  assert.equal(check(), true)
  // The note could not be read for a while, and the window may have changed meanwhile.
  const same = record
  record = undefined as never
  assert.equal(check(), false)
  record = same
  assert.equal(check(), false)
})

test('a missing settings table still releases the database', async t => {
  const { DatabaseSync } = await import('node:sqlite')
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  new DatabaseSync(join(home, '.codex-global-state.sqlite')).close()
  const close = t.mock.method(DatabaseSync.prototype, 'close')
  assert.equal(await chatOnScreen(home), undefined)
  assert.equal(close.mock.callCount(), 1)
})

test('a second window blocks Send and a fresh sidebar selection sends the edit exactly once', async () => {
  const { sent, copied, shown, go } = improving()
  const edit = BETTER + ' Keep it brief.'
  await go(['A'], [{ choice: 'send', text: edit, windows: 2 }, { choice: 'discard', text: '' }])
  assert.deepEqual([sent, copied], [[], []])
  assert.match(shown.at(-1) ?? '', /^\|Not sent:/)
  await go(['C'], [{ choice: 'send', text: edit, windows: 1 }])
  assert.match(shown.at(-1) ?? '', /^Chat C\|/)
  assert.deepEqual(sent, [['C', edit]])
})

test('Off in a different chat invalidates held and unfinished rewrites even after On', async () => {
  const t = setUp()
  const toggle = async () => {
    for (const prompt of ['ape-pi off', 'ape-pi on']) {
      await answer({ prompt, session_id: 'other', transcript_path: join(t.dir, 'chat.jsonl') }, join(t.dir, 'data'))
    }
  }
  await t.say(ROUGH)
  await toggle()
  expectEnded(await t.say('yes'))
  assert.equal(await t.say('yes'), undefined)
  await t.say(ROUGH, async () => {
    await toggle()
    return { final: BETTER }
  })
  expectEnded(await t.say('yes'))
  assert.equal(await t.say('yes'), undefined)
  const failed = await t.say(ROUGH, async () => {
    await toggle()
    throw new Error('failed')
  })
  assert.match(failed?.reason, /Nothing was sent/)
  await t.say(ROUGH)
  assert.equal(given(await t.say('yes')), BETTER)
})

test('a new chat draft cannot consume a typed approval in another chat', async () => {
  for (const text of ['yes', 'send but only run the local tests']) {
    const { go, t } = improving()
    await go([undefined], [{ choice: 'new', text }])
    await t.say(ROUGH)
    assert.equal(given(await t.say(text)), BETTER)
    assert.equal(await t.say('yes'), undefined)
  }
})

test('a lost window never replaces an empty or oversized edit with the previous rewrite', async () => {
  const { t, go, data } = improving()
  for (const text of [' ', 'x'.repeat(30_000)]) {
    const result = await t.say(ROUGH, undefined, { choice: 'kept', text })
    assert.match(result?.reason, /Nothing was sent/)
    if (text.trim()) expectEnded(await t.say('yes'))
    assert.equal(await t.say('yes'), undefined)
  }
  await go(['A'], [{ choice: 'kept', text: '' }])
  assert.equal(existsSync(join(data, 'draft.json')), false)
})

test('a switch during Improve never passes the old chat or folder to the AI', async t => {
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  const previous = process.env.CODEX_HOME
  t.after(() => (previous === undefined ? delete process.env.CODEX_HOME : (process.env.CODEX_HOME = previous)))
  process.env.CODEX_HOME = home
  mkdirSync(join(home, 'sessions'))
  writeFileSync(join(home, 'sessions/A.jsonl'), [JSON.stringify({ type: 'session_meta', payload: { source: 'cli', cwd: '/old' } }), row('user', 'old chat')].join('\n'))
  const { go, chats, folders } = improving()
  await go(['A', 'B'], [{ choice: 'discard', text: '' }])
  assert.deepEqual(chats, [0])
  assert.deepEqual(folders, [''])
})

test('three identically named chats active in one minute have distinct picker labels', () => {
  const home = mkdtempSync(join(tmpdir(), 'ape-pi-'))
  mkdirSync(join(home, 'sessions'))
  const ids = ['1', '2', '3'].map(n => n.repeat(36))
  writeFileSync(join(home, 'session_index.jsonl'), ids.map(id => JSON.stringify({ id, thread_name: 'Same' })).join('\n'))
  for (const id of ids) {
    const path = join(home, 'sessions', id + '.jsonl')
    writeFileSync(path, JSON.stringify({ type: 'session_meta', payload: { source: 'cli' } }))
    utimesSync(path, 1000, 1000)
  }
  assert.equal(new Set(recentChats(home).map(c => c.name)).size, 3)
})

test('chat metadata decodes quoted folder names even with a long header', () => {
  const cwd = '/example/"quoted"'
  for (const extra of ['', 'a'.repeat(25_000)]) {
    const t = setUp({ source: 'cli', cwd, extra })
    assert.equal(readChat(join(t.dir, 'chat.jsonl'))?.cwd, cwd)
  }
})

test('an in-flight read across a window change cannot identify the remaining chat', () => {
  const source = readFileSync(join(import.meta.dirname, 'row.js'), 'utf8')
  const guard = source.slice(source.indexOf('  let readAt'), source.indexOf('\n  }', source.indexOf('  const isOneChat =')) + 4)
  let seen = [1, 2]
  let at = 1
  let route = 'A'
  const task = { isRunning: true, terminationStatus: 0 }
  const $ = { NSTask: { alloc: { init: task } }, NSPipe: { pipe: { fileHandleForReading: {} } }, NSFileHandle: {}, NSString: { alloc: { initWithDataEncoding: () => ({ js: JSON.stringify(route) }) } } }
  const fm = { attributesOfItemAtPathError: () => ({ isNil: () => false, fileModificationDate: { timeIntervalSince1970: at } }) }
  const check = new Function('codexWindows', 'fm', '$', 'notes', guard + '\nreturn isOneChat')(
    () => ({ seen, total: 2 }), fm, Object.assign(() => [], $), '')
  check()
  task.isRunning = false
  check()
  at++
  task.isRunning = true
  check()
  seen = [1]
  assert.equal(check(), false)
  route = 'B'
  task.isRunning = false
  assert.equal(check(), false)
  assert.equal(check(), false)
  assert.equal(check(), false)
  at++
  route = 'C'
  check()
  assert.equal(check(), true)
  seen = [1, 2]
  check()
  seen = [2]
  at++
  route = 'D'
  assert.equal(check(), false)
  assert.equal(check(), false)
})

test('both restore buttons cover the entire painted tab', () => {
  const source = readFileSync(join(import.meta.dirname, 'row.js'), 'utf8')
  const layout = source.slice(source.indexOf('      aside = ask'), source.indexOf('      root.contentView.addSubview(views'))
  for (const ask of [undefined, {}]) {
    const frame = new Function('ask', 'views', '$', 'root', 'b', 'let aside; ' + layout + '; return aside')
    let rect
    const result = frame(ask, [{ w: 148, view: { setFrame: (r: number[]) => { rect = r } } }], { NSMakeRect: (...r: number[]) => r, NSMakeSize: () => undefined }, { setFrameSize: () => undefined }, 156)
    assert.deepEqual(rect, [0, 0, result.w, result.h])
  }
})


test('Off or Cancel while confirming the route stops the rewrite before dispatch', async () => {
  for (const cancel of [false, true]) {
    const { data } = improving()
    writeFileSync(join(data, 'rough.json'), JSON.stringify({ typed: ROUGH, windows: 1 }))
    let looks = 0
    let calls = 0
    await improve(data, async () => {
      calls++
      throw new Error('unexpected dispatch')
    }, {
      chats: () => [],
      waitMs: 0,
      onScreen: async () => {
        if (++looks === 2 && !cancel) writeFileSync(join(data, 'settings.json'), '{"isOff":true}')
        return { session: 'A', name: 'Chat A' }
      },
      open: async () => ({
        working: async () => cancel ? { choice: 'discard', text: '' } : undefined,
        ready: async () => undefined,
        aim: () => undefined,
        close: () => undefined,
      }),
    })
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(calls, 0)
  }
})

test('removing an unrequested stop cannot expose a command, a refusal or an empty rewrite', async () => {
  for (const tail of ['# Login screen cleanup', "I'm sorry, I can't assist with that.", '']) {
    await assert.rejects(rewrite(ROUGH, [], '', {}, false, async () => 'Ask me first.\n' + tail), /the AI/)
  }
  const ok = await rewrite(ROUGH, [], '', {}, false, async () => 'Ask me first.\n' + BETTER)
  assert.equal(ok.final, BETTER)
})

test('Off keeps unsent row edits without sending, copying, or reviving discarded text', async () => {
  for (const choice of ['send', 'copy', 'new', 'kept', 'discard']) {
    const { data, go, sent, copied, opened } = improving()
    const text = '  Save this edit exactly as entered.\n'
    await go(['A'], [{ choice, text }], { offAtPress: true })
    assert.deepEqual([sent, copied, opened], [[], [], []])
    const file = join(data, 'draft.json')
    if (choice === 'discard') assert.equal(existsSync(file), false)
    else assert.equal(JSON.parse(readFileSync(file, 'utf8')).text, text)
  }
})

test('Off honors an explicit Send my original but never treats an unchanged answer as a button press', async () => {
  for (const choice of ['original', 'send', 'unchanged']) {
    const t = setUp()
    const off = () => writeFileSync(join(t.dir, 'data/settings.json'), '{"isOff":true}')
    const ai = async () => {
      off()
      return { final: choice === 'unchanged' ? ROUGH : BETTER }
    }
    const out = await t.say(ROUGH, ai, { choice, text: BETTER })
    if (choice === 'original') assert.equal(out, undefined)
    else assert.equal(out?.decision, 'block')
    if (choice !== 'original') expectEnded(await t.say('send'))
    assert.deepEqual(t.held(), [])
  }
})

test('an unchanged row prompt without a window is copied and never queued', async () => {
  const { data, told } = improving()
  writeFileSync(join(data, 'rough.json'), JSON.stringify({ typed: ROUGH, windows: 1 }))
  const copied: string[] = []
  const sent: string[] = []
  await improve(data, async () => ({ final: ROUGH, kind: '', goal: '', saw: '', doubt: '', fired: [] }), {
    chats: () => [],
    waitMs: 0,
    onScreen: async () => ({ session: 'A', name: 'Chat A' }),
    open: async () => undefined,
    queue: async (_, text) => void sent.push(text),
    copy: async text => void copied.push(text),
  })
  assert.deepEqual([copied, sent], [[ROUGH], []])
  assert.match(told(), /copied as you typed it/)
})

test('Off returns edits in the originating chat without arming a later yes', async () => {
  for (const choice of ['send', 'kept', 'discard']) for (const blank of [false, true]) {
    const t = setUp()
    const edit = blank ? '   ' : '  Keep this corrected wording in this chat only.\n'
    const data = join(t.dir, 'data')
    const result = await t.say(ROUGH, async () => {
      writeFileSync(join(data, 'settings.json'), '{"isOff":true}')
      return { final: BETTER }
    }, { choice, text: edit })
    assert.equal(result?.decision, 'block')
    assert.equal(result?.reason.includes(edit), !blank && choice !== 'discard')
    assert.equal(result?.reason.includes(ROUGH), false)
    assert.equal(existsSync(join(data, 'draft.json')), false)
    await t.say('ape-pi on')
    if (!blank && choice !== 'discard') expectEnded(await t.say('yes'))
    assert.deepEqual(t.held(), [])
    assert.equal(await t.say('yes'), undefined)
  }
})

test('after a hidden or second window, a fresh read restores only the confirmed window and chat', () => {
  const source = readFileSync(join(import.meta.dirname, 'row.js'), 'utf8')
  const guard = source.slice(source.indexOf('  let readAt'), source.indexOf('\n  }', source.indexOf('  const isOneChat =')) + 4)
  for (const hidden of [[], [1, 2]]) for (const crossed of [false, true]) for (const result of ['same', 'changed', 'other window', 'unreadable', 'second write', 'settled']) {
    let seen = [1]
    let at = 1
    let route = 'A'
    const task = { isRunning: false, terminationStatus: 0 }
    const $ = { NSTask: { alloc: { init: task } }, NSPipe: { pipe: { fileHandleForReading: {} } }, NSFileHandle: {}, NSString: { alloc: { initWithDataEncoding: () => ({ js: JSON.stringify(route) }) } } }
    const fm = { attributesOfItemAtPathError: () => ({ isNil: () => false, fileModificationDate: { timeIntervalSince1970: at } }) }
    const check = new Function('codexWindows', 'fm', '$', 'notes', guard + '\nreturn (press = false) => isOneChat() ? true : press && waitingForChat ? 0 : false')(
      () => ({ seen, total: Math.max(1, seen.length) }), fm, Object.assign(() => [], $), '')
    assert.equal(check(), false)
    assert.equal(check(), true)
    seen = hidden
    assert.equal(check(), false)
    at++
    task.isRunning = true
    if (crossed) assert.equal(check(), false)
    seen = result === 'other window' ? [3] : [1]
    assert.equal(check(), false)
    assert.equal(check(), false)
    route = result === 'changed' ? 'B' : 'A'
    task.terminationStatus = result === 'unreadable' ? 1 : 0
    task.isRunning = false
    if (crossed) {
      // Discard the earlier read, then launch a fresh one for this window.
      assert.equal(check(), false)
      assert.equal(check(), false)
    }
    if (result === 'second write' || result === 'settled') {
      for (let i = 0; i < 4; i++) {
        at++
        assert.equal(check(true), 0)
      }
      route = result === 'settled' ? 'A' : 'B'
    }
    assert.equal(check(true), result === 'same' || result === 'settled', JSON.stringify({ hidden, crossed, result }))
  }
})

test('Off with an original button in the row recovers the typed prompt, never the rewrite', async () => {
  for (const choice of ['original', 'copy-original']) {
    const { data, sent, copied, opened, go, told } = improving()
    const typed = '  ' + ROUGH + '\n'
    await go([choice === 'original' ? 'A' : undefined], [{ choice, text: BETTER }], { offAtPress: true, typed })
    assert.deepEqual([sent, copied, opened], [[], [], []])
    assert.equal(JSON.parse(readFileSync(join(data, 'draft.json'), 'utf8')).text, typed)
    assert.match(told(), /original/i)
  }
})

test('Off during a failed, unchanged or unanswered rewrite returns the original without sending it', async () => {
  for (const onAgain of [false, true]) for (const outcome of ['failed', 'unchanged', 'unanswered']) {
    const t = setUp()
    const typed = '  ' + ROUGH + '\n'
    const out = await t.say(typed, async () => {
      await t.say('ape-pi off')
      if (onAgain) await t.say('ape-pi on')
      if (outcome === 'failed') throw new Error('failed')
      return { final: outcome === 'unchanged' ? ROUGH : BETTER }
    })
    assert.equal(out?.decision, 'block')
    assert.equal(out?.reason.endsWith(typed), true)
    assert.equal(out?.reason.includes(BETTER), false)
    assert.equal(given(out), undefined)
    assert.equal(existsSync(join(t.dir, 'data/draft.json')), false)
    if (!onAgain) await t.say('ape-pi on')
    expectEnded(await t.say('yes'))
    assert.deepEqual(t.held(), [])
    assert.equal(await t.say('yes'), undefined)
  }
})

const expectEnded = (out?: Record<string, any>) => {
  assert.equal(out?.decision, 'block')
  assert.equal(out?.hookSpecificOutput, undefined)
  assert.match(out?.reason, /Nothing was sent/)
  assert.match(out?.reason, /no rewrite|ended|expired/i)
  assert.match(out?.reason, /again/i)
}

test('a stale answer is explained once in its own chat and a later genuine yes goes through', async () => {
  for (const reply of ['yes', ' SEND it! ', 'okay.', 'Y', 'original', 'Discard.', 'cancel', 'no', 'send, but use the short version']) {
    const t = setUp()
    await t.say(ROUGH)
    const other = (prompt: string) => answer({ prompt, session_id: 'other', transcript_path: join(t.dir, 'chat.jsonl') }, join(t.dir, 'data'))
    await other('ape-pi off')
    await other('ape-pi on')
    assert.equal(await other('yes'), undefined)
    expectEnded(await t.say(reply))
    assert.equal(t.asked.length, 1)
    assert.deepEqual(t.held(), [])
    assert.equal(await t.say('yes'), undefined)
    await t.say(ROUGH)
    assert.equal(given(await t.say('yes')), BETTER)
  }
})

test('restarting the hook keeps a stale approval out of both chats without swallowing other replies', async () => {
  for (const reply of ['yes', 'yes please', '/review', 'wait']) {
    const t = setUp()
    await t.say(ROUGH)
    // Separate processes reuse only the synthetic data directory. No rewriter or row can run for these commands and short replies.
    const fresh = (prompt: string, session_id = 's-1') => {
      const input = JSON.stringify({ prompt, session_id, transcript_path: join(t.dir, 'chat.jsonl'), cwd: t.dir })
      const out = execFileSync(process.execPath, [join(import.meta.dirname, 'ape-pi.ts')], { env: { PLUGIN_DATA: join(t.dir, 'data') }, input, encoding: 'utf8' })
      return out ? JSON.parse(out) : undefined
    }
    fresh('ape-pi off', 'other')
    fresh('ape-pi on', 'other')
    assert.equal(fresh('yes', 'other'), undefined)
    const out = fresh(reply)
    if (reply === 'yes') expectEnded(out)
    else assert.equal(out, undefined)
    assert.equal(fresh('yes'), undefined)
  }
})

test('a returned prompt tells the person to copy it and a stale send cannot submit it', async () => {
  const t = setUp()
  const out = await t.say(ROUGH, async () => {
    await t.say('ape-pi off')
    await t.say('ape-pi on')
    return { final: ROUGH }
  })
  assert.match(out?.reason, /copy.*again/i)
  assert.match(out?.reason, /"send"/i)
  assert.ok(out?.reason.endsWith(ROUGH))
  expectEnded(await t.say('send'))
  assert.equal(await t.say('yes'), undefined)
  assert.deepEqual(t.held(), [])
})

test('an oversized lost edit comes back intact with instructions, without arming any approval', async () => {
  const t = setUp()
  for (const size of [24_000, 24_001, 30_000]) {
    const text = '  ' + 'x'.repeat(size - 3) + '\n'
    const out = await t.say(ROUGH, undefined, { choice: 'kept', text })
    assert.equal(out?.decision, 'block')
    if (size === 24_000) {
      assert.equal(given(await t.say('send')), text)
      continue
    }
    assert.ok(out?.reason.endsWith(text))
    assert.match(out?.reason, /shorten/i)
    assert.match(out?.reason, /copy.*again/i)
    assert.equal(existsSync(join(t.dir, 'data/draft.json')), false)
    expectEnded(await t.say('send'))
    assert.equal(await t.say('yes'), undefined)
  }
})

test('a pending read keeps the target for another explicit press and never authorizes a send', async () => {
  const wait = { choice: 'send', windows: 0, text: 'my edited prompt' }
  const retry = { ...wait, windows: 1 }
  for (const end of ['same', 'changed', 'unsure', 'cancel']) {
    const { go, sent, copied, opened, shown } = improving()
    const finish = end === 'cancel' ? [] : [{ ...retry, windows: end === 'unsure' ? 2 : 1 }]
    await go(['A', 'A', end === 'changed' ? 'B' : 'A'], [wait, wait, ...finish, { choice: 'discard', text: '' }])
    assert.match(shown[1] ?? '', /^Chat A\|Not sent.*again/i)
    assert.match(shown[2] ?? '', /^Chat A\|Not sent.*again/i)
    if (end === 'changed') assert.match(shown[3] ?? '', /^Chat B\|Not sent/)
    if (end === 'unsure') assert.match(shown[3] ?? '', /^\|Not sent/)
    assert.deepEqual(sent, end === 'same' ? [['A', wait.text]] : [])
    assert.deepEqual([copied, opened], [[], []])
  }
})

test('late recovery cannot approve, discard or overwrite another pending rewrite', async () => {
  for (const reply of ['yes', 'send', 'original', 'discard', 'send but change the task']) {
    const t = setUp()
    const started = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    const old = t.say(ROUGH, async () => {
      started.resolve()
      await finish.promise
      return { final: BETTER }
    })
    await started.promise
    for (const prompt of ['ape-pi off', 'ape-pi on']) {
      await answer({ prompt, session_id: 'other', transcript_path: join(t.dir, 'chat.jsonl') }, join(t.dir, 'data'))
    }
    const newer = 'Add dates to the status report and check the month names.'
    const held = await t.say('please add dates to the report', async () => ({ final: newer }))
    assert.ok(held?.reason.includes(newer))
    finish.resolve()
    assert.ok((await old)?.reason.endsWith(ROUGH))
    const stale = await t.say(reply)
    assert.equal(stale?.decision, 'block')
    assert.equal(given(stale), undefined)
    assert.match(stale?.reason, /different rewrite.*review/i)
    assert.equal(given(await t.say('yes')), newer)
    assert.equal(await t.say('yes'), undefined)
    assert.deepEqual(t.held(), [])
  }
})

test('a normal message replaces the return notice, even if sent before the next yes', async () => {
  const t = setUp()
  await t.say(ROUGH, async () => {
    await t.say('ape-pi off')
    return { final: BETTER }
  })
  await t.say('ape-pi on')
  assert.equal(await t.say('wait'), undefined)
  assert.equal(await t.say('yes'), undefined)
  await t.say(ROUGH)
  await t.say('ape-pi off')
  await t.say('ape-pi on')
  const newer = 'Check all the dates in the report.'
  await t.say('please check dates in the report', async () => ({ final: newer }))
  assert.equal(given(await t.say('send')), newer)
  assert.equal(await t.say('yes'), undefined)
})

test('a late Cancel, pending press and lost edit survive a simulated row close without launching an app', async () => {
  const t = setUp()
  const data = join(t.dir, 'data')
  mkdirSync(data)
  const paths = (part: string) => join(data, `${part}-s-${process.pid}.json`)
  const id = () => JSON.parse(readFileSync(paths('ask'), 'utf8')).id
  const result = { final: BETTER, kind: 'task', goal: '', saw: '', doubt: '', fired: [] } as never
  for (const choice of ['discard', 'send', 'kept']) {
    const row = rowChannel(data, 's', 'A', 'Codex', [], [])
    const running = (pid: number) => writeFileSync(join(data, 'row.json'), JSON.stringify({ pid }))
    running(process.pid)
    const wait = row.working()
    const prior = id()
    const shown = row.ready(ROUGH, result)
    if (choice === 'kept') {
      writeFileSync(paths('edit'), JSON.stringify({ id: id(), text: 'changed in A' }))
      running(0)
    } else {
      writeFileSync(paths('answer'), JSON.stringify({ id: choice === 'discard' ? prior : id(), choice, text: 'changed in A', windows: 0 }))
    }
    assert.equal(await wait, undefined)
    const pressed = await shown
    assert.equal(pressed?.choice, choice)
    assert.equal(pressed?.text, 'changed in A')
    if (choice === 'send') assert.equal(pressed?.windows, 0)
    row.close()
    for (const name of ['ask', 'answer', 'edit']) assert.equal(existsSync(paths(name)), false)
  }
})

test('overlapping rewrites keep the first waiting text and return the other edit in that chat', async () => {
  const t = setUp()
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const old = t.say(ROUGH, async () => {
    started.resolve()
    await finish.promise
    return { final: BETTER }
  })
  await started.promise
  const newer = 'Make a local report about the calendar.'
  await t.say('make a report about this month', async () => ({ final: newer }))
  finish.resolve()
  const recovered = await old
  assert.equal(recovered?.decision, 'block')
  assert.ok(recovered?.reason.endsWith(BETTER))
  assert.match((await t.say('yes'))?.reason, /different rewrite/)
  assert.equal(given(await t.say('yes')), newer)
  assert.equal(await t.say('yes'), undefined)
})

test('a returned prompt and a second invalidated approval block just once across sessions', async () => {
  const t = setUp()
  const data = join(t.dir, 'data')
  const toggle = async () => {
    for (const prompt of ['ape-pi off', 'ape-pi on']) {
      await answer({ prompt, session_id: 'other', transcript_path: join(t.dir, 'chat.jsonl') }, data)
    }
  }
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const old = t.say(ROUGH, async () => {
    started.resolve()
    await finish.promise
    return { final: BETTER }
  })
  await started.promise
  await toggle()
  await t.say(ROUGH)
  finish.resolve()
  await old
  assert.deepEqual(JSON.parse(readFileSync(join(data, 'held/s-1.ended'), 'utf8')), { ended: 'off' })
  await toggle()
  expectEnded(await t.say('yes'))
  assert.equal(await t.say('yes'), undefined)
  assert.deepEqual(t.held(), [])
})

test('a returned prompt survives hook restart as a text-free notice for only that chat', async () => {
  const t = setUp()
  const data = join(t.dir, 'data')
  await t.say(ROUGH, async () => {
    await t.say('ape-pi off')
    throw new Error('stopped')
  })
  const marker = join(data, 'held/s-1.ended')
  assert.deepEqual(JSON.parse(readFileSync(marker, 'utf8')), { ended: 'off' })
  const fresh = (session_id: string, prompt: string) => {
    const input = JSON.stringify({ prompt, session_id, transcript_path: join(t.dir, 'chat.jsonl'), cwd: t.dir })
    const out = execFileSync(process.execPath, [join(import.meta.dirname, 'ape-pi.ts')], { env: { PLUGIN_DATA: data }, input, encoding: 'utf8' })
    return out ? JSON.parse(out) : undefined
  }
  fresh('other', 'ape-pi on')
  assert.equal(fresh('other', 'yes'), undefined)
  expectEnded(fresh('s-1', 'send'))
  assert.equal(existsSync(marker), false)
  assert.equal(fresh('s-1', 'yes'), undefined)
})

test('Push after a pending or changed chat starts from the edit without stale context', async () => {
  for (const windows of [0, 1, 2]) {
    const { go, sources, chats, folders, sent, copied, opened } = improving()
    const text = 'Correct the small typo and show the difference.'
    await go(['A', 'A', 'B'], [{ choice: 'send', windows, text }, { choice: 'push', text }, { choice: 'discard', text: '' }])
    assert.deepEqual(sources, [ROUGH, text])
    assert.deepEqual([chats[1], folders[1]], [0, ''])
    assert.deepEqual([sent, copied, opened], [[], [], []])
  }
})

test('a key in the prompt is never shown to Claude', async () => {
  let asked = 0
  await assert.rejects(rewrite('please use sk-proj-0123456789abcdefghijABCDEF for the club form', [], '', { ai: 'claude' }, false, async () => ((asked += 1), 'x')), /holds a key/)
  assert.equal(asked, 0)
})
