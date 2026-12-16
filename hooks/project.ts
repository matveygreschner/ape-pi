import type { EngineInterface, SessionMessage } from 'claude-code'

import { untag } from './chat'

// What Claude is told about the project a prompt is going to. Only Claude gets it: it already works there.

// A folder that holds one of these is the top of a project.
const MARKS = ['.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Gemfile', 'pom.xml', 'composer.json', 'CLAUDE.md', 'AGENTS.md']
// The only files that are opened, and how much of each is kept. Every other file is a name in a list.
const DOCS: readonly (readonly [string, number])[] = [['CLAUDE.md', 6000], ['AGENTS.md', 4000], ['README.md', 3000], ['package.json', 1500], ['pyproject.toml', 1500], ['Cargo.toml', 1000], ['go.mod', 500]]
// What a rewrite most often gets wrong when it is missing: said out loud, so it is not made up.
// A build file of a kind that is not read (Makefile, Package.swift, build.gradle) still counts as one being there.
const EXPECTED: readonly (readonly [string, RegExp])[] = [
  ['CLAUDE.md or AGENTS.md', /^(CLAUDE|AGENTS)\.md$/],
  ['README.md', /^README\.md$/i],
  ['package file', /^(package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|Gemfile|pom\.xml|composer\.json|Makefile|Package\.swift|(build|settings)\.gradle(\.kts)?|CMakeLists\.txt|mix\.exs|deno\.jsonc?|pubspec\.yaml|setup\.(py|cfg)|Pipfile|build\.sbt|justfile|BUILD(\.bazel)?|flake\.nix|.+\.(csproj|sln|cabal|gemspec))$/i],
]
// Not listed: hidden and generated folders, and a name with a line break in it, which would read as lines of its own.
const SKIPPED = /^(\..*|node_modules|dist|build|out|target|vendor|venv|__pycache__)$|[\u0000-\u001f\u007f]/
// Not listed either, whether git or the folder gives the names: a file or folder with one of the usual names for what holds a key or a password.
// A list of names is never complete, and it is names only. env.ts and env.d.ts are source files, and stay.
const SECRET = /^\.env|\.env$|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|ppk|tfvars|tfstate)$|^\.(npmrc|netrc|pypirc|pgpass|htpasswd)$|(^|[._-])(secrets?|credentials?)([._-]|$)|service[-_]?account/i
// Folders that are the system's or Claude Code's own, or where other people's packages are kept, never the project. A worktree under .claude/worktrees is one.
const NOT_A_PROJECT = /^\/(private\/)?(tmp|var)\/|^\/(usr|bin|sbin|etc|opt|dev|System|Library|Applications)\/|\/(\.claude(?!\/worktrees\/[^/]+)|node_modules|\.git|site-packages|\.cargo|\.rustup|\.npm|\.m2|\.gem|go\/pkg\/mod|\.vscode\/extensions|\.bun|\.deno|\.cache|\.pnpm-store|\.yarn|\.nvm|\.pyenv|\.rbenv|\.gradle|\.nuget|Library\/Caches)(\/|$)/i

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… (cut)` : text)
const base = (dir: string) => dir.split(/[\\/]/).filter(Boolean).at(-1) ?? dir
// The home folder, what is above it, and the folders a person keeps their own files in are never a project: a stray package.json in Downloads or at the top of a cloud drive does not make one. A Mac finds /users/me too.
const TOO_HIGH = /^\/(Users|home|My Drive|Shared drives)$|^\/((Users|home)\/[^/]+|root)(\/(Desktop|Documents|Downloads|Library|Pictures|Movies|Music|Public|Applications|Dropbox[^/]*|OneDrive[^/]*(\/(Desktop|Documents|Pictures))?|Google Drive(\/(My Drive|Shared drives))?|iCloud Drive[^/]*|Library\/Mobile Documents(\/[^/]+)?|Library\/CloudStorage(\/[^/]+(\/(My Drive|Shared drives|Desktop|Documents|Pictures))?)?))?$/i
// A link is not a path, though it may hold one.
const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi
// A path, absolute or under ~. In quotes it may hold spaces.
const PATH = /(?<![\w:/.~])~?(?:\/+[\w.@+-]+)+/g
const QUOTED = /["'`](~?\/[^"'`\n]+)["'`]/g
// A path with no slash in front, such as src/app/main.ts. A date or a fraction is not one.
const RELATIVE = /(?<![\w:/.~@+-])(?=[\d.@+-]*[A-Za-z_])[\w.@+-]+(?:\/[\w.@+-]+)+/g
const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? []
const pathsIn = (text: string) => ((plain: string) => [...[...plain.matchAll(QUOTED)].map(m => m[1] ?? ''), ...(plain.replace(QUOTED, ' ').match(PATH) ?? [])])(text.replace(URL, ' '))
// One spelling for a path: "/Users/me//x" and "/Users/me/x/.." would get past the check for the home folder.
const whole = (paths: readonly string[], home: string) =>
  paths
    .map(path => path.replace(/^~/, home).split('/'))
    .filter(parts => parts[0] === '' && !parts.includes('.') && !parts.includes('..'))
    .map(parts => `/${parts.filter(Boolean).join('/')}`.replace(/[./]+$/, ''))
    .filter(path => path.length > 1 && !NOT_A_PROJECT.test(flatten(path)))
// Every text in a tool call's input, with the name of the field it is in.
const leaves = (value: unknown, key = ''): (readonly [string, string])[] =>
  typeof value === 'string' ? [[key, value]] : value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => leaves(v, Array.isArray(value) ? key : k)) : []
// The names whose words stand side by side in what was said: "kite ad" is kite-ad. The longest name wins and a word counts once, so "tea shop video" is not tea-shop too.
const mentioned = (said: readonly string[], names: readonly string[]) => {
  const taken = new Set<number>()

  return [...names]
    .sort((a, b) => tokens(b).length - tokens(a).length)
    .filter(name => {
      const t = tokens(name)
      // A short one-word name is too often just a word.
      if (t.length === 0 || (t.length === 1 && name.length < 4)) return false
      const at = said.findIndex((_, i) => t.every((w, j) => said[i + j] === w && !taken.has(i + j)))
      t.forEach((_, j) => at >= 0 && taken.add(at + j))

      return at >= 0
    })
}
// A README's logo and badge lines say nothing about the project.
const prose = (text: string) => text.split('\n').filter(line => !/^\s*(<[^>]+>\s*)+$|^\s*(\[?!\[[^\]]*\]\([^)]*\)\]?(\([^)]*\))?\s*)+$/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim()
// The file names closest to the rough prompt. A word found in few names says more than one found in most, and a file near the top comes before its deeper copies.
const closest = (files: readonly string[], text: string) => {
  const words = [...new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])]
  // EndCard.tsx is "end card" as well as "endcard".
  const parts = files.map(file => [...tokens(file), ...tokens(file.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))])
  // "test" is also "tests". Any longer ending is another word: "make" is not Makefile.
  const has = (part: readonly string[], word: string) => part.some(x => x === word || (word.length > 3 && (x === `${word}s` || x === `${word}es`)))
  const weight = new Map(words.map(word => [word, Math.log((files.length + 1) / (parts.filter(part => has(part, word)).length + 0.5))] as const))

  return files
    .map((file, i) => ({ file, score: words.reduce((sum, word) => sum + (has(parts[i] ?? [], word) ? (weight.get(word) ?? 0) : 0), 0) - 0.15 * file.split('/').length }))
    .filter(x => x.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .map(x => x.file)
}
// Declared functions, not arrows: Claude Code follows $ past an import into no other kind.
function list($: EngineInterface, dir: string) {
  return $.fs.list(dir).catch(() => [])
}

/** The nearest folder at or above `path` that is a project, never the home folder or anything above it. */
// On Windows a path is C:\Users\name\project, which Linux on the same computer sees as /mnt/c/Users/name/project. On a Mac, /Volumes/Macintosh HD/Users is /Users again.
// Where /home is a link to /var/home, a home folder is /var/home/name.
function flatten(dir: string) {
  return dir
    .replace(/^[A-Za-z]:/, '')
    .replace(/\\/g, '/')
    .replace(/^\/Volumes\/[^/]+(?=\/(Users|home)(\/|$))/i, '')
    .replace(/^\/mnt\/[a-z](?=\/Users(\/|$))/i, '')
    .replace(/^\/var(?=\/home(\/|$))/, '')
}
// Claude Code's own folder holds a CLAUDE.md, and every chat ever had: a session inside it does not make it a project.
const isOff = (flat: string) => flat.length < 2 || !flat.startsWith('/') || TOO_HIGH.test(flat) || /\/\.claude$/i.test(flat)
async function projectOf($: EngineInterface, path: string) {
  for (let dir = path; ; dir = dir.slice(0, dir.startsWith('/') ? dir.lastIndexOf('/') : Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\')))) {
    if (isOff(flatten(dir))) return ''
    // A folder that only has a mark's name is no mark, but .git is a folder. A link named .git is no mark: it says nothing about this folder.
    if ((await list($, dir)).some(e => MARKS.includes(e.name) && (e.name === '.git' ? e.kind !== 'other' : e.kind !== 'dir'))) {
      // A link is judged by where it lands: one that leads to the home folder, to Claude Code's own or to a folder of packages is no project either.
      // Nor is a folder whose place cannot be told. A session started inside one of those places is the person's own choice, and stays.
      const real = flatten((await $.fs.stat(dir, { resolve: true }).then(s => s.realPath, () => undefined)) ?? '')

      return isOff(real) || (!NOT_A_PROJECT.test(flatten(dir)) && NOT_A_PROJECT.test(real)) ? '' : dir
    }
  }
}

/** The projects whose files Claude's latest tool calls named: in how many calls, and how much that weighs when a newer call counts for more. A session can work outside its own folder. */
async function workedIn($: EngineInterface, rows: readonly SessionMessage[], home: string) {
  // A field that holds a path is taken whole, as it may have spaces in it. A command is searched for paths.
  const calls = rows
    .flatMap(r => r.toolUses ?? [])
    .slice(-60)
    .reverse()
    .map(use => leaves(use.input).flatMap(([key, value]) => (/paths?$/.test(key) ? [value] : pathsIn(value))))
    .map(paths => [...new Set(whole(paths, home))])
  const paths = [...new Set(calls.flat())].slice(0, 40)
  const tops = new Map(await Promise.all(paths.map(async path => [path, await projectOf($, path)] as const)))
  const uses = new Map<string, { calls: number; weight: number }>()
  // One call counts once for a project, however many of its paths it names: a single `ls` is not work. The chat may have moved on, so the newest call weighs most.
  calls.forEach((call, i) => {
    for (const dir of new Set(call.map(path => tops.get(path) ?? ''))) {
      const u = uses.get(dir) ?? { calls: 0, weight: 0 }
      if (dir) uses.set(dir, { calls: u.calls + 1, weight: u.weight + 10 / (10 + i) })
    }
  })

  return uses
}

// Only names and commit subjects are asked for. `git status` is not run: it opens files to compare them, and can run a program the repository's own settings name.
// Nothing comes back when git fails or is not there. Git is told never to fetch what a repository lacks.
function git($: EngineInterface, dir: string, ...args: string[]) {
  return $.process.run(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-C', dir, ...args], { timeoutMs: 4_000, env: { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' } }).then(
    r => (r.exitCode === 0 ? r.stdout.trim() : undefined),
    () => undefined,
  )
}

/** The project's file names. Outside git: the folder and two levels below it. */
async function filesOf($: EngineInterface, dir: string, hasGit: boolean) {
  const tracked = hasGit ? await git($, dir, 'ls-files', '--cached', '--others', '--exclude-standard') : undefined
  // What git answers stands, even when it is nothing: walking the folder would list the files it ignores.
  // Git puts a name with a line break, a tab or a quote in it between quotes: those are not listed.
  if (tracked !== undefined) return tracked ? tracked.split('\n').filter(name => !name.startsWith('"') && !name.split('/').some(part => SECRET.test(part))) : []
  const names: string[] = []
  let folders = ['']
  for (let depth = 0; depth < 3 && folders.length > 0; depth++) {
    const found = (await Promise.all(folders.map(async at => (await list($, `${dir}${at && '/'}${at}`)).filter(e => !SKIPPED.test(e.name) && !SECRET.test(e.name)).slice(0, 300).map(e => ({ name: `${at}${at && '/'}${e.name}`, isDir: e.kind === 'dir' })))))
      .flat()
    names.push(...found.filter(e => !e.isDir).map(e => e.name))
    folders = found.filter(e => e.isDir).map(e => e.name).slice(0, 60)
  }

  return names
}

async function describe($: EngineInterface, dir: string, why: string, text: string, isMain: boolean) {
  const here = await list($, dir)
  const share = isMain ? 1 : 0.4
  // Only a folder with its own .git is asked: git would answer for a repository above it. A link named .git is not one: git would answer for wherever it leads.
  const hasGit = here.some(e => e.name === '.git' && e.kind !== 'other')
  // A plain file only: a link could lead to any file on the computer. A README is read however its name is spelled.
  const plain = (name: string) => here.find(e => e.kind === 'file' && (e.name === name || (name === 'README.md' && e.name.toLowerCase() === 'readme.md')))?.name
  const [docs, files, commits] = await Promise.all([
    Promise.all(
      DOCS.map(async ([name, max]) => {
        const real = plain(name)
        // AGENTS.md is read where there is no CLAUDE.md.
        if (!real || (name === 'AGENTS.md' && plain('CLAUDE.md'))) return ''
        const read = (await $.fs.read(`${dir}/${real}`).catch(() => '')).trim()
        const said = name === 'README.md' ? prose(read) : read

        return said && `${real}:\n${cut(said, max * share)}`
      }),
    ),
    filesOf($, dir, hasGit),
    hasGit ? git($, dir, 'log', '-8', '--no-show-signature', '--no-mailmap', '--format=%s') : undefined,
  ])
  const named = files.filter(f => !/(^|\/)(~\$|\.DS_Store$)/.test(f))
  const hits = closest(named, text).slice(0, 15)
  const rest = named.filter(f => !hits.includes(f)).sort((a, b) => a.split('/').length - b.split('/').length)
  const shown = rest.slice(0, 150 * share)
  const missing = EXPECTED.filter(([, name]) => !here.some(e => name.test(e.name))).map(([what]) => what)

  return [
    `Project ${base(dir)}, at ${dir} (${why})`,
    missing.length > 0 && `The top folder of this project has no ${missing.join(', no ')}.`,
    ...docs,
    commits && `Latest commits:\n${cut(commits, 800)}`,
    hits.length > 0 && `Files whose names match the rough prompt, closest first:\n${hits.join('\n')}`,
    shown.length > 0 && `${hits.length > 0 ? 'Other files' : 'Files'}:\n${shown.join('\n')}${rest.length > shown.length ? `\n(${rest.length - shown.length} more)` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** What Claude is told about where `text` is going, and the names of those projects for the row. Empty when nothing can be read. */
export async function projectBrief($: EngineInterface, rows: readonly SessionMessage[], text: string) {
  const root = (await $.session.root().catch(() => '')).replace(/(.)[\\/]$/, '$1')
  if (!root) return { brief: '', names: [] as string[] }
  const home = /^\/(Users|home)\/[^/]+/.exec(root)?.[0] ?? '~'
  const uses = await workedIn($, rows, home)
  const worked = [...uses].sort((a, b) => b[1].weight - a[1].weight).map(([dir]) => dir)
  const weight = (dir: string) => uses.get(dir)?.weight ?? 0
  // The session's folder counts only when it is a project, or inside one.
  const own = await projectOf($, root)
  // A project is named by a path, or by the name of one this chat works in or one under the session's folder.
  const top = await list($, root)
  const inside = top.filter(e => e.kind === 'dir' && !SKIPPED.test(e.name)).map(e => `${root}/${e.name}`)
  // Two projects can share a name: the session's own, then one under its folder, comes before a copy the chat once looked into.
  const known = new Map<string, string[]>()
  for (const dir of [own, ...inside, ...worked].filter(Boolean)) known.set(base(dir).toLowerCase(), [...(known.get(base(dir).toLowerCase()) ?? []), dir])
  // A path is not words: it is cut out, and the words on either side of the cut do not join up into a name.
  const bare = text.replace(QUOTED, '\0').replace(PATH, '\0')
  // A path with no slash in front is read from the session's folder, when it starts with something that is there.
  const local = (bare.match(RELATIVE) ?? []).filter(path => top.some(e => e.name === path.split('/')[0])).map(path => `${root}/${path}`)
  const said = bare.replace(RELATIVE, '\0').split('\0').flatMap(part => [...tokens(part), ''])
  // A folder is a project only with a mark of its own: "private" and "strategy" are also just words. The first folder of that name that is one gets the name.
  const real = new Map<string, string>()
  for (const [name, dirs] of [...known].filter(([name]) => mentioned(said, [name]).length > 0)) {
    for (const dir of dirs) {
      if (!real.has(name) && (await projectOf($, dir)) === dir) real.set(name, dir)
    }
  }
  const byPath = await Promise.all(whole([...pathsIn(text), ...local], home).map(path => projectOf($, path)))
  const named = [...new Set([...byPath, ...mentioned(said, [...real.keys()]).map(name => real.get(name) ?? '')])].filter(Boolean)
  // With no project named: where the work is, then the session's own project, then a second one with real work in it.
  // One tool call is a glance, not work: such a project leads only when there is nothing else.
  const steady = worked.filter(dir => (uses.get(dir)?.calls ?? 0) >= 2)
  const lead = steady[0] || own || worked[0] || ''
  const second = steady.find(dir => dir !== lead && weight(dir) >= weight(lead) / 4)
  const places = (named.length > 0 ? named : [...new Set([lead, own, second ?? ''])].filter(Boolean)).slice(0, 2)
  const why = (dir: string) => (named.includes(dir) ? 'named in the rough prompt' : dir === own ? 'this session runs in it' : 'this chat has been working here')
  const parts = await Promise.all(places.map((dir, i) => describe($, dir, why(dir), text, i === 0 || named.includes(dir))))

  return { brief: untag(parts.join('\n\n---\n\n')), names: places.map(base) }
}
