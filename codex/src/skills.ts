// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { findSkill as find, installSkill as install, skillPage, warningPage } from '@hooks/skills'
import { parseLookup, discover } from './discovery'
import { holdsKey } from '@hooks/criteria'
import { badOnWindows } from '@hooks/windows'

// The search, the bars a skill has to pass and the pick are the Claude Code plugin's own code (hooks/skills.ts). This file gives that code what it asks its
// engine for, with local name matching, and puts the skill where Codex and the ChatGPT desktop app read skills.

export type Found = { partial?: boolean; stars?: number; source: string; name: string; installs: number; about: string; words: string; warning?: string; page: string; warningPage?: string }

const mine = () => join(homedir(), '.agents', 'skills')
// `.codex/skills` is the older place. Codex still reads it.
const places = () => [mine(), join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills')]
export const installed = () => places().flatMap(dir => (existsSync(dir) ? readdirSync(dir) : []))

async function fetchText(url: string, { timeoutMs = 5_000, signal }: {timeoutMs?: number; signal?: AbortSignal} = {}) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })

  return { ok: res.ok, status: res.status, text: await res.text() }
}

// Feed the ranked list through the same audit, description and star checks as
// automatic suggestions. Cache within one search only. Installation rechecks.
export async function browseSkills(input: string, refused: readonly string[], signal: AbortSignal): Promise<Found[]> {
  const lookup = parseLookup(input)
  if (!lookup) throw Error('Use up to four public keywords, optionally after @owner.')
  const { words } = lookup
  const { exact, skills } = await discover(lookup,signal)
  const skip = new Set([...refused, ...installed()])
  const cache = new Map<string, ReturnType<typeof fetchText>>()
  const stars = new Map<string,number>()
  const http = {
    async fetch(url: string) {
      signal.throwIfAborted()
      if (url.startsWith('https://skills.sh/api/search?')) {
        return { ok:true, status:200, text:JSON.stringify({skills}) }
      }
      if (!cache.has(url)) cache.set(url,fetchText(url, { signal }))
      const res = await cache.get(url)!
      if (res.ok && url.startsWith('https://api.github.com/repos/')) {
        stars.set(url.slice('https://api.github.com/repos/'.length),Number(JSON.parse(res.text).stargazers_count))
      }
      return res
    },
  }
  const matches: Found[] = []
  // Pick the first remaining eligible entry in catalog order, not just
  // literal name matches. The public index also searches descriptions.
  while (matches.length < 3 && skills.some(h => !skip.has(h.skillId))) {
    let first = true
    const engine = { http, model: { async complete({prompt}: {prompt:string}) {
      const text = first ? words : prompt.startsWith('<prompt>') ? '1' : 'none'
      first = false
      return { isAnswered: true, text }
    } } }
    const item = await find(engine as never, words, skip)
    signal.throwIfAborted()
    if (!item || skip.has(item.name)) break
    skip.add(item.name)
    matches.push({ ...item, partial: !exact.has(item.source + '/' + item.name), stars: stars.get(item.source),
      page:skillPage(item as never), ...(item.warning ? {warningPage:warningPage(item as never)} : {}) })
  }
  return matches
}

/** Keep a single result and a narrower name check for automatic suggestions. */
export async function findSkill(prompt: string, words: string, refused: readonly string[], signal: AbortSignal) {
  if (!parseLookup(words) || holdsKey(prompt)) return undefined
  const terms = words.toLowerCase().split(' ')
  return (await browseSkills(words,refused,signal)).find(s => terms.some(t => s.name.split('-').includes(t)))
}

const MOST_FILES = 200
const MOST_CHARS = 5_000_000
/** The files skills.sh holds for a skill, checked. Its audits are about these, so they are written as they are and no installer is run. */
export function checkFiles(files: unknown, name: string, windows = process.platform === 'win32'): { path: string; contents: string }[] {
  if (!Array.isArray(files) || files.length === 0 || files.length > MOST_FILES) throw new Error('bad list')
  let size = 0
  for (const f of files) {
    if (typeof f?.path !== 'string' || typeof f.contents !== 'string') throw new Error('bad file')
    size += f.contents.length
    // Plain relative paths only: no "..", no root, no drive, no backslash, no control character.
    if (f.path.length > 300 || /[\\:\u0000-\u001f]/.test(f.path) || f.path.split('/').some((part: string) => part === '' || part === '.' || part === '..' || (windows && badOnWindows(part)))) throw new Error('bad path')
  }
  // It has to be the skill that was offered: skills.sh can hand out another one since the search.
  const [before, front, body] = (files.find(f => f.path === 'SKILL.md')?.contents ?? '').split(/^---[ \t]*\r?$/m, 3)
  const names = front?.match(/^["']?name["']?[ \t]*:.*$/gm) ?? []
  const own = names.length === 1 && /^name:[ \t]*(["']?)([\w-]+)\1[ \t]*\r?$/.exec(names[0]!)?.[2]
  if (size > MOST_CHARS || before !== '' || body === undefined || own !== name || (windows && badOnWindows(name))) throw new Error('bad skill')

  return files
}

const UNFIT = 'The copy on skills.sh did not pass the file checks, so nothing was saved.'
async function put(source: string, name: string) {
  const to = join(mine(), name)
  if (installed().includes(name) || lstatSync(to, { throwIfNoEntry: false })) return { exitCode: 71, stdout: '' }
  const res = await fetchText(`https://skills.sh/api/download/${source}/${name}`, { timeoutMs: 30_000 })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  let files
  try {
    files = checkFiles(JSON.parse(res.text).files, name)
  } catch {
    throw new Error(UNFIT)
  }
  // Written beside the skills and moved in whole, so one that is cut off leaves no half skill behind.
  const part = join(homedir(), '.agents', `.ape-pi-${randomBytes(6).toString('hex')}`)
  try {
    for (const f of files) {
      mkdirSync(dirname(join(part, f.path)), { recursive: true })
      writeFileSync(join(part, f.path), f.contents, { flag: 'wx' })
    }
    mkdirSync(mine(), { recursive: true })
    renameSync(part, to)
  } finally {
    rmSync(part, { recursive: true, force: true })
  }

  return { exitCode: 0, stdout: join(to, 'SKILL.md') }
}

/** Reads the audits again, then saves the skill. Answers the line that tells Codex to use it. */
export async function installSkill(s: Found) {
  let unfit = false
  const engine = {
    http: { fetch: fetchText },
    // The shared code hands over its own install script for Claude Code: sh, -c, script, sh, source, name, then for its own skills.sh copy an empty source and
    // file paths. Only the source and the name are used. `put` already reads skills.sh, so that second try is refused.
    process: { run: async ([, , , , source, name]: string[]) => {
      if (!source || !name) throw new Error('no source')
      return put(source, name).catch(err => { unfit = err.message === UNFIT; throw err })
    } },
  }
  // The shared code turns every failed run into "try again", which would not help here.
  await install(engine as never, s as never).catch(err => { throw unfit ? new Error(UNFIT) : err })

  return `Use the $${s.name} skill for this.`
}
