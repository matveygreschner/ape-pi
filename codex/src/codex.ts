// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { spawn } from 'node:child_process'

// The person's own ChatGPT plan, through the Codex program that comes with the ChatGPT app. No key, and nothing to sign in to twice.
// shortcut: on Windows `codex` is a .cmd file that this cannot start, so the panel falls back to the open chat there. Add it when someone can test on Windows.
const PLACES = process.env.APE_PI_CODEX ? [process.env.APE_PI_CODEX] : ['codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', '/opt/homebrew/bin/codex', '/usr/local/bin/codex']
const MOST = 400_000
export const CODEX_MS = 90_000

type Ran = { code: number; out: string }
/** Runs `bin` in a fixed folder: a program named codex inside a project is not this one. */
function run(bin: string, args: string[], stdin: string, ms: number, signal?: AbortSignal) {
  return new Promise<Ran>((resolve, reject) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^APE_PI_.*_API_KEY$/i.test(k)))
    const child = spawn(bin, args, { env, cwd: '/', stdio: ['pipe', 'pipe', 'ignore'], timeout: ms, ...(signal ? { signal } : {}) })
    let out = ''
    child.stdout.setEncoding('utf8').on('data', (s: string) => {
      out += s
      if (out.length > MOST) child.kill()
    })
    child.on('error', reject)
    child.on('close', code => resolve({ code: code ?? -1, out }))
    // A program that ends before it has read everything closes the pipe. Its exit code says what happened.
    child.stdin.on('error', () => {})
    child.stdin.end(stdin)
  })
}

let found: string | undefined
async function findCodex() {
  for (const bin of PLACES) if (!found && (await run(bin, ['--version'], '', 10_000).then(r => r.code === 0, () => false))) found = bin

  return found
}

/** Runs Codex, or answers nothing when it is not on this computer. One that was moved or removed since it was found is looked for once more. */
async function runCodex(args: string[], stdin: string, ms: number, signal?: AbortSignal) {
  for (let tries = 0; tries < 2; tries++) {
    const bin = await findCodex()
    if (!bin) return undefined
    try {
      return await run(bin, args, stdin, ms, signal)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      found = undefined
    }
  }
  return undefined
}

export async function codexStatus(): Promise<'ok' | 'signed-out' | 'missing'> {
  const done = await runCodex(['login', 'status'], '', 10_000).catch(() => ({ code: -1 }))
  if (!done) return 'missing'

  return done.code === 0 ? 'ok' : 'signed-out'
}

/** One answer. No shell, web or plugins, and no project folder: Codex gets this text only. */
export async function askCodex(system: string, text: string, signal?: AbortSignal, ms = CODEX_MS) {
  const done = await runCodex([
    'exec', '-s', 'read-only', '--ephemeral', '--color', 'never', '--skip-git-repo-check',
    '--ignore-user-config', '--ignore-rules', '--disable', 'shell_tool', '--disable', 'unified_exec',
    '--disable', 'view_image', '--disable', 'apps', '-c', 'web_search="disabled"', '-',
  ], `${system}\n\nThe prompt:\n\n${text}`, ms, signal)
  if (!done) throw new Error('Codex was not found on this computer. Pick "This chat" instead.')
  if (done.code !== 0) throw new Error('Codex gave no answer. It may be signed out, out of usage for now, or too slow. Try again, or pick "This chat".')

  return done.out
}
