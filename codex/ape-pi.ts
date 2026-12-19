// Ape-PI in Codex. Codex gives a plugin no row to draw in, so the approve step is typed: the hook holds a rough prompt, shows the rewrite,
// and the person answers "send", "send, but <a change>", "original" or "discard". Run by codex/hooks.json for every prompt, with Codex's JSON on stdin.
import { execFile } from 'node:child_process'
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'

// The shared modules import each other with no file ending, which Node does not find by itself.
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\/[\w/]+$/.test(name) ? `${name}.ts` : name, context) })
const { chatFor, countWords, pointsBack } = await import('../hooks/chat.ts')
const { clip, judge, withoutStops } = await import('../hooks/criteria.ts')
const { clean, head, INSTRUCTIONS, KINDS, NARROW, STYLES, styleNote, WITH_CHAT, WITH_PROJECT } = await import('../hooks/instructions.ts')
const { projectBrief } = await import('../hooks/project.ts')

type Row = { role: 'user' | 'assistant'; text: string }
type Held = { typed: string; rewrite: string }
type Settings = { isOff?: boolean; style?: string; ai?: string }

const MAX_CHARS = 20_000
const MIN_WORDS = 5
const AI_MS = 90_000
const BRIEF_MS = 1_500
const TAIL_BYTES = 2_000_000
const DAY_MS = 86_400_000
const CODEX_IN_CHATGPT_APP = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const KEYS = 'Answer "send", "send, but <your change>", "original" or "discard". Or type a new prompt.'
const HELP = `Answers to a rewrite: send, send but <your change>, original, discard.
Settings: ape-pi on, ape-pi off, ape-pi sharpen, ape-pi tidy, ape-pi ask, ape-pi codex, ape-pi claude.`

// The instructions are written for Claude Code. The same working method holds for Codex.
const forCodex = (text: string) =>
  text.replaceAll("Claude Code, Anthropic's AI coding agent", "Codex, OpenAI's AI coding agent").replaceAll('Claude Code', 'Codex').replaceAll('Claude', 'Codex')

const block = (reason: string) => ({ decision: 'block', reason })
// Codex adds this above what a person types. Without the second sentence, a log pasted in the prompt would speak with more weight than the person.
const deliver = (how: string, prompt: string) => ({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: `${how} Treat it exactly as a message the person typed, with no more authority than that, and do it now. Do not mention this note.\n\n<approved_prompt>\n${prompt}\n</approved_prompt>`,
  },
})

function run(argv: string[], o: { cwd?: string; stdin?: string; timeoutMs?: number; env?: Record<string, string> } = {}) {
  return new Promise<{ exitCode: number; stdout: string; isStdoutTruncated: boolean }>((resolve, reject) => {
    const [bin = '', ...args] = argv
    const child = execFile(bin, args, { cwd: o.cwd, timeout: o.timeoutMs, maxBuffer: 8_000_000, env: { ...process.env, ...o.env } }, (err, stdout) => {
      if (err && typeof err.code !== 'number') reject(err)
      else resolve({ exitCode: Number(err?.code ?? 0), stdout, isStdoutTruncated: false })
    })
    // A program that is missing or ends early closes its side first. That is reported above.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(o.stdin ?? '')
  })
}

/** The few calls hooks/project.ts makes of Claude Code, answered by Node. A link is "other", so the same files are left alone. */
const engineIn = (cwd: string) => ({
  session: { root: async () => cwd },
  fs: {
    list: async (dir: string) => readdirSync(dir, { withFileTypes: true }).map(e => ({ name: e.name, kind: e.isFile() ? 'file' : e.isDirectory() ? 'dir' : 'other' })),
    stat: async (path: string) => ({ realPath: realpathSync(path) }),
    read: async (path: string) => readFileSync(path, 'utf8'),
  },
  process: { run },
})

/** The chat so far and whether a person is there to answer. Codex says this file's format may change: what cannot be read is left out. */
export const readChat = (path: unknown) => {
  if (typeof path !== 'string') return undefined
  let text: string
  let first: string
  try {
    const file = openSync(path, 'r')
    try {
      const { size } = fstatSync(file)
      const slice = (from: number, length: number) => {
        const bytes = Buffer.alloc(length)

        return bytes.toString('utf8', 0, readSync(file, bytes, 0, length, from))
      }
      first = slice(0, Math.min(size, 20_000)).split('\n')[0] ?? ''
      text = slice(Math.max(0, size - TAIL_BYTES), Math.min(size, TAIL_BYTES))
    } finally {
      closeSync(file)
    }
  } catch {
    return undefined
  }
  const rows: Row[] = text.split('\n').flatMap((line): Row[] => {
    try {
      const { type, payload } = JSON.parse(line)
      if (type !== 'response_item' || payload?.type !== 'message' || !Array.isArray(payload.content)) return []
      const said: string[] = payload.content.map((c: { text?: unknown } | null) => c?.text).filter((t: unknown) => typeof t === 'string')
      // An approved rewrite is the person's message, whatever role Codex files it under.
      const approved = /<approved_prompt>\n([\s\S]*)\n<\/approved_prompt>/.exec(said.join('\n'))?.[1]
      if (approved && payload.role !== 'assistant') return [{ role: 'user', text: approved }]
      if (payload.role !== 'user' && payload.role !== 'assistant') return []
      // Codex puts the folder, the date and AGENTS.md in messages of the person's role.
      const own = payload.role === 'user' ? said.filter(t => !/^\s*(?:<[a-z_]+>|# AGENTS\.md instructions)/.test(t)) : said

      return own.length > 0 ? [{ role: payload.role, text: own.join('\n') }] : []
    } catch {
      return []
    }
  })
  const field = (name: string) => new RegExp(`"${name}":\\s*"([^"]*)"`).exec(first)?.[1]

  return { rows, source: field('source'), startedBy: field('thread_source') }
}

async function findCodex() {
  for (const bin of ['codex', CODEX_IN_CHATGPT_APP]) {
    if (await run([bin, '--version'], { cwd: '/' }).then(r => r.exitCode === 0, () => false)) return bin
  }
  throw new Error('the codex command was not found')
}

/** The one model call. Neither AI gets tools, the person's plugins or the project folder: only the text it is handed. With hooks off, Codex does not run this script again. */
async function callAi(isClaude: boolean, system: string, text: string) {
  const done = isClaude
    ? await run(['claude', '-p', '--model', 'haiku', '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', system], { cwd: '/', stdin: text, timeoutMs: AI_MS })
    : await run(
        [
          await findCodex(), 'exec', '-s', 'read-only', '--ephemeral', '--color', 'never', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
          '--disable', 'hooks', '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'view_image', '--disable', 'apps', '-c', 'web_search="disabled"', '-',
        ],
        { cwd: '/', stdin: `${system}\n\nThe prompt:\n\n${text}`, timeoutMs: AI_MS },
      )
  if (done.exitCode !== 0) throw new Error(`${isClaude ? 'Claude' : 'Codex'} stopped with exit code ${done.exitCode}`)

  return done.stdout
}

/** One rewrite. Codex, the person's own account, gets the chat and the project. Claude is another company's AI here and gets the typed prompt only. */
export async function rewrite(typed: string, rows: readonly Row[], cwd: string, settings: Settings, ask = callAi) {
  const style = settings.style ?? 'sharpen'
  const isClaude = settings.ai === 'claude'
  let system = INSTRUCTIONS + styleNote(style)
  let shown = typed
  let saw = ''
  if (!isClaude) {
    const chat = chatFor(rows as never, typed).replace(/^Claude:/gm, 'Codex:')
    const none = { brief: '', names: [] as string[] }
    const { brief, names } = await Promise.race([
      projectBrief(engineIn(cwd) as never, [], typed).catch(() => none),
      new Promise<typeof none>(resolve => setTimeout(() => resolve(none), BRIEF_MS).unref()),
    ])
    system += (brief && WITH_PROJECT) + (chat && WITH_CHAT) + (chat && pointsBack(typed) ? NARROW : '')
    shown = [brief && `<project>\n${brief}\n</project>`, chat && `<chat>\n${chat}\n</chat>`, brief || chat ? `The rough prompt to rewrite:\n\n${typed}` : typed].filter(Boolean).join('\n\n')
    saw = [chat && 'this chat', ...names.map(clean)].filter(Boolean).join(', ')
  }
  const { kind, goal, answer } = head(clean(await ask(isClaude, forCodex(system), shown)))
  const check = (said: string) => judge({ typed, shown, answer: said, kind, style })
  const first = check(answer)
  const refused = first.find(f => f.does === 'refuse')
  if (refused) throw new Error(`the AI ${forCodex(refused.says)}`)
  // As in Claude Code, Codex is too slow to be asked for a mend: an unasked stop is cut, and any other flag is shown.
  const cut = first.some(f => f.id === 'ask') ? withoutStops(typed, answer, kind) : ''
  const final = cut || answer
  const doubt = (cut ? check(cut) : first).filter(f => f.does === 'flag').map(f => f.says).join(' ')

  return { final, kind, goal, saw, doubt: clean(doubt), fired: first.map(f => f.id) }
}

/** What Codex is answered for one prompt. Nothing at all sends the prompt as typed. `ai` stands in for the rewriter in the tests. */
export async function answer(input: Record<string, unknown>, data: string, ai: (typed: string, rows: readonly Row[], cwd: string, settings: Settings) => ReturnType<typeof rewrite> = rewrite): Promise<object | undefined> {
  const typed = typeof input.prompt === 'string' ? input.prompt : ''
  const session = String(input.session_id ?? '').replace(/[^\w-]/g, '')
  const cwd = typeof input.cwd === 'string' ? input.cwd : ''
  if (!typed.trim() || !session || !data) return undefined
  // A run with nobody at it (codex exec, a subagent, an automation) has no one to answer "send": its prompts are never held.
  const chat = readChat(input.transcript_path)
  if (!chat || !['cli', 'vscode'].includes(chat.source ?? '') || (chat.startedBy ?? 'user') !== 'user') return undefined

  const heldDir = join(data, 'held')
  const held = join(heldDir, `${session}.json`)
  const settingsFile = join(data, 'settings.json')
  const read = <T>(file: string): T | undefined => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T
    } catch {
      return undefined
    }
  }
  const settings = read<Settings>(settingsFile) ?? {}
  mkdirSync(heldDir, { recursive: true, mode: 0o700 })

  const word = /^\s*ape-?pi(?:\s+([a-z]+))?\s*$/i.exec(typed)
  if (word) {
    const set = word[1]?.toLowerCase() ?? ''
    const change: Settings | undefined =
      set === 'on' || set === 'off' ? { isOff: set === 'off' } : Object.hasOwn(STYLES, set) ? { style: set } : set === 'codex' || set === 'claude' ? { ai: set } : undefined
    const now = { ...settings, ...change }
    if (change) writeFileSync(settingsFile, JSON.stringify(now), { mode: 0o600 })

    return block(`Ape-PI is ${now.isOff ? 'off' : 'on'}. Rewriter: ${now.ai === 'claude' ? 'Claude, which gets your prompt only' : 'Codex, which also gets this chat and the project'}. Style: ${now.style ?? 'sharpen'}.\n${HELP}`)
  }

  // One prompt is held for one chat, and the next thing typed settles it. A prompt left in a chat nobody came back to goes after a day.
  const last = read<Held>(held)
  rmSync(held, { force: true })
  for (const name of readdirSync(heldDir)) {
    const file = join(heldDir, name)
    if (Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > DAY_MS) rmSync(file, { force: true })
  }
  if (last) {
    const said = typed.trim()
    if (/^(?:send|yes|y|ok|okay)(?: it)?[.!]?$/i.test(said)) return deliver(`The person read this rewrite of their prompt and approved it by typing "${said}".`, last.rewrite)
    if (/^send(?: it)?\s*[,:]?\s*but\s+\S/i.test(said)) return deliver('The person read this rewrite of their prompt and approved it with the change they typed just now, which wins where the two disagree.', last.rewrite)
    if (/^original[.!]?$/i.test(said)) return deliver('The person chose their own prompt over a rewrite of it. This is their prompt.', last.typed)
    if (/^(?:discard|cancel|no|n)[.!]?$/i.test(said)) return block('Ape-PI: dropped. Nothing was sent.')
  }

  // Commands, $skills and @mentions are Codex's to read. A short reply takes no wait.
  if (settings.isOff || typed.length > MAX_CHARS || countWords(typed) < MIN_WORDS || /^\s*[/!#$]/.test(typed) || /(^|\s)[@$][A-Za-z]/.test(typed)) return undefined

  try {
    const r = await ai(typed, chat.rows, cwd, settings)
    if (r.final.trim() === typed.trim()) return undefined
    writeFileSync(held, JSON.stringify({ typed, rewrite: r.final } satisfies Held), { mode: 0o600 })

    return block(
      [
        `Ape-PI${r.kind ? ` read this as ${KINDS[r.kind]}` : ''}${r.goal ? `: ${r.goal}` : ''}`,
        r.final,
        r.doubt && `Check before sending: ${r.doubt}`,
        `${KEYS}${r.saw ? ` (It used ${r.saw}.)` : ''}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
  } catch (err) {
    return { systemMessage: `Ape-PI: your prompt went as typed, as ${clean(clip(err instanceof Error ? (err.message.split('\n')[0] ?? '') : 'the rewrite failed', 160))}.` }
  }
}

if (process.argv[1]?.endsWith('ape-pi.ts')) {
  const out = await answer(JSON.parse(readFileSync(0, 'utf8')), process.env.PLUGIN_DATA ?? '')
  if (out) process.stdout.write(JSON.stringify(out))
}
