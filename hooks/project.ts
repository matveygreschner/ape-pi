import type { EngineInterface, SessionMessage } from 'claude-code'

// What Claude is told about the project a prompt is going to. Only Claude gets it: it already works there.

// A folder that holds one of these is the top of a project.
const MARKS = ['.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Gemfile', 'pom.xml', 'composer.json', 'CLAUDE.md', 'AGENTS.md']
// The only files that are opened, and how much of each is kept. Every other file is a name in a list.
const DOCS: readonly (readonly [string, number])[] = [['CLAUDE.md', 6000], ['AGENTS.md', 4000], ['README.md', 3000], ['package.json', 1500], ['pyproject.toml', 1500], ['Cargo.toml', 1000], ['go.mod', 500], ['Makefile', 1000]]
const SKIPPED = /^(\..*|node_modules|dist|build|out|target|vendor|venv|__pycache__)$/
// Folders that are the system's or Claude Code's own, never the project.
const NOT_A_PROJECT = /^\/(private\/)?(tmp|var)\/|^\/(usr|bin|sbin|etc|opt|dev|System|Library|Applications)\/|\/(\.claude|node_modules|\.git)(\/|$)/

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… (cut)` : text)
const base = (dir: string) => dir.split(/[\\/]/).filter(Boolean).at(-1) ?? dir
// Declared functions, not arrows: Claude Code follows $ past an import into no other kind.
function list($: EngineInterface, dir: string) {
  return $.fs.list(dir).catch(() => [])
}

/** The nearest folder at or above `path` that is a project, never the home folder or anything above it. */
async function projectOf($: EngineInterface, path: string) {
  for (let dir = path; dir.split('/').length > 3; dir = dir.slice(0, dir.lastIndexOf('/'))) {
    if ((await list($, dir)).some(e => MARKS.includes(e.name))) return dir
  }

  return ''
}

/** The projects whose files Claude's latest tool calls named, the most used first. A session can work outside its own folder. */
async function workedIn($: EngineInterface, rows: readonly SessionMessage[], root: string) {
  const home = /^\/(Users|home)\/[^/]+/.exec(root)?.[0] ?? '~'
  const paths = rows
    .flatMap(r => r.toolUses ?? [])
    .slice(-60)
    .flatMap(use => [...JSON.stringify(use.input ?? {}).matchAll(/(?<![\w:/.~])~?(?:\/[\w.@+-]+){2,}/g)].map(m => m[0].replace(/^~/, home)))
    .filter(path => path.startsWith('/') && !NOT_A_PROJECT.test(path))
  const counts = new Map<string, number>()
  for (const path of paths) counts.set(path, (counts.get(path) ?? 0) + 1)
  const uses = new Map<string, number>()
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 25)
  const dirs = await Promise.all(top.map(([path]) => projectOf($, path)))
  dirs.forEach((dir, i) => dir && uses.set(dir, (uses.get(dir) ?? 0) + (top[i]?.[1] ?? 0)))

  return [...uses].sort((a, b) => b[1] - a[1]).map(([dir]) => dir)
}

// A project's own git settings can name a program to run on a file check: that is switched off.
function git($: EngineInterface, dir: string, ...args: string[]) {
  return $.process.run(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', dir, ...args], { timeoutMs: 4_000 }).then(
    r => (r.exitCode === 0 ? r.stdout.trim() : ''),
    () => '',
  )
}

/** The project's file names. Outside git: the folder and one level below it. */
async function filesOf($: EngineInterface, dir: string) {
  const tracked = await git($, dir, 'ls-files', '--cached', '--others', '--exclude-standard')
  if (tracked) return tracked.split('\n')
  const entries = (await list($, dir)).filter(e => !SKIPPED.test(e.name))
  const inner = await Promise.all(
    entries.map(async e => (e.kind === 'dir' ? (await list($, `${dir}/${e.name}`)).filter(x => !SKIPPED.test(x.name)).slice(0, 12).map(x => `${e.name}/${x.name}`) : [e.name])),
  )

  return inner.flat()
}

async function describe($: EngineInterface, dir: string, why: string, words: readonly string[], isMain: boolean) {
  const here = await list($, dir)
  const share = isMain ? 1 : 0.4
  const [docs, files, commits, changed] = await Promise.all([
    Promise.all(
      DOCS.map(async ([name, max]) => {
        // A plain file only: a link could lead to any file on the computer.
        if (!here.some(e => e.name === name && e.kind === 'file')) return ''
        const text = (await $.fs.read(`${dir}/${name}`).catch(() => '')).trim()

        return text && `${name}:\n${cut(text, max * share)}`
      }),
    ),
    filesOf($, dir),
    git($, dir, 'log', '-8', '--no-show-signature', '--format=%s'),
    git($, dir, 'status', '--short'),
  ])
  const hits = files.filter(f => words.some(w => f.toLowerCase().includes(w))).slice(0, 40)
  const rest = files.filter(f => !hits.includes(f)).sort((a, b) => a.split('/').length - b.split('/').length)
  const shown = rest.slice(0, 150 * share)

  return [
    `Project ${base(dir)}, at ${dir} (${why})`,
    ...docs,
    commits && `Latest commits:\n${cut(commits, 800)}`,
    changed && `Changed and not committed:\n${cut(changed, 800)}`,
    hits.length > 0 && `Files whose names match the rough prompt:\n${hits.join('\n')}`,
    shown.length > 0 && `${hits.length > 0 ? 'Other files' : 'Files'}:\n${shown.join('\n')}${rest.length > shown.length ? `\n(${rest.length - shown.length} more)` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** What Claude is told about where `text` is going, and the names of those projects for the row. Empty when nothing can be read. */
export async function projectBrief($: EngineInterface, rows: readonly SessionMessage[], text: string) {
  const root = (await $.session.root().catch(() => '')).replace(/(.)\/$/, '$1')
  if (!root) return { brief: '', names: [] as string[] }
  const said = text.toLowerCase()
  const words = [...new Set(said.match(/[a-z0-9_-]{4,}/g) ?? [])]
  const named = (await list($, root)).filter(e => e.kind === 'dir' && e.name.length > 3 && !SKIPPED.test(e.name) && words.includes(e.name.toLowerCase())).map(e => `${root}/${e.name}`)
  const worked = await workedIn($, rows, root)
  const others = [...new Set([...named, ...worked])].filter(dir => dir !== root)
  // The session's folder leads when the work is there; the project worked in or named leads otherwise.
  const places = named.length === 0 && (worked.length === 0 || worked[0] === root) ? [root, ...others.slice(0, 1)] : [...others.slice(0, 2), root]
  const why = (dir: string) => (named.includes(dir) ? 'named in the rough prompt' : dir === root ? 'the folder this session runs in' : 'this chat has been working here')
  const parts = await Promise.all(places.map((dir, i) => describe($, dir, why(dir), words, i === 0)))

  return { brief: parts.join('\n\n---\n\n').replace(/<\/?(project|chat)>/gi, ''), names: places.map(base) }
}
