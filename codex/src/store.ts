// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PROVIDERS, type Provider } from './providers'
import { holdsKey } from '@hooks/criteria'
import { STYLES } from '@hooks/instructions'
import { TARGETS, type Asked, type Target } from './words'

// Settings, refused skills and plain counts, in one small file on this computer. No prompt or rewrite is kept in it.
// Windows ignores the file modes below. There the files get the access rules of the person's own user folder.
export const DIR = process.env.APE_PI_HOME || join(homedir(), '.ape-pi-panel')
const FILE = join(DIR, 'panel.json')
const REPLIES = join(DIR, 'replies')

export const ENDS = ['sent', 'edited', 'original', 'discarded', 'pushed', 'failed', 'cancelled'] as const
export type End = (typeof ENDS)[number]
export type Settings = { by: Provider; model: string; target: Target; style: string; skills: boolean }
type Counts = Record<string, Partial<Record<End, number>>>
export type Saved = Settings & { refused: string[]; counts: Counts; since: string }

export const validModel = (v: string) => /^[a-zA-Z0-9_./:+@-]{0,160}$/.test(v) && !holdsKey(v)
const oneOf = <T extends string>(v: unknown, all: readonly T[], or: T) => (all.includes(v as T) ? (v as T) : or)
/** Whatever the file holds, only values the panel knows come out of it. */
export function load(): Saved & { damaged?: boolean } {
  let v: Record<string, unknown> = {}
  let damaged = false
  try {
    v = JSON.parse(readFileSync(FILE, 'utf8')) ?? {}
  } catch (err) {
    damaged = (err as NodeJS.ErrnoException).code !== 'ENOENT'
  }
  const counts: Counts = {}
  for (const [kind, ends] of Object.entries((v.counts as Counts) ?? {})) counts[kind] = Object.fromEntries(ENDS.map(e => [e, Number(ends?.[e]) || 0]))

  return {
    by: oneOf(v.by, Object.keys(PROVIDERS) as Provider[], 'codex'),
    model: typeof v.model === 'string' && validModel(v.model) ? v.model : '',
    target: oneOf(v.target, Object.keys(TARGETS) as Target[], 'codex'),
    style: oneOf(v.style, Object.keys(STYLES), 'sharpen'),
    skills: !damaged && v.skills !== false,
    ...(damaged && { damaged }),
    refused: Array.isArray(v.refused) ? v.refused.filter(x => typeof x === 'string') : [],
    counts,
    since: typeof v.since === 'string' ? v.since : '',
  }
}
export function save(change: Partial<Saved>) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const { damaged, ...saved } = load()
  const next = { ...saved, ...change }
  // Whole or not at all: a write that is cut off leaves the old file.
  writeFileSync(`${FILE}.${process.pid}`, JSON.stringify(next), { mode: 0o600 })
  if (damaged) renameSync(FILE, `${FILE}.damaged`)
  renameSync(`${FILE}.${process.pid}`, FILE)

  return next
}
export function count(kind: string, end: End) {
  const { counts, since } = load()
  const of = counts[kind] ?? {}
  save({ counts: { ...counts, [kind]: { ...of, [end]: (of[end] ?? 0) + 1 } }, since: since || new Date().toLocaleDateString('en-CA') })
}

// The panel and chat may use different server processes. Only the initiating
// panel creates a mailbox. The original prompt stays in that process.
export const CHAT_MS = 5 * 60_000
export const RESULT_MS = 60 * 60_000
const mailbox = (id: string) => join(REPLIES, `${id}.pending`)
export function registerPending(id: string, { target, style, push, skills, narrow }: Asked) {
  mkdirSync(REPLIES, { recursive: true, mode: 0o700 })
  mkdirSync(mailbox(id), { mode: 0o700 })
  const snapshot = { target, style, push, skills, narrow, expires: Date.now() + CHAT_MS }
  writeFileSync(join(mailbox(id), 'request'), JSON.stringify(snapshot), { flag: 'wx', mode: 0o600 })
}
export function pendingRules(id: string): Asked {
  try {
    const snapshot = JSON.parse(readFileSync(join(mailbox(id), 'request'), 'utf8'))
    if (snapshot.expires > Date.now()) return snapshot
  } catch {}
  throw new Error('No active rewrite for this id. Ask the person to press Improve again.')
}
export function leaveReply(id: string, reply: string) {
  pendingRules(id)
  // Exclusive create makes the first delivery win, even across processes.
  // Publish only after the whole answer has been written.
  try {
    writeFileSync(join(mailbox(id), 'answer'), reply, { flag: 'wx', mode: 0o600 })
    writeFileSync(join(mailbox(id), 'ready'), '', { flag: 'wx', mode: 0o600 })
  } catch {
    throw new Error('This rewrite was already delivered or could not be saved. Check the panel.')
  }
}
export function takeReply(id: string) {
  const ready = statSync(join(mailbox(id), 'ready'), { throwIfNoEntry: false })
  if (!ready) {
    pendingRules(id)
    return undefined
  }
  return { at: ready.mtimeMs, text: readFileSync(join(mailbox(id), 'answer'), 'utf8') }
}
export function closePending(id: string) {
  rmSync(mailbox(id), { recursive: true, force: true })
}

// Reap abandoned mail after a crash or panel reload. A second server may
// already have cleared a mailbox by the time this one reaches it.
export function sweepReplies() {
  let names: string[]
  try { names = readdirSync(REPLIES) } catch { return }
  for (const name of names) {
    if (!/^[a-f0-9]{24}(?:\.pending|\.part)?$/.test(name)) continue
    const path = join(REPLIES, name)
    try {
      const request = name.endsWith('.pending') ? statSync(join(path, 'request'), { throwIfNoEntry: false }) : undefined
      if (Date.now() - (request ?? statSync(path)).mtimeMs < CHAT_MS) continue
      const ready = request && statSync(join(path, 'ready'), { throwIfNoEntry: false })
      if (ready && Date.now() - ready.mtimeMs < RESULT_MS) continue
      if (name.endsWith('.pending')) closePending(name.slice(0, 24))
      else rmSync(path, { force: true }) // Legacy single-file replies.
    } catch {}
  }
}
