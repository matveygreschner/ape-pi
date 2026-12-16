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
  await act(ui => ui.input({ key: 'apikey', text: 'broke' }))
  expect(await act(ui => ui.find({ type: 'Text', text: /no credit left/ }))).toBeDefined()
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
  // Once for the dropdown at session start, once to find the first installed model.
  expect(asked).toEqual(['http://localhost:11434/v1/models', 'http://localhost:11434/v1/models', 'http://localhost:11434/v1/chat/completions'])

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
