// Ape-PI in Codex. Codex gives a plugin no row to draw in. On a Mac, codex/row.js draws one in a window of its own above the chat box.
// Elsewhere, or where no window can open, the approve step is typed: the prompt is held, the rewrite is shown, and the person answers
// "send", "send, but <a change>", "original" or "discard". Run by codex/hooks.json for every prompt, with Codex's JSON on stdin.
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, closeSync, existsSync, fstatSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

// The shared modules import each other with no file ending, which Node does not find by itself.
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\/[\w/]+$/.test(name) ? `${name}.ts` : name, context) })
const { chatFor, countWords, pointsBack } = await import('../hooks/chat.ts')
const { clip, holdsKey, judge, withoutStops } = await import('../hooks/criteria.ts')
const { clean, head, INSTRUCTIONS, KINDS, NARROW, PUSH, STYLES, styleNote, WITH_CHAT, WITH_PROJECT } = await import('../hooks/instructions.ts')
const { projectBrief } = await import('../hooks/project.ts')

type Said = { role: 'user' | 'assistant'; text: string }
type Held = { generation?: string; typed: string; rewrite: string }
// A returned prompt leaves no approvable content. Its next reply can still be meant for the old rewrite.
type Ended = { ended: 'off' | 'length' | 'overlap' }
type Settings = { generation?: string; isOff?: boolean; style?: string; ai?: string; isTyped?: boolean }

const MAX_CHARS = 20_000
const MIN_WORDS = 5
const AI_MS = 90_000
const BRIEF_MS = 1_500
const TAIL_BYTES = 2_000_000
// After this long with no answer the row lets go and the prompt waits for a typed one. Less than the hook's own limit in hooks.json.
const ROW_MS = 3_300_000
// What hooks.json lets a hook add, with room for the words around it.
const MAX_DELIVERED = 24_000
const DAY_MS = 86_400_000
const CODEX_IN_CHATGPT_APP = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const KEYS = 'Answer "send", "send, but <your change>", "original" or "discard". Or type a new prompt.'
const sendWithChange = /^send(?: it)?\s*[,:]?\s*but\s+\S/i
const replyToRewrite = (said: string) => {
  if (/^(?:send|yes|y|ok|okay)(?: it)?[.!]?$/i.test(said)) return 'send'
  if (sendWithChange.test(said)) return 'change'
  if (/^original[.!]?$/i.test(said)) return 'original'
  if (/^(?:discard|cancel|no|n)[.!]?$/i.test(said)) return 'discard'
  return undefined
}
const HELP = `Answers to a rewrite: send, send but <your change>, original, discard.
Settings: ape-pi on, ape-pi off, ape-pi sharpen, ape-pi tidy, ape-pi ask, ape-pi codex, ape-pi claude, ape-pi row, ape-pi typed.`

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
  const rows: Said[] = text.split('\n').flatMap((line): Said[] => {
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
  // A long session header can exceed the bounded read. Decode only complete JSON strings in that case.
  let meta
  try {
    meta = JSON.parse(first)?.payload
  } catch {
    // The first fields may still fit.
  }
  const field = (name: string): string | undefined => {
    if (meta) return typeof meta[name] === 'string' ? meta[name] : undefined
    const value = new RegExp(String.raw`"${name}":\s*("(?:[^"\\]|\\.)*")`).exec(first)?.[1]
    try {
      return value ? JSON.parse(value) : undefined
    } catch {
      return undefined
    }
  }

  return { rows, source: field('source'), startedBy: field('thread_source'), cwd: field('cwd') }
}

const isWatched = (chat: ReturnType<typeof readChat>) => ['cli', 'vscode'].includes(chat?.source ?? '') && (chat?.startedBy ?? 'user') === 'user'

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
export async function rewrite(typed: string, rows: readonly Said[], cwd: string, settings: Settings, isPush = false, ask = callAi) {
  const style = settings.style ?? 'sharpen'
  const isClaude = settings.ai === 'claude'
  let system = INSTRUCTIONS + (isPush ? PUSH : styleNote(style))
  let shown = typed
  let saw = ''
  // Codex is where the prompt is going anyway. Claude is not, so a key is never shown to it.
  if (isClaude && holdsKey(typed)) throw new Error('your prompt looks like it holds a key or token, so it was not sent to Claude')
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
  // As in Claude Code, Codex is too slow to be asked for a mend: an unasked stop is cut, and any other flag is shown.
  const final = first.some(f => f.id === 'ask') ? withoutStops(typed, answer, kind) : answer
  const findings = final === answer ? first : check(final)
  const refused = findings.find(f => f.does === 'refuse')
  if (refused) throw new Error(`the AI ${forCodex(refused.says)}`)
  const doubt = findings.filter(f => f.does === 'flag').map(f => f.says).join(' ')

  return { final, kind, goal, saw, doubt: clean(doubt), fired: first.map(f => f.id) }
}

type Rewritten = Awaited<ReturnType<typeof rewrite>>
/** On a press, 1 means certain, 0 a pending read for the previously confirmed window, 2 uncertain. Only 1 can confirm an automatic target. */
export type Choice = { choice: string; text: string; windows?: number; to?: string }
/** Where the approve step happens: told that a rewrite is being made, then shown it. Each settles when a button is pressed, or with nothing when it was too long. */
export type Row = { working: () => Promise<Choice | undefined>; ready: (typed: string, r: Rewritten, warning?: string) => Promise<Choice | undefined>; aim: (where: string) => void; close: () => void }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return undefined
  }
}
// Both the row and the typed Off command rotate the generation, even if On follows immediately.
const switchedOff = (data: string, settings: Settings) => {
  const current = readJson<Settings>(join(data, 'settings.json'))

  return current?.isOff || current?.generation !== settings.generation
}

// Written beside and moved in place: the row looks ten times a second and must never find half a file.
const writeJson = (file: string, value: object) => {
  const temp = `${file}.${process.pid}.new`
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 })
  renameSync(temp, file)
}
// Two rewriters can finish in either order. Publish only a complete file and never replace another pending prompt.
const holdIfFree = (file: string, prompt: Held) => {
  const temp = `${file}.${randomUUID()}.new`
  try {
    writeFileSync(temp, JSON.stringify(prompt), { mode: 0o600 })
    linkSync(temp, file)
    return true
  } catch {
    return false
  } finally {
    try {
      rmSync(temp, { force: true })
    } catch {
      // The link result decides whether the prompt is waiting. Daily cleanup also sweeps abandoned temp files.
    }
  }
}
const isAlive = (pid = 0) => {
  try {
    return pid > 0 && process.kill(pid, 0)
  } catch {
    return false
  }
}

/** The row as a small Mac app of its own, made on this Mac from row.js. A bare script belongs to no app: no one could let a screen reader or a helper into it by name. */
async function buildRow(to: string) {
  const dir = mkdtempSync(join(to, '../build-'))
  const app = join(dir, 'Ape-PI.app')
  // Less than the 20 seconds hooks.json gives the start of a chat.
  const until = Date.now() + 14_000
  const plist = join(app, 'Contents/Info.plist')
  try {
    for (const argv of [
      ['/usr/bin/osacompile', '-l', 'JavaScript', '-o', app, join(import.meta.dirname, 'row.js')],
      ['/usr/bin/plutil', '-replace', 'CFBundleIdentifier', '-string', 'com.ape-pi.row', plist],
      ['/usr/bin/plutil', '-replace', 'LSUIElement', '-bool', 'true', plist],
      ['/usr/bin/codesign', '--force', '-s', '-', app],
    ]) {
      if ((await run(argv, { cwd: '/', timeoutMs: Math.max(1, until - Date.now()) })).exitCode !== 0) throw new Error(`${argv[0]} failed`)
    }
    // Only a finished app takes the old one's place.
    const old = join(dir, 'old.app')
    if (existsSync(to)) renameSync(to, old)
    try {
      renameSync(app, to)
    } catch (err) {
      if (existsSync(old)) renameSync(old, to)
      throw err
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** One run at a time for what `file` stands for. Nothing when another run that still lives has it. */
function lock(file: string) {
  for (const _ of [1, 2]) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 })

      return () => rmSync(file, { force: true })
    } catch {
      // An empty one is being written just now, or was left by a run that was stopped there.
      const pid = readJson<number>(file)
      if (pid === undefined ? Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) < 60_000 : isAlive(pid)) return undefined
      // Moved and looked at again: another run may have taken it over since, and then it is given back.
      const moved = `${file}.${process.pid}`
      try {
        renameSync(file, moved)
        if (isAlive(readJson<number>(moved))) {
          renameSync(moved, file)
          return undefined
        }
      } catch {
        return undefined
      }
      rmSync(moved, { force: true })
    }
  }

  return undefined
}

export const rowVersion = () => `${readJson<{ version: string }>(join(import.meta.dirname, '../.codex-plugin/plugin.json'))?.version} ${createHash('sha256').update(readFileSync(join(import.meta.dirname, 'row.js'))).digest('hex').slice(0, 12)}`

/** Starts the row when it is not there. It outlives this run, sits above Codex's chat box, and ends when Codex does. False where there is no Mac screen for it. */
export async function startRow(data: string) {
  if (process.platform !== 'darwin') return false
  const file = join(data, 'row.json')
  const version = rowVersion()
  // After a restart of the Mac the number may be another program's: that one would hold every prompt with nothing on screen.
  const isThere = async () => {
    const now = readJson<{ pid: number; version: string }>(file)
    if (now?.version !== version || !isAlive(now.pid)) return false

    return run(['/bin/ps', '-o', 'comm=', '-p', String(now.pid)], { cwd: '/' }).then(r => r.stdout.trim().endsWith('/Ape-PI.app/Contents/MacOS/applet'), () => false)
  }
  if (await isThere()) return true
  mkdirSync(data, { recursive: true, mode: 0o700 })
  // Codex may have made the folder, open to others.
  chmodSync(data, 0o700)
  // Two chats that start together: one makes the row, the other waits for it.
  const release = lock(join(data, 'row.lock'))
  if (!release) {
    for (let i = 0; i < 80 && !(await isThere()); i++) await sleep(200)

    return isThere()
  }
  try {
    return (await isThere()) || (await launch(data, file, version))
  } finally {
    release()
  }
}

async function launch(data: string, file: string, version: string) {
  const now = readJson<{ version: string }>(file)
  const app = join(data, 'Ape-PI.app')
  try {
    if (now?.version !== version || !existsSync(app)) await buildRow(app)
  } catch {
    return false
  }
  const child = spawn(join(app, 'Contents/MacOS/applet'), [], {
    cwd: '/',
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PLUGIN_DATA: data, APE_PI_LOGO: join(import.meta.dirname, '../assets/logo-light.svg'), APE_PI_NODE: process.execPath, APE_PI_SCRIPT: import.meta.filename },
  })
  child.on('error', () => undefined)
  if (!child.pid) return false
  // An older row sees that it is no longer the one named here, and ends.
  writeJson(file, { pid: child.pid, version })
  child.unref()
  // Where it cannot draw (a login over ssh) it ends at once.
  await sleep(700)

  return child.exitCode === null && child.signalCode === null
}

/** The programs this run was started by, up to the app the prompt was typed in: the row goes over that one. */
async function startedBy() {
  const all = await run(['/bin/ps', '-axo', 'pid=,ppid='], { cwd: '/' }).then(r => new Map(r.stdout.trim().split('\n').map(l => l.trim().split(/\s+/).map(Number) as [number, number])), () => new Map<number, number>())
  const from: number[] = []
  for (let pid: number | undefined = process.ppid; pid && pid > 1 && !from.includes(pid); pid = all.get(pid)) from.push(pid)

  return from
}

/** The row for one chat's prompt. Nothing when no row can be drawn. */
export async function openRow(data: string, session: string, where = '', ai = 'Codex', chats: Chat[] = []): Promise<Row | undefined> {
  if (!(await startRow(data))) return undefined
  return rowChannel(data, session, where, ai, chats, session === 'rough' ? [] : await startedBy())
}

/** The request and reply files of a running row. No process is started here. */
export function rowChannel(data: string, session: string, where: string, ai: string, chats: Chat[], from: number[]): Row {
  // One chat can have two prompts waiting, in the app and in a terminal: each run has its own files.
  const name = session === 'rough' ? session : `${session}-${process.pid}`
  const askFile = join(data, `ask-${name}.json`)
  const answerFile = join(data, `answer-${name}.json`)
  const editFile = join(data, `edit-${name}.json`)
  const at = Date.now()
  // One end for all rounds: Codex stops the hook a little later, and everything would be lost.
  const until = at + ROW_MS
  let isClosed = false
  let id = ''
  const put = async (ask: object) => {
    const before = id
    const mine = (id = `${process.pid}-${Date.now()}-${Math.random()}`)
    writeJson(askFile, { ...ask, id, session: name, where, ai, chats, from, pid: process.pid, at })
    for (; Date.now() < until && !isClosed && id === mine; await sleep(150)) {
      const got = readJson<Choice & { id: string }>(answerFile)
      // Cancel pressed as the rewrite came in still counts.
      if (got && (got.id === mine || (before && got.id === before && got.choice === 'discard'))) return { choice: got.choice, text: got.text, windows: got.windows, to: got.to }
      if (!isAlive(readJson<{ pid: number }>(join(data, 'row.json'))?.pid)) break
    }
    // Nobody pressed anything: what was changed in the box is kept.
    const edit = readJson<{ id: string; text: string }>(editFile)

    return edit?.id === mine ? { choice: 'kept', text: edit.text } : undefined
  }

  return {
    working: () => put({ status: 'working' }),
    ready: (typed, r, warning) => put({ status: 'ready', typed: clean(clip(typed, 300)), text: r.final, saw: r.saw, doubt: [warning, r.doubt].filter(Boolean).join(' '), read: r.kind || r.goal ? `Read as ${KINDS[r.kind] ?? 'a prompt'}${r.goal ? `: ${r.goal}` : '.'}` : '', canPush: r.kind !== 'follow-up' && !pointsBack(typed) }),
    aim: to => void (where = to),
    close: () => {
      isClosed = true
      for (const file of [askFile, answerFile, editFile]) rmSync(file, { force: true })
    },
  }
}

type Rewriter = (typed: string, rows: readonly Said[], cwd: string, settings: Settings, isPush?: boolean) => ReturnType<typeof rewrite>

/** A rewrite and the button that settled it. No button when the row let go, or there is none. */
async function approve(typed: string, rows: readonly Said[], cwd: string, settings: Settings, ai: Rewriter, row?: Row, check?: (pressed: Choice) => Promise<string | undefined>): Promise<{ r?: Rewritten; pressed?: Choice; kept?: string }> {
  // A push starts from what is in the box when the person changed it.
  let source = typed
  let last: Rewritten | undefined
  for (;;) {
    // Cancel can come while the rewrite is made. A row that went away says nothing, and the rewrite is waited for.
    const cancelled = row?.working().then(got => got ?? new Promise<never>(() => undefined))
    let r: Rewritten
    let warning = ''
    try {
      const first = await Promise.race([ai(source, rows, cwd, settings, Boolean(last)), ...(cancelled ? [cancelled] : [])])
      if ('choice' in first) return { pressed: first }
      r = first
      if (last && r.final.trim() === source.trim()) warning = 'Pushing further changed nothing.'
    } catch (err) {
      // A push that fails leaves the rewrite that was there. Cancel pressed just now still counts.
      if (!last) {
        const late = cancelled && (await Promise.race([cancelled, sleep(250)]))
        if (late) return { pressed: late }
        throw err
      }
      r = last
      warning = 'Pushing further failed. This is the rewrite from before.'
    }
    const isSame = !last && r.final.trim() === typed.trim()
    // The row's own box still has to be told to send it. A prompt typed in Codex is on its way already.
    if (isSame && row && check) warning = 'Nothing to improve: this is your prompt as you typed it.'
    else if (isSame) {
      // Cancel pressed just now is found at the row's next look.
      const late = cancelled && (await Promise.race([cancelled, sleep(250)]))

      return { r, pressed: late ? (late as Choice) : { choice: 'unchanged', text: '' } }
    }
    const generated = r.final
    let pressed = await row?.ready(typed, r, warning)
    while (pressed && ['send', 'copy', 'original', 'push', 'new', 'aim'].includes(pressed.choice)) {
      const isOwn = pressed.choice === 'original'
      const no = !isOwn && pressed.text.length > MAX_DELIVERED ? `That is too long to send: ${pressed.text.length} characters, and ${MAX_DELIVERED} fit.` : ['copy', 'push', 'new'].includes(pressed.choice) ? undefined : await check?.(pressed)
      if (!no) break
      r = { ...r, final: pressed.text }
      pressed = await row?.ready(typed, r, no)
    }
    if (pressed?.choice === 'kept') {
      if (!pressed.text.trim()) return { pressed: { choice: 'discard', text: '' } }

      return { r: { ...r, final: pressed.text }, kept: pressed.text }
    }
    if (pressed?.choice !== 'push') return { r, pressed }
    if (pressed.text.trim() && pressed.text.trim() !== generated.trim()) {
      source = pressed.text
      r = { ...r, final: pressed.text }
    }
    last = r
  }
}

// Only a fingerprint of a copied prompt is kept, never its words. A chat box may change the line ends and trim the outside, and nothing else.
const mark = (text: string) => createHash('sha256').update(text.replace(/\r\n?/g, '\n').trim()).digest('hex')
type Approved = { mark: string; session?: string; at: number }
/** Lets one prompt that was approved in the row pass the hook, once: in the chat it was sent to, or in any chat for a copied one. */
const passOnce = (data: string, text: string, session?: string) => {
  const dir = join(data, 'approved')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // The same text copied twice is still one prompt to paste.
  const file = join(dir, `${session ? `${process.pid}-${Date.now()}` : mark(text)}.json`)
  writeJson(file, { mark: mark(text), session, at: Date.now() } satisfies Approved)

  return file
}
const isPassed = (data: string, text: string, session: string) => {
  const dir = join(data, 'approved')
  const all = existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith('.json')).map(n => join(dir, n)) : []
  let found = false
  for (const file of all) {
    const one = readJson<Approved>(file)
    const isOld = !one || Date.now() - one.at > DAY_MS
    const isIt = !found && !isOld && one.mark === mark(text) && (one.session ?? session) === session
    if (!isOld && !isIt) continue
    try {
      // Of two hooks that run at once, only the one that removes it has it.
      rmSync(file)
      found ||= isIt
    } catch {
      // The other one was first.
    }
  }

  return found
}
const copy = async (text: string) => {
  if ((await run(['/usr/bin/pbcopy'], { cwd: '/', stdin: text, env: { LC_CTYPE: 'UTF-8' } })).exitCode !== 0) throw new Error('the clipboard could not be written')
}

export type Chat = { session: string; name: string }
const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')

/** The chat Codex's window shows, by the note Codex keeps of it, which follows a switch within a second. Nothing on a new chat, or when this Codex keeps no such note.
 * The note is not a documented one, and there is one for all windows: with more than one window the row may not use it. */
export async function chatOnScreen(home = codexHome()): Promise<Chat | undefined> {
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(home, '.codex-global-state.sqlite'), { readOnly: true })
    let found: { value: string }[]
    try {
      found = db.prepare("select value from settings where key = 'desktop-last-route-v1'").all() as { value: string }[]
    } finally {
      db.close()
    }
    // The address alone, or in a record of its own after a click in the sidebar.
    const note = found.length === 1 ? JSON.parse(found[0]?.value ?? '') : undefined
    const session = /^\/local\/([0-9a-f-]{36})$/.exec(String(note?.route ?? note))?.[1]
    if (!session) return undefined
    // The name in the window's title. The last line for a chat counts.
    const names = readFileSync(join(home, 'session_index.jsonl'), 'utf8').split('\n').flatMap(l => {
      try {
        const one = JSON.parse(l)

        return one.id === session ? [one.thread_name] : []
      } catch {
        return []
      }
    })
    const name = clean(clip(String(names.at(-1) ?? ''), 60)).trim()

    // A chat that cannot be named to the person gets nothing.
    return name ? { session, name } : undefined
  } catch {
    return undefined
  }
}

/** The files of the chats, each with its chat's id in its name. */
const chatFiles = (home: string) => {
  try {
    return readdirSync(join(home, 'sessions'), { recursive: true }).map(f => join(home, 'sessions', String(f))).filter(f => f.endsWith('.jsonl'))
  } catch {
    return []
  }
}
const chatFile = (session: string, home = codexHome()) => chatFiles(home).find(f => f.endsWith(`${session}.jsonl`))

/** The chats last written in, for the person to pick one by name. */
export function recentChats(home = codexHome(), most = 8): Chat[] {
  const names = new Map<string, string>()
  try {
    for (const line of readFileSync(join(home, 'session_index.jsonl'), 'utf8').split('\n')) {
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        // Half a line costs one chat its name, not all of them.
        continue
      }
      const { id, thread_name } = entry ?? {}
      if (id) names.set(id, clean(clip(String(thread_name ?? ''), 60)).trim())
    }
  } catch {
    // No such file: no names.
  }
  const found: Chat[] = []
  for (const { file, at } of chatFiles(home).map(file => ({ file, at: statSync(file, { throwIfNoEntry: false })?.mtime ?? new Date(0) })).sort((a, b) => b.at.getTime() - a.at.getTime())) {
    if (found.length === most) break
    const session = file.slice(-42, -6)
    const name = names.get(session)
    if (!name || !isWatched(readChat(file))) continue
    // Two chats with one name are told apart by when they were last used.
    let label = name
    if (found.some(c => c.name === name)) {
      const dated = `${name} (${at.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})`
      label = dated
      for (let n = 2; found.some(c => c.name === label); n++) label = `${dated} #${n}`
    }
    found.push({ session, name: label })
  }

  return found
}

/** Codex's own way to put a message in a chat that is open in the app. It runs at once, or after the turn that is running. */
async function queue(session: string, text: string) {
  const done = await run([await findCodex(), 'queue', '--thread', session, `--message=${text}`], { cwd: '/', timeoutMs: 20_000 })
  if (done.exitCode !== 0) throw new Error('Codex did not take the message')
}

/** Codex's own links: a new chat with the text in its box, not sent, or a chat that is there. */
async function openUrl(url: string) {
  if ((await run(['/usr/bin/open', '-b', 'com.openai.codex', url], { cwd: '/', timeoutMs: 10_000 })).exitCode !== 0) throw new Error('Codex did not open the chat')
}

// What improve() reaches for outside this file. The tests give their own.
const world = { open: openRow, copy, queue, openUrl, chats: recentChats, onScreen: chatOnScreen, waitMs: 1_200 }

/** The row's own box: the rewrite goes to the chat that is on screen. Which one that is, is looked up again when the button is pressed: another chat by then gets nothing unasked. Where it is not certain, the person picks a chat, or the text goes in the box of a new one, unsent. */
export async function improve(data: string, ai: Rewriter = rewrite, use: Partial<typeof world> = {}) {
  mkdirSync(data, { recursive: true, mode: 0o700 })
  // One at a time: a second would take the first one's place in the row.
  const release = lock(join(data, 'improve.lock'))
  if (!release) return
  try {
    await improveOne(data, ai, { ...world, ...use })
  } finally {
    release()
  }
}

async function improveOne(data: string, ai: Rewriter, { open, copy, queue, openUrl, chats, onScreen, waitMs }: typeof world) {
  const file = join(data, 'rough.json')
  const rough = readJson<{ typed: string; windows?: number }>(file)
  const typed = rough?.typed ?? ''
  rmSync(file, { force: true })
  if (!typed.trim()) return
  const note = (text: string, isDone = false) => writeJson(join(data, 'note.json'), { text, isDone, at: Date.now() })
  // Codex's note is a little late after a switch: only a chat that is still there a moment later counts.
  const still = async (first?: Chat) => {
    if (!first) return undefined
    await sleep(waitMs)
    const second = await onScreen()

    return first.session === second?.session && first.name === second.name ? second : undefined
  }
  const look = async (windows?: number) => (windows === 1 ? still(await onScreen()) : undefined)
  const settings = readJson<Settings>(join(data, 'settings.json')) ?? {}
  if (settings.isOff) return note('Ape-PI is off. Pick an AI to switch it on.')
  let target = rough?.windows === 1 ? await onScreen() : undefined
  const list = chats()
  const row = await open(data, 'rough', target?.name ?? '', settings.ai === 'claude' ? 'Claude' : 'Codex', list)
  const path = target && chatFile(target.session)
  const chat = path ? readChat(path) : undefined
  // Confirm the route before handing either the chat or the folder to a rewriter.
  let isClosed = false
  let isGone = false
  const rewriter: Rewriter = async (said, rows, cwd, settings, isPush) => {
    if (!isGone && target && !(await still(target))) {
      isGone = true
      target = undefined
      row?.aim('')
    }

    if (isClosed || switchedOff(data, settings)) throw new Error('Ape-PI was stopped')
    return isGone ? ai(said, [], '', settings, isPush) : ai(said, rows, cwd, settings, isPush)
  }
  let isPicked = false
  const check = async (pressed: Choice) => {
    if (pressed.choice === 'aim') {
      const to = list.find(c => c.session === pressed.to)
      if (!to) return 'That chat was not found.'
      target = to
      isPicked = true
      // Pushed further from here, it is written without the chat and the folder it was first meant for.
      isGone = true
      row?.aim(to.name)

      return `This goes to "${to.name}" when you press Send.`
    }
    // A chat the person picked by name is the one they mean, whatever is on screen.
    if (!target || isPicked) return undefined
    if (pressed.windows === 0) {
      // Keep the label and edit, withhold context on Push, and check the route from scratch on the next press.
      isGone = true
      return 'Not sent. Ape-PI is still checking the chat. Check the name and press the button again, or pick a chat.'
    }
    const now = await look(pressed.windows)
    if (now?.session === target.session && now.name === target.name) return undefined
    const before = target.name
    target = now
    isGone = true
    row?.aim(now?.name ?? '')

    return now ? `Not sent: the chat on screen is now "${now.name}". This was written for "${before}". Press Send again to put it in "${now.name}".` : 'Not sent: Ape-PI cannot tell which chat is on screen. Pick the chat, or put this in a new one.'
  }
  try {
    if (typed.length > MAX_CHARS) throw new Error('the prompt is too long')
    const { r, pressed, kept } = await approve(typed, chat?.rows ?? [], chat?.cwd ?? '', settings, rewriter, row, check)
    const original = ['original', 'copy-original', 'unchanged'].includes(pressed?.choice ?? '')
    const text = original ? typed : ['send', 'copy', 'new'].includes(pressed?.choice ?? '') ? pressed?.text.trim() : ''
    const off = switchedOff(data, settings)
    if (r && (!pressed || off)) {
      // Off can arrive while the row is open. Recover the actual edit without reviving a discard.
      const draft = original ? typed : pressed ? pressed.text : kept ?? r.final
      if (pressed?.choice !== 'discard' && draft.trim()) {
        writeJson(join(data, 'draft.json'), { text: draft, at: Date.now() })
        return note(off ? `Ape-PI was switched off. Nothing was sent. Your ${original ? 'original prompt' : 'edit'} is back in this box.` : 'Not sent. Your rewrite is back in this box.')
      }
    }
    if (off) return note('Ape-PI was switched off. Nothing was sent.')
    if (!r || !text) return
    // A prompt that needed no rewrite was shown to nobody, so nobody saw where it would go.
    const isShown = pressed?.windows !== undefined
    // Only a Send button sends. The copy buttons say "copy".
    const isSend = target && isShown && (pressed?.choice === 'send' || pressed?.choice === 'original')
    if (target && isSend) {
      // Codex runs this plugin's hook for a message that is sent this way too: it was rewritten already.
      const pass = passOnce(data, text, target.session)
      const isSent = await queue(target.session, text).then(() => true, err => (err?.killed ? undefined : false))
      if (isSent === undefined) {
        // Stopped for taking too long: Codex may have it already, and a paste would send it twice.
        await copy(text)

        return note(`Codex did not answer, and may have it. Look in "${target.name}" first: if it is not there, press \u2318V and Enter.`, true)
      }
      if (isSent) {
        // One that was picked may not be open: opened, it is seen, and Codex starts on the message.
        if (isPicked) await openUrl(`codex://threads/${target.session}`).catch(() => undefined)

        return note(`Handed to "${target.name}". Codex can take 10 seconds to show it.`, true)
      }
      rmSync(pass, { force: true })
    }
    // An unsent draft must never intercept a later answer to a held prompt in another chat.
    const canPass = countWords(text) >= MIN_WORDS && !sendWithChange.test(text.trim())
    if (pressed?.choice === 'new') {
      const pass = canPass && passOnce(data, text)
      if (await openUrl(`codex://threads/new?prompt=${encodeURIComponent(text)}`).then(() => true, () => false)) return note('It is in the box of a new chat. Press Enter there to send it.', true)
      if (pass) rmSync(pass, { force: true })
    }
    await copy(text)
    // A short one is never rewritten, and a kept "yes" could answer for another prompt.
    if (canPass) passOnce(data, text)
    note(`${isSend || pressed?.choice === 'new' ? 'Codex did not take it, so it is copied' : isShown ? 'Copied' : 'Nothing to improve, so it is copied as you typed it'}. Click in the chat box, press \u2318V, then Enter.`, true)
  } catch (err) {
    note(`That did not work: ${clean(clip(err instanceof Error ? (err.message.split('\n')[0] ?? '') : 'the rewrite failed', 160))}.`)
  } finally {
    isClosed = true
    row?.close()
  }
}

/** What Codex is answered for one prompt. Nothing at all sends the prompt as typed. `ai` and `open` stand in for the rewriter and the row in the tests. */
export async function answer(input: Record<string, unknown>, data: string, ai: Rewriter = rewrite, open = openRow): Promise<object | undefined> {
  const typed = typeof input.prompt === 'string' ? input.prompt : ''
  const session = String(input.session_id ?? '').replace(/[^\w-]/g, '')
  const cwd = typeof input.cwd === 'string' ? input.cwd : ''
  if (!typed.trim() || !session || !data) return undefined
  // A run with nobody at it (codex exec, a subagent, an automation) has no one to answer "send": its prompts are never held.
  const chat = readChat(input.transcript_path)
  if (!chat || !isWatched(chat)) return undefined

  const heldDir = join(data, 'held')
  const held = join(heldDir, `${session}.json`)
  const notice = join(heldDir, `${session}.ended`)
  const fresh = (file: string) => Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) < DAY_MS
  const settingsFile = join(data, 'settings.json')
  const settings = readJson<Settings>(settingsFile) ?? {}
  mkdirSync(heldDir, { recursive: true, mode: 0o700 })

  // The row steps aside while a prompt is typed, and is back now.
  writeJson(join(data, 'prompt.json'), { at: Date.now() })

  // Approved in the row's own box: it was rewritten already, and it is no answer to a prompt that is held here.
  if (isPassed(data, typed, session)) return undefined

  const word = /^\s*ape-?pi(?:\s+([a-z]+))?\s*$/i.exec(typed)
  if (word) {
    const set = word[1]?.toLowerCase() ?? ''
    const change: Settings | undefined =
      set === 'off' ? { isOff: true, generation: randomUUID() } : set === 'on' ? { isOff: false } : Object.hasOwn(STYLES, set) ? { style: set } : set === 'codex' || set === 'claude' ? { ai: set } : set === 'row' || set === 'typed' ? { isTyped: set === 'typed' } : undefined
    const now = { ...settings, ...change }
    if (change) writeJson(settingsFile, now)
    // Erase the text immediately. A stale answer to it must not reach Codex as a new message.
    if (set === 'off' && existsSync(held)) {
      if (fresh(held)) writeJson(notice, { ended: 'off' } satisfies Ended)
      rmSync(held, { force: true })
    }

    return block(`Ape-PI is ${now.isOff ? 'off' : 'on'}. Rewriter: ${now.ai === 'claude' ? 'Claude, which gets your prompt only' : 'Codex, which also gets this chat and the project'}. Style: ${now.style ?? 'sharpen'}. You approve ${now.isTyped ? 'by typing' : 'in the row'}.\n${HELP}`)
  }

  // Only the hook that claims a file by rename can use it. Check the age of the claimed file.
  const take = <T,>(file: string) => {
    const taken = `${file}.${process.pid}`
    try {
      renameSync(file, taken)
    } catch {
      return undefined
    }
    try {
      return fresh(taken) ? readJson<T>(taken) : undefined
    } finally {
      rmSync(taken, { force: true })
    }
  }
  for (const name of readdirSync(heldDir)) {
    const file = join(heldDir, name)
    if (Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > DAY_MS) rmSync(file, { force: true })
  }

  // A return notice is separate from a pending rewrite. A late return must never approve or discard another prompt.
  const said = typed.trim()
  const reply = replyToRewrite(said)
  const ended = take<Ended>(notice)
  const current = (p: Held) => !settings.isOff && p.generation === settings.generation && !switchedOff(data, settings)
  const waiting = block('Nothing was sent. A different rewrite is still waiting in this chat. Review it before you answer again.')
  if (ended && reply) {
    const pending = readJson<Held>(held)
    if (pending && current(pending)) return waiting
    if (pending) {
      // Clear a second stale approval at the same time. A concurrent replacement must survive.
      const claimed = take<Held>(held)
      if (claimed && current(claimed)) {
        if (holdIfFree(held, claimed)) return waiting
        return block(`Nothing was sent. A different rewrite arrived at the same time. Copy it below and submit it again.\n\n${claimed.rewrite}`)
      }
    }
    const why = ended.ended === 'length' ? 'The edit was too long.' : ended.ended === 'overlap' ? 'The rewrite could not be held.' : 'That rewrite ended when Ape-PI was switched off.'
    return block(`${why} Nothing was sent. There is no rewrite to recover with this reply. Check for a newer rewrite before typing your reply again.`)
  }
  const last = take<Held>(held)
  if (last && reply) {
    if (!current(last)) return block('That rewrite ended when Ape-PI was switched off. Nothing was sent. If you meant to reply to Codex, type your reply again.')
    if (reply === 'send') return deliver(`The person read this rewrite of their prompt and approved it by typing "${said}".`, last.rewrite)
    if (reply === 'change') return deliver('The person read this rewrite of their prompt and approved it with the change they typed just now, which wins where the two disagree.', last.rewrite)
    if (reply === 'original') return deliver('The person chose their own prompt over a rewrite of it. This is their prompt.', last.typed)
    return block('Ape-PI: dropped. Nothing was sent.')
  }

  // Commands, $skills and @mentions are Codex's to read. A short reply takes no wait.
  if (settings.isOff || typed.length > MAX_CHARS || countWords(typed) < MIN_WORDS || /^\s*[/!#$]/.test(typed) || /(^|\s)[@$][A-Za-z]/.test(typed)) return undefined

  const row = settings.isTyped ? undefined : await open(data, session, clean(clip(basename(cwd), 40)), settings.ai === 'claude' ? 'Claude' : 'Codex')
  const dropped = block('Ape-PI: dropped. Nothing was sent.')
  // Do not overwrite a newer prompt if an older rewrite finishes late.
  const unsent = (text: string, ended: Ended['ended'] = 'off') => {
    if (!text.trim()) return dropped
    try {
      writeJson(notice, { ended } satisfies Ended)
    } catch {
      return block(`Nothing was sent. Copy the text below and submit it again. Do not reply "send" or "yes". Ape-PI could not save the reminder.\n\n${text}`)
    }
    const why = ended === 'off' ? 'Ape-PI was switched off.' : ended === 'length' ? `That edit exceeds ${MAX_DELIVERED} characters.` : 'This rewrite could not be held.'
    const how = ended === 'length' ? 'Copy the text below, shorten it and submit it again.' : 'Copy the text below and submit it again.'
    return block(`${why} Nothing was sent. ${how} Typing "send" cannot recover this prompt.\n\n${text}`)
  }
  try {
    const active: Rewriter = async (...args) => {
      if (switchedOff(data, settings)) throw new Error('Ape-PI was stopped')
      return ai(...args)
    }
    const { r, pressed, kept } = await approve(typed, chat.rows, cwd, settings, active, row)
    // An explicit choice of the person's own prompt remains valid after Off.
    if (pressed?.choice === 'original') return undefined
    if (switchedOff(data, settings)) {
      if (pressed?.choice === 'discard') return dropped
      return unsent(pressed?.choice === 'send' ? pressed.text : kept ?? typed)
    }
    if (r && r.final.length > MAX_DELIVERED && !pressed) return unsent(kept ?? r.final, 'length')
    // With the box emptied there is nothing to send.
    if (!r || pressed?.choice === 'discard' || (pressed?.choice === 'send' && !pressed.text.trim())) return dropped
    if (pressed?.choice === 'unchanged') return undefined
    if (pressed?.choice === 'send') return deliver('The message above is a rough draft. The person read this rewrite of it, could edit it, and chose to send it in place of the draft. Follow the rewrite.', pressed.text.trim())
    if (!holdIfFree(held, { typed, rewrite: r.final, generation: settings.generation })) return unsent(r.final, 'overlap')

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
    if (switchedOff(data, settings)) return unsent(typed)
    return { systemMessage: `Ape-PI: your prompt went as typed, as ${clean(clip(err instanceof Error ? (err.message.split('\n')[0] ?? '') : 'the rewrite failed', 160))}.` }
  } finally {
    row?.close()
  }
}

if (process.argv[2] === 'improve') {
  await improve(process.env.PLUGIN_DATA ?? '')
  process.exit(0)
} else if (process.argv[1]?.endsWith('ape-pi.ts')) {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const data = process.env.PLUGIN_DATA ?? ''
  let out: object | undefined
  if (input.hook_event_name !== 'SessionStart') out = await answer(input, data)
  // The row is there from the start of a chat, before the first prompt is rewritten.
  else if (data && isWatched(readChat(input.transcript_path)) && !readJson<Settings>(join(data, 'settings.json'))?.isTyped) await startRow(data)
  // The wait for a pressed Cancel may still be open.
  process.stdout.write(out ? JSON.stringify(out) : '', () => process.exit(0))
}
