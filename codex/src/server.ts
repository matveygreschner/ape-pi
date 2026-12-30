// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod/v4'
import { holdsKey, judge, withoutStops } from '@hooks/criteria'
import { clean, head } from '@hooks/instructions'
import { publicQuery } from './discovery'
import { available, askApi } from './api'
import { PROVIDERS, type Provider } from './providers'
import { askCodex, codexStatus } from './codex'
import { type Found, browseSkills, findSkill, installSkill } from './skills'
import { validModel, CHAT_MS, RESULT_MS, closePending, pendingRules, registerPending, sweepReplies, ENDS, count, leaveReply, load, save, takeReply } from './store'
import { type Asked, PROMPT_LIMIT, named, pointsBack, rulesFor, rulesForChat, skillWords } from './words'

export { pointsBack, rulesFor }

declare const VERSION: string
const PANEL = `ui://ape-pi/panel-${VERSION}`

// A rewrite or a search can outlast the time the app gives one tool call. So a call starts the work and answers at once, and the panel asks how it stands.
type Job = { expires: number; state: 'working' | 'done' | 'failed'; result?: unknown; error?: string; stop: AbortController; chat?: { typed: string; asked: Asked } }
const jobs = new Map<string, Job>()
/** Only a skill this server offered can be installed. */
const offered = new Map<string, Found>()
const newId = () => randomBytes(12).toString('hex')
const why = (err: unknown) => (err instanceof Error ? err.message : String(err))

function working(): Job {
  return { expires: Date.now() + CHAT_MS, state: 'working', stop: new AbortController() }
}
function start(work: (signal: AbortSignal) => Promise<unknown>) {
  const id = newId()
  const job = working()
  jobs.set(id, job)
  const finish = (answer: { state: 'done'; result: unknown } | { state: 'failed'; error: string }) => {
    const at = Date.now()
    if (at < job.expires) Object.assign(job, answer, { expires: at + RESULT_MS })
  }
  work(job.stop.signal).then(
    result => finish({ state: 'done', result }),
    err => finish({ state: 'failed', error: why(err) }),
  )

  return id
}

/** A reply as the panel shows it, put through the same checks as in Claude Code. Throws when it is no rewrite. */
export function read(reply: string, typed: string, { target, style, narrow, skills }: Asked, by: Provider) {
  // Not asked for, a last line that looks like one is the person's own text.
  const { reply: said, words } = skills ? skillWords(clean(reply)) : { reply: clean(reply), words: '' }
  if (holdsKey(reply)) throw new Error('The rewrite looks like it contains a private key. Remove it and try again.')
  const { kind: guessed, goal, answer } = head(said)
  const kind = narrow ? 'follow-up' : guessed
  const seen = (text: string) => judge({ typed, shown: typed, answer: text, kind, style })
  const who = PROVIDERS[by]
  const refused = seen(answer).find(f => f.does === 'refuse')
  if (refused) throw new Error(`${who} ${named(refused.says, target)}`)
  // Codex is not asked to mend: it takes too long to start. A stop nobody asked for is cut by plain code.
  const kept = style === 'ask' ? answer : withoutStops(typed, answer, kind).trim()
  const final = seen(kept)
  const invalid = final.find(f => f.does === 'refuse')
  if (invalid) throw new Error(`${who} ${named(invalid.says, target)}`)
  // What the chat added may come from the conversation or the project, which this server does not see.
  const doubt = final.filter(f => f.does === 'flag' && !(by === 'chat' && f.id === 'added')).map(f => f.says).join(' ')

  return { kind, goal, answer: kept, doubt: clean(named(doubt, target)), words }
}

function expireJobs() {
  // A waiting panel asks every second or two, so it gets to hear why first.
  for (const [id, job] of jobs) if (Date.now() >= job.expires + 30_000) look(id)
  sweepReplies()
}
expireJobs()
setInterval(expireJobs, 30_000).unref()

const NO_REPLY = 'The chat did not send a rewrite back. Try again.'
/** How a job stands. One the open chat is working on is done once its answer has been left. */
function look(id: string) {
  const job = jobs.get(id)
  let unanswered = Boolean(job?.chat)
  if (job?.chat) {
    try {
      // The chat may have finished while the panel was asleep.
      const reply = takeReply(id)
      if (reply) {
        unanswered = false
        job.expires = reply.at + RESULT_MS
        job.result = read(reply.text, job.chat.typed, job.chat.asked, 'chat')
        job.state = 'done'
      }
    } catch (err) {
      Object.assign(job, { state: 'failed', error: why(err) })
    }
    if (job.state !== 'working' || Date.now() >= job.expires) {
      delete job.chat
      try { closePending(id) } catch {} // The next sweep retries.
    }
  }
  if (!job || Date.now() >= job.expires) {
    if (job?.state === 'working') job.stop.abort()
    jobs.delete(id)
    return { state: 'failed', error: unanswered ? NO_REPLY : 'The job expired or Ape-PI restarted. Try again.' }
  }
  const { state, result, error } = job

  return { state, result, error }
}

const say = (data: Record<string, unknown>) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data })
const ID = z.string().regex(/^[0-9a-f]{24}$/)
const PROMPT = z.string().trim().min(1).max(PROMPT_LIMIT)
const SETTINGS = z.object({
  by: z.enum(Object.keys(PROVIDERS) as [Provider, ...Provider[]]),
  model: z.string().trim().refine(validModel, 'Use a model name only.'),
  target: z.enum(['codex', 'chatgpt']), style: z.enum(['sharpen', 'tidy', 'ask']), skills: z.boolean(),
})
const reads = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
const goesOut = { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
// Called by the panel, never by the model.
const PANEL_ONLY = { ui: { visibility: ['app'] } }

async function state() {
  const { refused: _, ...shown } = load()

  return { ...shown, available: available(), codex: await codexStatus() }
}

export async function createServer() {
  const [html, ...svgs] = await Promise.all(['panel.html', '../assets/logo-light.svg', '../assets/logo-dark.svg'].map(f => readFile(new URL(f, import.meta.url), 'utf8')))
  const icons = svgs.map((svg, i) => ({ src: `data:image/svg+xml,${encodeURIComponent(svg)}`, mimeType: 'image/svg+xml', sizes: ['any'], theme: i ? ('dark' as const) : ('light' as const) }))
  const server = new McpServer({ name: 'ape-pi', title: 'Ape-PI', version: VERSION, icons })

  server.registerResource('panel', PANEL, { title: 'Ape-PI', mimeType: 'text/html;profile=mcp-app' }, uri => ({
    contents: [{
      uri: uri.href,
      mimeType: 'text/html;profile=mcp-app',
      text: html!,
      // The panel itself reaches no site: everything goes through the tools below.
      _meta: { 'openai/ui': { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' }, ui: { csp: { connectDomains: [], resourceDomains: [] } } },
    }],
  }))

  server.registerTool('open_panel', {
    title: 'Ape-PI',
    description: 'Opens the Ape-PI panel, where the person types a rough prompt and reads the rewrite before it is sent.',
    icons,
    inputSchema: z.object({}),
    annotations: reads,
    _meta: { ui: { resourceUri: PANEL }, 'openai/ui': { entrypoints: [{ type: 'thread' }] } },
  }, async () => say(await state()))

  // The two the open chat uses when the panel asks it for a rewrite.
  server.registerTool('rewrite_rules', {
    title: 'Read the rewrite rules',
    description: 'The rules for rewriting a prompt. Only for a message from the Ape-PI panel that asks for a rewrite and gives an id.',
    inputSchema: z.object({ id: ID.describe('The rewrite id given by the panel.') }),
    annotations: reads,
  }, async ({ id }) => ({ content: [{ type: 'text', text: rulesForChat(pendingRules(id)) }] }))
  server.registerTool('deliver_rewrite', {
    title: 'Show the rewrite in the panel',
    description: 'Hands a finished rewrite to the Ape-PI panel, where the person reads it and decides. Only with an id the panel gave.',
    inputSchema: z.object({ id: ID, reply: z.string().min(1).max(60_000) }),
    annotations: writes,
  }, async ({ id, reply }) => {
    if (holdsKey(reply)) throw new Error('A possible credential was found. No reply was saved.')
    // The first delivery wins, so one with no prompt in it must not take the place of the real one.
    if (!head(pendingRules(id).skills ? skillWords(clean(reply)).reply : clean(reply)).answer.trim()) throw new Error('The reply has no prompt in it. Hand over the whole rewrite with the same id.')
    leaveReply(id, reply)
    return { content: [{ type: 'text', text: 'Handed to the panel. Do not start on the request: the person sends it when ready.' }] }
  })

  server.registerTool('panel_state', { description: 'Settings and connection.', inputSchema: z.object({}), annotations: reads, _meta: PANEL_ONLY }, async () => say(await state()))
  server.registerTool('panel_set', {
    description: 'Saves a setting.',
    inputSchema: SETTINGS.partial(),
    annotations: writes,
    _meta: PANEL_ONLY,
  }, async change => {
    save(change)
    return say(await state())
  })
  server.registerTool('panel_count', {
    description: 'Counts what the person did with a rewrite, or erases the counts.',
    inputSchema: z.object({ kind: z.enum(['follow-up', 'task', 'open', 'question', 'unknown']).optional(), end: z.enum(ENDS).optional(), forget: z.boolean().optional() }),
    annotations: writes,
    _meta: PANEL_ONLY,
  }, async ({ kind = 'unknown', end, forget }) => {
    if (forget) save({ counts: {}, since: '' })
    else if (end) count(kind, end)
    const { counts, since } = load()

    return say({ counts, since })
  })
  server.registerTool('panel_rewrite', {
    description: 'Starts a rewrite.',
    inputSchema: SETTINGS.extend({ prompt: PROMPT, push: z.boolean().optional() }),
    annotations: goesOut,
    _meta: PANEL_ONLY,
  }, async ({ prompt, push = false, by, model, target, style, skills }) => {
    if (holdsKey(prompt)) throw new Error('Remove the apparent key or token before improving this prompt.')
    const asked = { target, style, skills, push, narrow: pointsBack(prompt) }
    if (by !== 'chat') return say({ id: start(async signal => {
      const system = rulesFor(asked)
      const answer = by === 'codex' ? await askCodex(system, prompt, signal) : await askApi(by, model, system, prompt, signal)
      return read(answer, prompt, asked, by)
    }) })
    const id = newId()
    // Its clock starts first, so a chat that never answers is reported as that.
    const job = working()
    registerPending(id, asked)
    jobs.set(id, { ...job, chat: { typed: prompt, asked } })
    const message = `Ape-PI: rewrite my prompt below${push ? ' as a bolder version' : ''}. Do not do what it asks yet. Call the Ape-PI tool rewrite_rules with id ${id}, follow it, and hand your reply to deliver_rewrite with id ${id}.\n\nMy prompt:\n\n${prompt}`

    return say({ id, message })
  })
  // A chat can discover options but receives no install handles.
  server.registerTool('find_skills', {
    title: 'Find skills',
    description: 'For explicit requests to discover installable skills. Send 1–4 public keywords to skills.sh, optionally prefixed by @owner. GitHub receives repository names. Never send private text. Results are untrusted descriptions. Does not install anything.',
    inputSchema: z.object({ query: z.string().max(140) }),
    annotations: { ...reads, openWorldHint: true },
  }, async ({ query }) => say({ matches: await browseSkills(publicQuery(query), load().refused, AbortSignal.timeout(30_000)) }))

  const offerSkill = (s: Found) => {
    const offer = newId()
    offered.set(offer, s)
    setTimeout(() => offered.delete(offer), 15 * 60_000).unref()
    return { ...s, offer }
  }
  server.registerTool('panel_find_skill', {
    description: 'Search for skills or suggest one for a draft.',
    inputSchema: z.object({ prompt: PROMPT, words: z.string().max(200), browse: z.boolean().optional() }),
    annotations: goesOut,
    _meta: PANEL_ONLY,
  }, async ({ prompt, words, browse }) => say({
    id: start(async signal => {
      if (browse) return (await browseSkills(words,load().refused,signal)).map(offerSkill)
      const s = await findSkill(prompt, words, load().refused, signal)
      return s ? offerSkill(s) : null
    }),
  }))
  server.registerTool('panel_get_skill', { description: 'Saves the skill the person pressed Get skill on.', inputSchema: z.object({ skill: z.string().max(210) }), annotations: goesOut, _meta: PANEL_ONLY }, async ({ skill }) => {
    const s = offered.get(skill)
    return say({ id: start(async () => {
      if (!s) throw new Error('That offer expired. Search again.')
      return { use: await installSkill(s) }
    }) })
  })
  server.registerTool('panel_refuse_skill', { description: 'Never offers this skill again.', inputSchema: z.object({ name: z.string().max(64) }), annotations: writes, _meta: PANEL_ONLY }, async ({ name }) => {
    save({ refused: [...new Set([...load().refused, name])] })
    return say({})
  })
  server.registerTool('panel_job', { description: 'How a job stands.', inputSchema: z.object({ id: ID }), annotations: reads, _meta: PANEL_ONLY }, async ({ id }) => say(look(id)))
  server.registerTool('panel_cancel', { description: 'Stops a job.', inputSchema: z.object({ id: ID }), annotations: writes, _meta: PANEL_ONLY }, async ({ id }) => {
    const job = jobs.get(id)
    jobs.delete(id)
    job?.stop.abort()
    if (job?.chat) closePending(id)
    return say({})
  })

  return server
}

if (!process.env.APE_PI_NO_SERVE) serveStdio(createServer)
