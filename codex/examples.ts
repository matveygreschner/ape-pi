// The examples both versions are checked on (check/examples.ts), set up on disk the way a Codex session would find them.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { EXAMPLES } from '../check/examples.ts'
import { readChat } from './ape-pi.ts'

const PROJECTS: Record<string, { files: Record<string, string>; names: string[] }> = EXAMPLES.projects
const CHATS: Record<string, { role: string; text: string }[]> = EXAMPLES.chats
const GIT = ['-c', 'user.name=Example', '-c', 'user.email=example@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null']

/** Each example with its project folder and its chat, the chat read back from a file in Codex's own format. */
export const onDisk = () => {
  const work = mkdtempSync(join(tmpdir(), 'ape-pi-examples-'))
  mkdirSync(join(work, 'chessclub'))
  for (const [name, { files, names }] of Object.entries(PROJECTS)) {
    const root = join(work, name)
    for (const [path, text] of [...names.map(n => [n, ''] as const), ...Object.entries(files)]) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'First version']]) execFileSync('git', [...GIT, ...args], { cwd: root })
  }

  return EXAMPLES.prompts.map(p => {
    const path = join(work, `${p.id}.jsonl`)
    const lines = (CHATS[p.chat] ?? []).map(m => ({ type: 'response_item', payload: { type: 'message', role: m.role, content: [{ type: m.role === 'user' ? 'input_text' : 'output_text', text: m.text }] } }))
    writeFileSync(path, [{ type: 'session_meta', payload: { source: 'cli' } }, ...lines].map(line => JSON.stringify(line)).join('\n'))

    return { ...p, cwd: join(work, p.project || 'chessclub'), rows: readChat(path)?.rows ?? [], recorded: EXAMPLES.recorded.filter(x => x.id === p.id) }
  })
}
