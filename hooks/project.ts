// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import type { EngineInterface, SessionMessage } from 'claude-code'

import { untag } from './chat'
import { unlinked } from './criteria'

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
// Not listed either, whether git or the folder gives the names: a file whose own name, or a folder above it, is one of the usual names for what holds a key
// or a password (.env, id_rsa, token.txt, .aws/config). A list of names is never complete, and it is names only. It also hides a file of design tokens named tokens.json.
const SECRET = /^\.env|\.env$|\.env\.|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|ppk|tfvars|tfstate)$|^\.(npmrc|netrc|pypirc|pgpass|htpasswd|my\.cnf|boto|dockercfg|aws|ssh|docker|kube|gnupg|azure)$|(^|[._-])(tokens?|pass(word|wd)s?|api[-_]?keys?)\.(txt|json|ya?ml|csv|ini|cfg|conf|toml|xml|properties|env|dat|bak|old)$|[-_]key\.json$|^o?auth\.json$|^wallet\.dat$/i
// A name with one of these words in it, or in a folder above it, is taken for one too (secrets/prod.yml, .git-credentials, kubeconfig-prod, service-account.yaml),
// unless the file is source or docs: credentials.ts, src/credentials/LoginForm.tsx and secret-santa.md hold code and words.
const NAMED = /(^|[._-])(secrets?|credentials?)([._-]|$)|service[-_]?account|^kubeconfig/i
const SOURCE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|cs|php|mdx?|html?|s?css|vue|svelte)$/i
const isSecret = (name: string) => ((parts: string[]) => parts.some(part => SECRET.test(part)) || (!SOURCE.test(name) && parts.some(part => NAMED.test(part))))(name.split('/'))
// How many file names are looked at: a huge repository must not hold the prompt. A prompt is rewritten only up to 20,000 characters, and each of its words is one lookup.
const MAX_FILES = 5_000
// Folders that are the system's or Claude Code's own, or where other people's packages are kept, never the project. A worktree under .claude/worktrees is one.
const NOT_A_PROJECT = /^\/(private\/)?(tmp|var)\/|^\/(usr|bin|sbin|etc|opt|dev|System|Library|Applications)\/|\/(\.claude(?!\/worktrees\/[^/]+)|node_modules|\.git|site-packages|\.cargo|\.rustup|\.npm|\.m2|\.gem|go\/pkg\/mod|\.vscode\/extensions|\.bun|\.deno|\.cache|\.pnpm-store|\.yarn|\.nvm|\.pyenv|\.rbenv|\.gradle|\.nuget|Library\/Caches)(\/|$)/i

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… (cut)` : text)
const base = (dir: string) => dir.split(/[\\/]/).filter(Boolean).at(-1) ?? dir
// The home folder, what is above it, and the folders a person keeps their own files in are never a project: a stray package.json in Downloads or at the top of a cloud drive does not make one. A Mac finds /users/me too.
const TOO_HIGH = /^\/(Users|home|My Drive|Shared drives)$|^\/((Users|home)\/[^/]+|root)(\/(Desktop|Documents|Downloads|Library|Pictures|Movies|Music|Public|Applications|Dropbox[^/]*|OneDrive[^/]*(\/(Desktop|Documents|Pictures))?|Google Drive(\/(My Drive|Shared drives))?|iCloud Drive[^/]*|Library\/Mobile Documents(\/[^/]+)?|Library\/CloudStorage(\/[^/]+(\/(My Drive|Shared drives|Desktop|Documents|Pictures))?)?))?$/i
// A path, absolute or under ~. In quotes it may hold spaces.
const PATH = /(?<![\w:/.~])~?(?:\/+[\w.@+-]+)+/g
const QUOTED = /["'`](~?\/[^"'`\n]+)["'`]/g
// A path with no slash in front, such as src/app/main.ts. A date or a fraction is not one.
const RELATIVE = /(?<![\w:/.~@+-])(?=[\d.@+-]*[A-Za-z_])[\w.@+-]+(?:\/[\w.@+-]+)+/g
const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? []
// A link is not a path, though it may hold one: links are taken out first.
const pathsIn = (text: string) => ((plain: string) => [...[...plain.matchAll(QUOTED)].map(m => m[1] ?? ''), ...(plain.replace(QUOTED, ' ').match(PATH) ?? [])])(unlinked(text))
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
// Each name is read once into a table of which files hold which word, and each word of the prompt is then one lookup, whatever the number of files.
const closest = (files: readonly string[], text: string) => {
  const words = [...new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])]
  const where = new Map<string, Set<number>>()
  files.forEach((file, i) => {
    // EndCard.tsx is "end card" as well as "endcard".
    for (const token of [...tokens(file), ...tokens(file.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))]) {
      const at = where.get(token)
      if (at) at.add(i)
      else where.set(token, new Set([i]))
    }
  })
  const score = new Map<number, number>()
  for (const word of words) {
    // "test" is also "tests". Any longer ending is another word: "make" is not Makefile.
    const at = new Set([...(where.get(word) ?? []), ...(word.length > 3 ? [...(where.get(`${word}s`) ?? []), ...(where.get(`${word}es`) ?? [])] : [])])
    const weight = Math.log((files.length + 1) / (at.size + 0.5))
    for (const i of at) score.set(i, (score.get(i) ?? 0) + weight)
  }

  return files
    .map((file, i) => ({ file, score: (score.get(i) ?? 0) - 0.15 * file.split('/').length }))
    .filter(x => x.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .map(x => x.file)
}
// Declared functions, not arrows: Claude Code follows $ past an import into no other kind.
// One brief asks about the same few folders again and again (the session's own, each file's parents): each answer is asked of the disk once per brief.
type Memo = Map<string, Promise<unknown>>
const once = <T,>(memo: Memo, key: string, ask: () => Promise<T>) => {
  if (!memo.has(key)) memo.set(key, ask())

  return memo.get(key) as Promise<T>
}
function list($: EngineInterface, dir: string, memo: Memo) {
  return once(memo, `list ${dir}`, () => $.fs.list(dir).catch(() => []))
}
/** Where `dir` really is, or nothing when that cannot be told. */
function realOf($: EngineInterface, dir: string, memo: Memo) {
  return once(memo, `real ${dir}`, () => $.fs.stat(dir, { resolve: true }).then(s => s.realPath, () => undefined))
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
const isOff = (flat: string) => flat.length < 2 || !flat.startsWith('/') || TOO_HIGH.test(flat) || /\/\.(?:claude|codex)$/i.test(flat)
// Whether `inner` is `outer` or a folder under it. A Mac finds /users/me too.
const isUnder = (inner: string, outer: string) => outer.length > 1 && (inner.toLowerCase() === outer.toLowerCase() || inner.toLowerCase().startsWith(`${outer.toLowerCase()}/`))
/** Where the session runs, as it is named and as it really is: what a link may lead back into. */
type Home = { root: string; real: string; memo: Memo }
async function projectOf($: EngineInterface, path: string, home: Home) {
  for (let dir = path; ; dir = dir.slice(0, dir.startsWith('/') ? dir.lastIndexOf('/') : Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\')))) {
    if (isOff(flatten(dir))) return ''
    // A folder that only has a mark's name is no mark, but .git is a folder. A link named .git is no mark: it says nothing about this folder.
    if ((await list($, dir, home.memo)).some(e => MARKS.includes(e.name) && (e.name === '.git' ? e.kind !== 'other' : e.kind !== 'dir'))) {
      // A link is judged by where it lands: one that leads to the home folder, to Claude Code's own or to a folder of packages is no project either.
      // Nor is a folder whose place cannot be told. A session started inside one of those places is the person's own choice, and stays.
      const real = flatten((await realOf($, dir, home.memo)) ?? '')
      if (isOff(real) || (!NOT_A_PROJECT.test(flatten(dir)) && NOT_A_PROJECT.test(real))) return ''
      // A folder reached through a link is read only when the link is the person's own way in (the session runs in it or under it),
      // or leads back into the session's own place. A link inside a project that leads anywhere else on the computer is not followed: its files are someone else's choice of what to show.
      if (real.toLowerCase() === flatten(dir).toLowerCase() || isUnder(flatten(home.root), flatten(dir)) || isUnder(real, home.real)) return dir
      // Outside the session's folder, a folder that is no link itself, under a parent folder that is one (~/work kept on another disk), is where the person keeps it.
      const above = dir.slice(0, Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\')))
      const realAbove = flatten((await realOf($, above, home.memo)) ?? '')

      return !isUnder(flatten(dir), flatten(home.root)) && real.toLowerCase() === `${realAbove}/${base(dir)}`.toLowerCase() ? dir : ''
    }
  }
}

/** The projects whose files Claude's latest tool calls named: in how many calls, and how much that weighs when a newer call counts for more. A session can work outside its own folder. */
async function workedIn($: EngineInterface, rows: readonly SessionMessage[], home: string, at: Home) {
  // A field that holds a path is taken whole, as it may have spaces in it. A command is searched for paths.
  // A row or a tool call that is not the shape it should be is skipped, where it would have failed every rewrite.
  const calls = rows
    .flatMap(r => (Array.isArray(r?.toolUses) ? r.toolUses : []))
    .slice(-60)
    .reverse()
    .map(use => leaves((use as { input?: unknown } | null)?.input).flatMap(([key, value]) => (/paths?$/.test(key) ? [value] : pathsIn(value))))
    .map(paths => [...new Set(whole(paths, home))])
  const paths = [...new Set(calls.flat())].slice(0, 40)
  const tops = new Map(await Promise.all(paths.map(async path => [path, await projectOf($, path, at)] as const)))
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
// It is started in a fixed folder, never the session's, and told which repository and which folder to answer for: a setting inside the repository cannot point it at another folder.
function git($: EngineInterface, dir: string, ...args: string[]) {
  return $.process
    .run(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', `--git-dir=${dir}/.git`, `--work-tree=${dir}`, '-C', dir, ...args], { cwd: '/', timeoutMs: 4_000, env: { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' } })
    .then(
      // The host keeps only so much of what git prints: a last line that was cut is half a name.
      r => (r.exitCode === 0 ? (r.isStdoutTruncated ? r.stdout.slice(0, r.stdout.lastIndexOf('\n') + 1) : r.stdout).trim() : undefined),
      () => undefined,
    )
}

/** Whether `dir` is a place of its own in the repository its .git names. A .git that is a file, or one set up to share another repository's history, can name any repository on the computer: then git would answer with that one's file names and commits. */
async function isOwnRepo($: EngineInterface, dir: string, memo: Memo) {
  const listed = await git($, dir, 'worktree', 'list', '--porcelain')
  if (!listed) return false
  const real = (await realOf($, dir, memo)) ?? dir

  return listed.split('\n').some(line => line.startsWith('worktree ') && [dir, real].some(place => flatten(place).toLowerCase() === flatten(line.slice(9)).toLowerCase()))
}

/** The project's file names, and whether some were left out. Outside git: the folder and two levels below it. */
async function filesOf($: EngineInterface, dir: string, hasGit: boolean, text: string, memo: Memo) {
  const tracked = hasGit ? await git($, dir, 'ls-files', '--cached', '--others', '--exclude-standard') : undefined
  // What git answers stands, even when it is nothing: walking the folder would list the files it ignores.
  // Git puts a name with a line break, a tab or a quote in it between quotes: those are not listed.
  if (tracked !== undefined) {
    // A huge repository gives hundreds of thousands of names. The ones nearest the top are kept, in one pass, before anything slower looks at them.
    const byDepth: string[][] = []
    for (const name of tracked ? tracked.split('\n') : []) (byDepth[name.split('/').length] ??= []).push(name)
    const isListed = (name: string) => !name.startsWith('"') && !isSecret(name)
    // Past the cut, a file is still kept when the prompt says its whole name: "zeta login" is zeta-login.tsx. One lookup for each word of the name.
    const words = new Set(tokens(text))
    const isSaid = (name: string) => ((parts: string[]) => parts.length > 0 && parts.every(part => words.has(part)))(tokens(name.slice(name.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '')))
    const kept: string[] = []
    const said: string[] = []
    let isCut = false
    for (const level of byDepth) {
      for (const name of level ?? []) {
        if (kept.length < MAX_FILES) isListed(name) && kept.push(name)
        else if (said.length < 40 && isSaid(name) && isListed(name)) said.push(name)
        else isCut ||= isListed(name)
      }
    }

    return { names: [...kept, ...said], isCut }
  }
  const names: string[] = []
  let folders = ['']
  for (let depth = 0; depth < 3 && folders.length > 0; depth++) {
    const found = (
      await Promise.all(
        folders.map(async at =>
          (await list($, `${dir}${at && '/'}${at}`, memo))
            .map(e => ({ name: `${at}${at && '/'}${e.name}`, isDir: e.kind === 'dir', isOut: SKIPPED.test(e.name) }))
            .filter(e => !e.isOut && (e.isDir || !isSecret(e.name)))
            .slice(0, 300),
        ),
      )
    ).flat()
    names.push(...found.filter(e => !e.isDir).map(e => e.name))
    folders = found.filter(e => e.isDir).map(e => e.name).slice(0, 60)
  }

  return { names, isCut: false }
}

async function describe($: EngineInterface, dir: string, why: string, text: string, isMain: boolean, memo: Memo) {
  const here = await list($, dir, memo)
  const share = isMain ? 1 : 0.4
  // Only a folder with its own .git is asked: git would answer for a repository above it. A link named .git is not one: git would answer for wherever it leads.
  const hasGit = here.some(e => e.name === '.git' && e.kind !== 'other') && (await isOwnRepo($, dir, memo))
  // A plain file only: a link could lead to any file on the computer. A README is read however its name is spelled.
  const plain = (name: string) => here.find(e => e.kind === 'file' && (e.name === name || (name === 'README.md' && e.name.toLowerCase() === 'readme.md')))?.name
  const [docs, { names: files, isCut }, commits] = await Promise.all([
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
    filesOf($, dir, hasGit, text, memo),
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
    shown.length > 0 && `${hits.length > 0 ? 'Other files' : 'Files'}:\n${shown.join('\n')}${rest.length > shown.length ? `\n(${isCut ? 'more than ' : ''}${rest.length - shown.length} more)` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** What Claude is told about where `text` is going, and the names of those projects for the row. Empty when nothing can be read. */
export async function projectBrief($: EngineInterface, rows: readonly SessionMessage[], text: string) {
  const root = (await $.session.root().catch(() => '')).replace(/(.)[\\/]$/, '$1')
  if (!root) return { brief: '', names: [] as string[] }
  const home = /^\/(Users|home)\/[^/]+/.exec(root)?.[0] ?? '~'
  const memo: Memo = new Map()
  const at: Home = { root, real: flatten((await realOf($, root, memo)) ?? ''), memo }
  // The chat's projects, the session's own and its top folder do not wait for each other.
  const [uses, own, top] = await Promise.all([workedIn($, rows, home, at), projectOf($, root, at), list($, root, memo)])
  const worked = [...uses].sort((a, b) => b[1].weight - a[1].weight).map(([dir]) => dir)
  const weight = (dir: string) => uses.get(dir)?.weight ?? 0
  // A project is named by a path, or by the name of one this chat works in or one under the session's folder.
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
      if (!real.has(name) && (await projectOf($, dir, at)) === dir) real.set(name, dir)
    }
  }
  const byPath = await Promise.all(whole([...pathsIn(text), ...local], home).map(path => projectOf($, path, at)))
  const named = [...new Set([...byPath, ...mentioned(said, [...real.keys()]).map(name => real.get(name) ?? '')])].filter(Boolean)
  // With no project named: where the work is, then the session's own project, then a second one with real work in it.
  // One tool call is a glance, not work: such a project leads only when there is nothing else.
  const steady = worked.filter(dir => (uses.get(dir)?.calls ?? 0) >= 2)
  const lead = steady[0] || own || worked[0] || ''
  const second = steady.find(dir => dir !== lead && weight(dir) >= weight(lead) / 4)
  const places = (named.length > 0 ? named : [...new Set([lead, own, second ?? ''])].filter(Boolean)).slice(0, 2)
  const why = (dir: string) => (named.includes(dir) ? 'named in the rough prompt' : dir === own ? 'this session runs in it' : 'this chat has been working here')
  const parts = await Promise.all(places.map((dir, i) => describe($, dir, why(dir), text, i === 0 || named.includes(dir), at.memo)))

  return { brief: untag(parts.join('\n\n---\n\n')), names: places.map(base) }
}
