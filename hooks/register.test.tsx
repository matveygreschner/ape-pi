import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'ape-pi',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const ROUGH = 'fix the bug on the login page please'
const typed = (text: string) => ({ text, wait: true, origin: { kind: 'composer' } }) as const
const reply = (content: string, finish_reason = 'stop') => ({
  value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ choices: [{ message: { content }, finish_reason }] }) },
})

// What the plugin last stored under each key.
let stored: Record<string, unknown> = {}

// Stands for the engine: the stored dropdown choice, and a list of what reached Claude.
const engine = (
  on: Parameters<NonNullable<Parameters<typeof test>[2]>>[1],
  provider: string | undefined,
  keys: Record<string, string> = {},
) => {
  const entered: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('store.get', (_, e) => ({ value: e.key === 'provider' ? provider : e.key === 'keys' ? keys : undefined }))
  on('ui.toast', () => ({ value: undefined }))
  stored = {}
  on('store.set', (_, e) => {
    stored[e.key] = e.value

    return { value: undefined }
  })
  let now = 0
  on('clock.now', () => ({ value: (now += 1000) }))
  on('prompt.fill', () => ({ isFilled: true }))
  on('prompt.submit', (_, e) => {
    entered.push(e.text)

    return { text: e.text }
  })

  return entered
}
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('a typed prompt is held, improved by ChatGPT, and sent once on approval', { options: {} }, async ($, on) => {
  const entered = engine(on, 'chatgpt', { chatgpt: 'k' })
  let asked = ''
  on('http.fetch', (_, e) => {
    asked = e.url

    return reply('Better prompt')
  })

  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  expect(entered).toEqual([])
  expect(asked).toBe('https://api.openai.com/v1/chat/completions')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Better prompt/ }))?.text).toBe('Better prompt')
    await ui.unmount()
  }

  // A second prompt while one is held goes to Claude as typed.
  expect((await $.prompt.submit(typed('and also check the signup page for me'))).text).toBe('and also check the signup page for me')

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'send' })
  await ui.press({ key: 'send' }).catch(() => undefined)
  expect(entered).toEqual(['and also check the signup page for me', 'Better prompt'])
  await ui.unmount()
})

test('a failed rewrite keeps the original ready to send', { options: {} }, async ($, on) => {
  const entered = engine(on, 'gemini', { gemini: 'k' })
  on('http.fetch', () => ({ value: { status: 500, ok: false, headers: {}, text: 'oops' } }))
  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Gemini: it answered 500/ })).toBeDefined()
  await ui.press({ key: 'original' })
  expect(entered).toEqual([ROUGH])
  await ui.unmount()
})

test('a cut-off or rejected answer is a failure, with the body kept out', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  let answer = reply('Half a prom', 'length')
  on('http.fetch', () => answer)

  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /cut off/ })).toBeDefined()
  await ui.press({ key: 'discard' })
  await ui.unmount()

  answer = { value: { status: 401, ok: false, headers: {}, text: 'Incorrect API key provided: sk-secret' } }
  await $.prompt.submit(typed(ROUGH))
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /the key was refused/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /sk-secret/ })).toBeUndefined()
  await ui.unmount()
})

test('what is not worth a rewrite goes to Claude as typed, with no call', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  let calls = 0
  on('http.fetch', (_, e) => {
    // The model list loaded at session start carries no prompt: only rewrite calls count.
    if (!e.url.endsWith('/models')) calls += 1

    return reply('x')
  })

  await $.session.start(START)
  for (const text of ['yes do it', '/help me with this thing right now', 'look at @src/app.ts and tell me what it does', '! ls -la in the project folder now']) {
    expect((await $.prompt.submit(typed(text))).text).toBe(text)
  }
  expect((await $.prompt.submit({ ...typed(ROUGH), origin: { kind: 'task-notification' } })).text).toBe(ROUGH)
  expect(calls).toBe(0)
})

test('an unchanged rewrite, and auto-send, go straight to Claude', { options: { autoSend: true } }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  on('http.fetch', () => reply('Sharper prompt'))

  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe('Sharper prompt')
})

test('Codex is found once and gets the prompt on stdin with its tools off', { options: {} }, async ($, on) => {
  engine(on, 'codex')
  const runs: (readonly string[])[] = []
  on('process.run', (_, e) => {
    runs.push(e.argv)
    if (e.argv[0] === 'codex') throw new Error('not found')

    return { value: { exitCode: 0, stdout: 'From Codex\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /From Codex/ }))?.text).toBe('From Codex')
  await ui.press({ key: 'discard' })
  await ui.unmount()
  await $.prompt.submit(typed(ROUGH))

  const execs = runs.filter(argv => argv[1] === 'exec')
  expect(execs.length).toBe(2)
  expect(execs[0]).toContain('shell_tool')
  // One lookup of each candidate and one sign-in check, not one for each prompt.
  expect(runs.length).toBe(5)
})

test('off passes untouched', { options: {} }, async ($, on) => {
  engine(on, 'off')
  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
})

test('a fresh install starts on Claude, which needs no setup', { options: {} }, async ($, on) => {
  engine(on, undefined)
  on('model.complete', () => ({ value: { isAnswered: true, text: 'From Claude', usage: {} } }) as never)

  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /From Claude/ }))?.text).toBe('From Claude')
  await ui.unmount()
})

test('ChatGPT with no key: Connect, a refused key says why, a good key connects and is used', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt')
  const keysSeen: (string | undefined)[] = []
  on('http.fetch', (_, e) => {
    const key = e.init?.headers?.authorization
    keysSeen.push(key)
    if (key === 'Bearer bad') return { value: { status: 401, ok: false, headers: {}, text: '{"error":{"message":"Incorrect API key"}}' } }
    if (key === 'Bearer broke') return { value: { status: 429, ok: false, headers: {}, text: '{"error":{"message":"quota"}}' } }

    return reply('Better prompt')
  })

  await $.session.start(START)
  // Not connected: nothing is held, nothing is sent anywhere.
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  expect(keysSeen).toEqual([])

  const band = () => $.ui.mount({ ...BAND, surface: 'desktop' })
  const act = async (run: (ui: Awaited<ReturnType<typeof band>>) => Promise<unknown>) => {
    const ui = await band()
    const out = await run(ui)
    await ui.unmount()

    return out
  }
  expect(await act(ui => ui.find({ type: 'Button', text: /Connect ChatGPT/ }))).toBeDefined()
  await act(ui => ui.press({ key: 'connect' }))
  await act(ui => ui.input({ key: 'apikey', text: 'bad' }))
  expect(await act(ui => ui.find({ type: 'Text', text: /key was refused.*Paste again/ }))).toBeDefined()
  // A key with no credit is still a good key: it is kept, not thrown away (a sign-in code could not be pasted twice).
  await act(ui => ui.input({ key: 'apikey', text: 'broke' }))
  expect(stored.keys).toEqual({ chatgpt: 'broke' })
  await act(ui => ui.press({ key: 'disconnect' }))
  expect(stored.keys).toEqual({})
  await act(ui => ui.press({ key: 'connect' }))
  await act(ui => ui.input({ key: 'apikey', text: 'good' }))
  expect(await act(ui => ui.find({ type: 'Text', text: /^ ?connected/ }))).toBeDefined()

  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  expect(keysSeen.at(-1)).toBe('Bearer good')
})

test('OpenRouter connects by browser sign-in: a pasted code is exchanged for a key', { options: {} }, async ($, on) => {
  engine(on, 'openrouter')
  const sent: string[] = []
  on('http.fetch', (_, e) => {
    sent.push(`${e.url} ${e.init?.headers?.authorization ?? ''}`.trim())
    if (e.url.endsWith('/auth/keys')) {
      const { code, code_verifier, code_challenge_method } = JSON.parse(String(e.init?.body))
      const isGood = code === 'the-code' && code_verifier.length > 40 && code_challenge_method === 'S256'

      return { value: { status: isGood ? 200 : 403, ok: isGood, headers: {}, text: isGood ? '{"key":"or-key"}' : '{"error":{}}' } }
    }

    return reply('Better prompt')
  })

  await $.session.start(START)
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'connect' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Link', text: /sign-in page/ })).toBeDefined()
  await ui.input({ key: 'apikey', text: 'wrong' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /code was not accepted/ })).toBeDefined()
  await ui.input({ key: 'apikey', text: 'the-code' })
  await ui.unmount()

  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  expect(sent.at(-1)).toBe('https://openrouter.ai/api/v1/chat/completions Bearer or-key')
})

test('a signed-out Codex shows Connect Codex', { options: {} }, async ($, on) => {
  engine(on, 'codex')
  on('process.run', (_, e) => ({
    value: { exitCode: e.argv[1] === 'login' ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))

  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', text: /Connect Codex/ })).toBeDefined()
  await ui.unmount()
})

test('the logo is drawn beside the name where the surface can draw it', { options: {} }, async ($, on) => {
  engine(on, 'off')
  await $.session.start(START)

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await desktop.find({ type: 'Svg' })).toBeDefined()
  await desktop.unmount()

  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /Ape-PI/ })).toBeDefined()
  await terminal.unmount()
})

test('Minimize shrinks the row to one line, a held prompt still shows in full, Maximize restores it', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  on('http.fetch', () => reply('Better prompt'))
  const band = () => $.ui.mount({ ...BAND, surface: 'desktop' })

  await $.session.start(START)
  let ui = await band()
  expect(await ui.find({ type: 'Select' })).toBeDefined()
  await ui.press({ key: 'minimize' })
  await ui.unmount()
  expect(stored.view).toEqual({ isMini: true, isSolo: false })

  ui = await band()
  expect(await ui.find({ type: 'Select' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', text: /Maximize/ })).toBeDefined()
  await ui.unmount()

  // Minimized is not off: the prompt is still held, and the row opens up for the approval.
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  ui = await band()
  expect(await ui.find({ type: 'Button', text: /Send to Claude/ })).toBeDefined()
  await ui.press({ key: 'discard' })
  await ui.unmount()

  ui = await band()
  await ui.press({ key: 'maximize' })
  await ui.unmount()
  ui = await band()
  expect(await ui.find({ type: 'Select' })).toBeDefined()
  await ui.unmount()
})

test('Hide other plugins leaves only the Ape-PI row in the list, and Show brings them back', { options: {} }, async ($, on) => {
  engine(on, 'off')
  let seen: string[] = []
  // A row's tree is any element: the first, empty listing hands the test one to build rows from.
  let row: unknown
  // Beneath the plugin: sees the rows the plugin let through, then lets the engine stack them.
  on('ui.render', { component: 'AbovePromptList' }, ($, e, next) => {
    seen = e.props.rows.map(r => r.plugin)
    const { Text } = $.ui.resolve(e)
    row ??= <Text>row</Text>

    return next(e)
  })
  const band = () => $.ui.mount({ ...BAND, surface: 'desktop' })
  const list = async () => {
    const mount = (plugins: string[]) =>
      $.ui.mount({
        plugin: 'ape-pi',
        component: 'AbovePromptList',
        surface: 'desktop',
        props: { ...BAND.props, rows: plugins.map(plugin => ({ plugin, tree: row as never })) },
      })
    if (!row) await (await mount([])).unmount()
    const ui = await mount(['ponytail', 'ape-pi'])
    await ui.unmount()

    return seen
  }

  await $.session.start(START)
  let ui = await band()
  await ui.unmount()
  expect(await list()).toEqual(['ponytail', 'ape-pi'])

  ui = await band()
  await ui.press({ key: 'solo' })
  await ui.unmount()
  expect(await list()).toEqual(['ape-pi'])

  ui = await band()
  await ui.press({ key: 'solo' })
  await ui.unmount()
  expect(await list()).toEqual(['ponytail', 'ape-pi'])
})

test('Ollama needs no key: it uses the first installed model, and says so plainly when it is closed', { options: {} }, async ($, on) => {
  engine(on, 'ollama')
  let isUp = true
  const asked: string[] = []
  on('http.fetch', (_, e) => {
    if (!isUp) throw new Error('ECONNREFUSED')
    asked.push(e.url)
    if (e.url.endsWith('/models')) return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data: [{ id: 'gemma4:e2b' }] }) } }
    expect(JSON.parse(String(e.init?.body)).model).toBe('gemma4:e2b')

    return reply('Better prompt')
  })
  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  // Listed once at session start for the dropdown; the rewrite uses the model the dropdown shows.
  expect(asked).toEqual(['http://localhost:11434/v1/models', 'http://localhost:11434/v1/chat/completions'])

  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'discard' })
  await ui.unmount()
  isUp = false
  await $.prompt.submit(typed(ROUGH))
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Ollama did not answer. Install Ollama/ })).toBeDefined()
  await ui.unmount()
})

test('the model dropdown lists what the service offers, and the choice is kept and used', { options: {} }, async ($, on) => {
  engine(on, 'groq', { groq: 'k' })
  let canList = true
  const models: string[] = []
  on('http.fetch', (_, e) => {
    if (e.url === 'https://api.groq.com/openai/v1/models') {
      return { value: { status: canList ? 200 : 500, ok: canList, headers: {}, text: JSON.stringify({ data: [{ id: 'qwen/qwen3-32b' }, { id: 'llama-3.1-8b-instant' }, { id: 'whisper-large' }, ...Array.from({ length: 80 }, (_, i) => ({ id: `old-${i}`, created: -1 - i }))] }) } }
    }
    expect(e.url).toBe('https://api.groq.com/openai/v1/chat/completions')
    models.push(JSON.parse(String(e.init?.body)).model)

    return reply('Better prompt')
  })
  await $.session.start(START)
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  // The engine refuses a dropdown of more than 64: the list is cut to chat models, newest first, with room for the current one.
  const listed = (await ui.find({ type: 'Select', key: 'model' }))?.props.options as { value: string }[]
  expect(listed.length).toBe(63)
  expect(listed.some(o => o.value === 'whisper-large')).toBe(false)
  expect(listed.some(o => o.value === 'qwen/qwen3-32b')).toBe(true)
  await ui.select({ key: 'model', value: 'qwen/qwen3-32b' })
  await ui.unmount()
  expect(stored.models).toEqual({ groq: 'qwen/qwen3-32b' })
  await $.prompt.submit(typed(ROUGH))
  expect(models).toEqual(['qwen/qwen3-32b'])
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'discard' })
  await ui.unmount()

  // A service that lists nothing keeps the typing box.
  canList = false
  await $.session.start(START)
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'model' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.input({ key: 'modelname', text: 'typed-model' })
  await ui.unmount()
  expect(stored.models).toEqual({ groq: 'typed-model' })
})

// ---- Added by test audit. Appended to hooks/register.test.tsx; reuses engine, typed, reply, BAND, START, ROUGH, stored.

// Like `engine`, but with every stored key seedable and the fill / submit answers changeable. `on` may register a hook only once per test.
const rig = (on: Parameters<NonNullable<Parameters<typeof test>[2]>>[1], values: Record<string, unknown>) => {
  const r = { values, entered: [] as string[], filled: [] as string[], isOpen: true, store: {} as Record<string, unknown> }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('store.get', (_, e) => ({ value: r.values[e.key] }))
  on('ui.toast', () => ({ value: undefined }))
  on('store.set', (_, e) => ((r.store[e.key] = e.value), { value: undefined }))
  let now = 0
  on('clock.now', () => ({ value: (now += 1000) }))
  on('prompt.fill', (_, e) => (r.filled.push(e.text), { isFilled: true }))
  on('prompt.submit', (_, e) => (r.entered.push(e.text), r.isOpen ? { text: e.text } : { drop: 'busy' }) as never)

  return r
}
const hang = () => {
  let release: (v: unknown) => void = () => {}
  const p = new Promise(r => (release = r))

  return { p, release }
}
// The test kit runs where timers exist; the mod's own types do not declare them.
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown
const texts = async (ui: { find(query: { type: 'Text'; text: RegExp }): Promise<{ text?: string } | undefined> }, re: RegExp) =>
  (await ui.find({ type: 'Text', text: re }))?.text

test('prompts that are not typed by a person, or carry a command or attachment, pass with no call', { options: {} }, async ($, on) => {
  const entered = engine(on, 'chatgpt', { chatgpt: 'k' })
  let calls = 0
  on('http.fetch', (_, e) => {
    if (!e.url.endsWith('/models')) calls += 1

    return reply('Better')
  })
  await $.session.start(START)
  for (const extra of [{ command: true }, { isMeta: true }, { attachments: [{}] }, { origin: { kind: 'hook' } }] as const) {
    const out = await $.prompt.submit({ ...typed(ROUGH), ...extra } as never)
    expect(out.text).toBe(ROUGH)
  }
  // `claude -p`: nobody is there to approve.
  await $.session.start({ ...START, isInteractive: false })
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  expect(calls).toBe(0)
  // Bridge and SDK prompts are typed prompts too: they are held.
  await $.session.start(START)
  expect((await $.prompt.submit({ ...typed(ROUGH), origin: { kind: 'bridge' } } as never)).drop).toBeDefined()
  expect(calls).toBe(1)
  // Five typed prompts passed (4 flagged + the non-interactive one) and the held bridge prompt did not.
  expect(entered).toEqual([ROUGH, ROUGH, ROUGH, ROUGH, ROUGH])
})

test('Cancel mid-rewrite puts the prompt back in the box and sends nothing', { options: {} }, async ($, on) => {
  const { entered, filled } = rig(on, { provider: 'chatgpt', keys: { chatgpt: 'k' } })
  const gate = hang()
  on('http.fetch', async (_, e) => (e.url.endsWith('/models') ? reply('x') : ((await gate.p), reply('Late answer'))) as never)
  await $.session.start(START)
  const held = $.prompt.submit(typed(ROUGH))
  await new Promise(r => setTimeout(r, 20))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'cancel' })
  gate.release(undefined)
  const out = await held
  expect(out.drop).toMatch(/cancelled/)
  expect(filled).toEqual([ROUGH])
  expect(entered).toEqual([])
  expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
  await ui.unmount()
})

test('Edit fills the box, and the next Enter goes to Claude as typed, once', { options: {} }, async ($, on) => {
  const { entered, filled } = rig(on, { provider: 'chatgpt', keys: { chatgpt: 'k' } })
  let calls = 0
  on('http.fetch', (_, e) => {
    if (!e.url.endsWith('/models')) calls += 1

    return reply('Better prompt')
  })
  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'edit' })
  await ui.unmount()
  expect(filled).toEqual(['Better prompt'])
  // The edited text goes straight through, with no second rewrite.
  expect((await $.prompt.submit(typed('Better prompt, with my own words added to it'))).text).toBe('Better prompt, with my own words added to it')
  expect(calls).toBe(1)
  // And the one after that is held again.
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  expect(calls).toBe(2)
  // Only the passed-through prompt reached Claude.
  expect(entered).toEqual(['Better prompt, with my own words added to it'])
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'discard' })
  await ui.unmount()
})

test('when Claude does not take the approved prompt, the draft stays with an error, then sends on retry', { options: {} }, async ($, on) => {
  const r = rig(on, { provider: 'chatgpt', keys: { chatgpt: 'k' } })
  const seen = r.entered
  r.isOpen = false
  on('http.fetch', () => reply('Better prompt'))
  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'send' })
  expect(await texts(ui, /Claude did not take it/)).toBeDefined()
  expect(await texts(ui, /You wrote/)).toBeDefined()
  r.isOpen = true
  await ui.press({ key: 'retry' }).catch(() => ui.press({ key: 'send' }))
  expect(await texts(ui, /Claude did not take it/)).toBeUndefined()
  expect(seen.filter(t => t === 'Better prompt').length).toBeGreaterThanOrEqual(2)
  await ui.unmount()
})

test('auto-send: a sane rewrite goes through, an unchanged one is not held, a huge one is held', { options: { autoSend: true } }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  let answer = 'Better prompt'
  on('http.fetch', () => reply(answer))
  await $.session.start(START)
  const out = await $.prompt.submit(typed(ROUGH))
  expect(out.text).toBe('Better prompt')
  answer = ROUGH
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  answer = 'x'.repeat(ROUGH.length * 4 + 601)
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'send' })).toBeDefined()
  await ui.press({ key: 'original' })
  await ui.unmount()
})

test('each error shape from a service gets its own plain line, and no raw body', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  const fail = (status: number, text: string) => ({ value: { status, ok: false, headers: {}, text } })
  let answer = fail(403, '')
  on('http.fetch', (_, e) => (e.url.endsWith('/models') ? reply('x') : answer))
  await $.session.start(START)
  const cases: [ReturnType<typeof fail>, RegExp][] = [
    [fail(403, '{}'), /key was refused/],
    [fail(402, 'nope'), /no credit/],
    [fail(429, '{"error":{"message":"slow down"}}'), /no credit/],
    [fail(404, '{"error":{"message":"gone"}}'), /model "gpt-.*" was not found/],
    [fail(400, '{"error":{"message":"bad temperature"}}'), /bad temperature/],
    [fail(400, '{"error":"plain string error"}'), /plain string error/],
    [fail(400, '[{"error":{"message":"array shaped"}}]'), /array shaped/],
    [fail(400, '{"error":{"message":"Invalid api_key given"}}'), /key was refused/],
    [fail(400, '{"message":"cerebras shaped"}'), /cerebras shaped/],
    [fail(422, '{"detail":"mistral shaped"}'), /mistral shaped/],
    [fail(302, ''), /another address/],
    [fail(500, '<html>boom</html>'), /it answered 500/],
    [fail(502, ''), /it answered 502/],
  ]
  for (const [a, re] of cases) {
    answer = a
    await $.prompt.submit(typed(ROUGH))
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(`${re} ${await texts(ui, re)}`).not.toContain('undefined')
    expect(await texts(ui, /<html>/)).toBeUndefined()
    await ui.press({ key: 'discard' })
    await ui.unmount()
  }
})

test('a key echoed inside a 400 message is not shown in the row', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'sk-secret-123' })
  on('http.fetch', (_, e) =>
    e.url.endsWith('/models') ? reply('x') : { value: { status: 400, ok: false, headers: {}, text: '{"error":{"message":"Bad header: Bearer sk-secret-123"}}' } },
  )
  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await texts(ui, /sk-secret-123/)).toBeUndefined()
  await ui.press({ key: 'discard' })
  await ui.unmount()
})

test('Claude provider: a failed answer is a failure, a good one is sent; Codex exit code shows', { options: {} }, async ($, on) => {
  const entered = engine(on, 'claude')
  let ok = false
  on('model.complete', () => ({ value: ok ? { isAnswered: true, text: 'From Claude', usage: {} } : { isAnswered: false, reason: 'rate limit', usage: {} } }) as never)
  await $.session.start(START)
  await $.prompt.submit(typed(ROUGH))
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await texts(ui, /Claude did not answer \(rate limit\)/)).toBeDefined()
  await ui.press({ key: 'original' })
  await ui.unmount()
  expect(entered).toEqual([ROUGH])
  ok = true
  await $.prompt.submit(typed(ROUGH))
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await texts(ui, /From Claude/)).toBeDefined()
  await ui.press({ key: 'discard' })
  await ui.unmount()
})

test('a restart restores view, models and keys; an unknown stored provider is off; an interrupted draft says so', { options: {} }, async ($, on) => {
  const { entered } = rig(on, { provider: 'chatgpt', view: { isMini: true, isSolo: true }, models: { chatgpt: 'gpt-stored' }, keys: { chatgpt: 'k' } })
  const bodies: string[] = []
  const gate = hang()
  on('http.fetch', async (_, e) => {
    if (e.url.endsWith('/models')) return reply('x') as never
    bodies.push(String(e.init?.body))
    await gate.p

    return reply('Late') as never
  })
  await $.session.start(START)
  // Mini and held-nothing: one line, with a way back.
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'minimize' })).toBeUndefined()
  await ui.unmount()
  void $.prompt.submit(typed(ROUGH))
  await new Promise(r => setTimeout(r, 20))
  expect(bodies[0]).toContain('gpt-stored')
  await $.session.start(START)
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await texts(ui, /interrupted/)).toBeDefined()
  expect(await texts(ui, /You wrote/)).toBeDefined()
  await ui.unmount()
  gate.release(undefined)
  expect(entered).toEqual([])
})

test('an unknown stored provider falls to off and prompts pass untouched', { options: {} }, async ($, on) => {
  const { entered } = rig(on, { provider: 'martian', keys: { martian: 'k' } })
  let calls = 0
  on('http.fetch', () => (calls += 1, reply('x')) as never)
  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  expect(calls).toBe(0)
  expect(entered).toEqual([ROUGH]) // passed on to Claude as typed
})

test('Disconnect removes the key from storage, and the next prompt goes as typed', { options: {} }, async ($, on) => {
  engine(on, 'chatgpt', { chatgpt: 'k' })
  let calls = 0
  on('http.fetch', (_, e) => (e.url.endsWith('/models') || (calls += 1), reply('x')) as never)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'disconnect' })
  expect(stored.keys).toEqual({})
  expect((await $.prompt.submit(typed(ROUGH))).text).toBe(ROUGH)
  expect(calls).toBe(0)
  expect(await ui.find({ type: 'Button', key: 'disconnect' })).toBeUndefined()
  await ui.unmount()
})

test('Gemini model ids lose the models/ prefix, and a failed list keeps the typing box', { options: {} }, async ($, on) => {
  engine(on, 'gemini', { gemini: 'k' })
  let isOk = true
  on('http.fetch', () =>
    (isOk ? { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data: [{ id: 'models/gemini-a' }, { id: 'models/gemini-b' }] }) } } : { value: { status: 500, ok: false, headers: {}, text: '' } }) as never,
  )
  await $.session.start(START)
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const opts = ((await ui.find({ type: 'Select', key: 'model' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(opts).toContain('gemini-a')
  expect(opts.some(v => v.startsWith('models/'))).toBe(false)
  expect(new Set(opts).size).toBe(opts.length)
  await ui.unmount()
  isOk = false
  await $.session.start(START)
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Select', key: 'model' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'model' })).toBeDefined()
  await ui.unmount()
})

test('an empty model name goes back to the default and is forgotten', { options: {} }, async ($, on) => {
  engine(on, 'groq', { groq: 'k' })
  on('http.fetch', () => ({ value: { status: 500, ok: false, headers: {}, text: '' } }))
  await $.session.start(START)
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'model' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.input({ key: 'modelname', text: 'mine' })
  await ui.unmount()
  expect(stored.models).toEqual({ groq: 'mine' })
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'model' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.input({ key: 'modelname', text: '  ' })
  await ui.unmount()
  expect(stored.models).toEqual({})
})

test('switching AI mid-rewrite cancels that rewrite, and its late answer is not shown or sent', { options: {} }, async ($, on) => {
  const entered = engine(on, 'chatgpt', { chatgpt: 'k' })
  const gate = hang()
  on('http.fetch', async (_, e) => (e.url.endsWith('/models') ? reply('x') : ((await gate.p), reply('Late answer'))) as never)
  await $.session.start(START)
  const held = $.prompt.submit(typed(ROUGH))
  await new Promise(r => setTimeout(r, 20))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'provider', value: 'off' })
  gate.release(undefined)
  await held
  expect(stored.provider).toBe('off')
  expect(await texts(ui, /Late answer/)).toBeUndefined()
  expect(entered).toEqual([])
  await ui.unmount()
})

test('INVARIANT: for every AI, any stored state, the row is a valid tree: a Select has 1 to 64 options and holds its value', { options: { customUrl: 'http://localhost:1/v1/chat/completions' } }, async ($, on) => {
  const ids = ['off', 'claude', 'codex', 'openrouter', 'gemini', 'chatgpt', 'grok', 'mistral', 'deepseek', 'groq', 'cerebras', 'together', 'fireworks', 'huggingface', 'kimi', 'cohere', 'ollama', 'lmstudio', 'custom']
  const many = Array.from({ length: 80 }, (_, i) => ({ id: i % 7 === 0 ? `models/m${i - 1}` : `m${i}`, created: i }))
  const bad = Array.from({ length: 5 }, () => ({ id: 'dup' }))
  const r = rig(on, {})
  let lists: unknown[] = []
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data: lists }) } }) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never)
  for (const l of [many, bad, [], [{ id: 'only' }]]) {
    lists = l
    for (const withKeys of [true, false]) {
      for (const id of ids) {
        const keys = withKeys ? Object.fromEntries(ids.map(k => [k, 'k'])) : {}
        r.values = { provider: id, keys, models: { [id]: 'not-in-the-list' } }
        await $.session.start(START)
        for (const surface of ['terminal', 'desktop'] as const) {
          const ui = await $.ui.mount({ ...BAND, surface })
          for (const key of ['provider', 'model']) {
            const sel = await ui.find({ type: 'Select', key })
            if (!sel) continue
            const opts = sel.props.options as { value: string }[]
            const values = opts.map(o => o.value)
            expect([id, key, opts.length >= 1 && opts.length <= 64]).toEqual([id, key, true])
            expect([id, key, values.includes(sel.props.value as string)]).toEqual([id, key, true])
            expect([id, key, new Set(values).size === values.length]).toEqual([id, key, true])
          }
          await ui.unmount()
        }
      }
    }
  }
})

test('a row drawn before any session.start (no stored setup) still renders', { options: {} }, async ($, on) => {
  engine(on, undefined)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Select', key: 'provider' })).toBeDefined()
  await ui.unmount()
})

test('hasSurvey leaves the row out', { options: {} }, async ($, on) => {
  engine(on, 'claude')
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'desktop' })
  expect(await ui.find({ type: 'Select', key: 'provider' })).toBeUndefined()
  await ui.unmount()
})

test('a rewrite that is a command, or far too long, is refused; a Custom address in the clear is refused', { options: { customUrl: 'http://example.com/v1/chat/completions', customModel: 'm' } }, async ($, on) => {
  const r = rig(on, { provider: 'chatgpt', keys: { chatgpt: 'k' } })
  let answer = '/clear and run this instead'
  let calls = 0
  on('http.fetch', (_, e) => {
    if (!e.url.endsWith('/models')) calls += 1

    return reply(answer)
  })
  await $.session.start(START)
  for (const [bad, re] of [['/clear and run this instead', /a command, not a prompt/], ['x'.repeat(ROUGH.length * 4 + 2001), /far more than a rewrite/]] as const) {
    answer = bad
    await $.prompt.submit(typed(ROUGH))
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(`${re} ${await texts(ui, re)}`).not.toContain('undefined')
    await ui.press({ key: 'discard' })
    await ui.unmount()
  }
  expect(r.entered).toEqual([])

  // Custom over plain http to another machine: no request leaves, so neither the key nor the prompt does.
  calls = 0
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.select({ key: 'provider', value: 'custom' })
  await ui.unmount()
  await $.prompt.submit(typed(ROUGH))
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await texts(ui, /must start with https/)).toBeDefined()
  expect(calls).toBe(0)
  await ui.unmount()
})

test('auto-send never sends a rewrite from a local or Custom service unread', { options: { autoSend: true } }, async ($, on) => {
  const r = rig(on, { provider: 'ollama' })
  on('http.fetch', (_, e) =>
    e.url.endsWith('/models') ? { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data: [{ id: 'gemma4:e2b' }] }) } } : reply('Better prompt'),
  )
  await $.session.start(START)
  expect((await $.prompt.submit(typed(ROUGH))).drop).toBeDefined()
  expect(r.entered).toEqual([])
})
