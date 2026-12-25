// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register, SessionMessage } from 'claude-code'

import type { Draft, Hunt, Setup, Skill, View } from '../types'
import { chatFor, countWords, isAbout, pointsBack, topicsOf } from './chat'
import { clip, judge, parts, withoutStops, holdsKey, looksClear } from './criteria'
import { EMBER, FOUND, NOT_FOUND, SEARCHING, THINKING } from './ember'
import { clean, head, INSTRUCTIONS, KINDS, NARROW, PUSH, STYLES, styleNote, WITH_CHAT, WITH_PROJECT } from './instructions'
import { LOGO } from './logo'
import { projectBrief } from './project'
import { findSkill, installSkill, skillPage, warningPage } from './skills'

// The dropdown's choice. Kept in $.store too, so the next session starts with it.
const provider = atom({ plugin: 'ape-pi', key: 'provider' } as const, 'off')
// The one prompt Ape-PI is holding. While there is one, other prompts go to Claude as typed.
const draft = atom({ plugin: 'ape-pi', key: 'draft' } as const, null)
// One skill that may help with the held prompt. Drawn only beside the draft it was found for.
const skill = atom({ plugin: 'ape-pi', key: 'skill' } as const, null)
// How the search for that skill stands, until it offers one.
const hunt = atom({ plugin: 'ape-pi', key: 'hunt' } as const, null)
const setup = atom({ plugin: 'ape-pi', key: 'setup' } as const, { codex: '', keyed: [], connecting: '', link: '', problem: '', isNaming: false, models: [] })
const view = atom({ plugin: 'ape-pi', key: 'view' } as const, { isMini: false, isSolo: false })
// Cancelled prompts that found the chat box busy and the row taken by a newer prompt. Each is offered back in the row as soon as the row is free.
// No cap: an entry is made only by a person pressing Cancel, and dropping one would lose what they typed.
const aside = atom({ plugin: 'ape-pi', key: 'aside' } as const, [])

// Keys from the row's Connect steps, read from $.store at session start. Never put in session state.
const saved: Record<string, string> = {}
// The secret half of a browser sign-in under way. Lost on a reload: Connect starts a new one.
let verifier = ''
// The model the Model button set for each AI, read from $.store at session start.
const chosen: Record<string, string> = {}

const CODEX_IN_CHATGPT_APP = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const MAX_CHARS = 20_000
const MAX_LISTED = 63
// The row shows a rewrite whole up to here: an open idea pushed further runs to about 2,200 characters.
const SHOWN = 3000
// From this many prompts on, an AI that cannot see the chat is likely to miss something.
const DEEP_TURNS = 5
const NOT_CHAT = /embed|tts|whisper|dall-e|image|audio|realtime|moderation|transcri|babbage|davinci|sora|rerank|guard/i

/** One AI reached over the OpenAI chat format. `how` is what Connect asks the person for. */
type Api = { name: string; url: string; key: string; model: string; how: 'key' | 'code' | 'none'; link: string; steps: string; note?: string; listed?: RegExp; free?: string }

// A text from outside (a setting, a stored value, a service's answer), made safe to draw. Anything else is no text.
const str = (v: unknown) => (typeof v === 'string' ? clean(v) : '')
/** A failed call. `isKey` marks the one failure that means the key itself is bad. */
// One of the plugin's own sentences, which is said whole. Any other error text is the host's or a service's, and `start` cuts it like all borrowed text.
const failure = (message: string, isKey = false) => Object.assign(new Error(message), { isKey })
// A model id as a service lists it, or nothing when it is not a chat model or not a plain id. Gemini lists "models/<id>".
const modelId = (m: unknown) => {
  const id = str((m as { id?: unknown } | null)?.id).replace(/^models\//, '')

  return /^[\w./:@-]{1,100}$/.test(id) && !NOT_CHAT.test(id) ? id : ''
}
// A request with a key stops at a redirect (Claude Code 2.1.332 ignores this, but drops the key itself). The list is small, so it gets a short wait.
const LIST = { timeoutMs: 8_000, redirect: 'manual' } as const
const CHAT_MS = 45_000
const CODEX_MS = 90_000
// The host is told the two limits above and may not keep them. Past this much more, the plugin gives the rewrite up itself and the prompt goes to Claude as typed.
const OWN_MS = 10_000
// One line of letters, digits and the few signs keys are made of. A paste with a line break or a space in it is some other text.
const KEY = /^[\w.~+/=:-]{8,400}$/
const CHAT = { timeoutMs: CHAT_MS, redirect: 'manual' } as const
// The address comes from settings for Custom: a key and a prompt go in the clear only to this computer.
const isSafeUrl = (url: string) => /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(url)

/** A service that takes a pasted key. Another AI is one more line: id, name, chat address, default model, key page, steps. */
const KEYED: readonly (readonly [string, string, string, string, string, string])[] = [
  ['gemini', 'Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'gemini-flash-latest', 'https://aistudio.google.com/apikey', 'Sign in with your Google account, press Create API key, then paste it. The free tier needs no billing.'],
  ['chatgpt', 'ChatGPT', 'https://api.openai.com/v1/chat/completions', 'gpt-6-luna', 'https://platform.openai.com/api-keys', 'Create a key and paste it. The API needs its own prepaid credit: a ChatGPT subscription does not cover it. To use your ChatGPT plan, pick Codex.'],
  ['grok', 'Grok', 'https://api.x.ai/v1/chat/completions', 'grok-4.7', 'https://console.x.ai/team/default/api-keys', 'Create a key and paste it. xAI bills the API apart from a Grok or X subscription.'],
  ['mistral', 'Mistral', 'https://api.mistral.ai/v1/chat/completions', 'mistral-small-latest', 'https://console.mistral.ai', 'Sign in, open API keys, create a key and paste it.'],
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/chat/completions', 'deepseek-flash', 'https://platform.deepseek.com/api_keys', 'Create a key and paste it.'],
  ['groq', 'Groq', 'https://api.groq.com/openai/v1/chat/completions', 'openai/gpt-oss-20b', 'https://console.groq.com/keys', 'Create a key and paste it. Groq runs open models and has a free tier with daily limits.'],
  ['cerebras', 'Cerebras', 'https://api.cerebras.ai/v1/chat/completions', 'gpt-oss-120b', 'https://cloud.cerebras.ai', 'Open API Keys in the left menu, create a key and paste it. Cerebras runs open models.'],
  ['together', 'Together', 'https://api.together.ai/v1/chat/completions', 'zai-org/GLM-5.3-Flash', 'https://api.together.ai/settings/projects/~current/api-keys', 'Create a key and paste it. Together runs open models and asks you to buy credit first.'],
  ['fireworks', 'Fireworks', 'https://api.fireworks.ai/inference/v1/chat/completions', 'accounts/fireworks/models/glm-5p3-flash', 'https://app.fireworks.ai/settings/users/api-keys', 'Create a key and paste it. Fireworks runs open models.'],
  ['huggingface', 'Hugging Face', 'https://router.huggingface.co/v1/chat/completions', 'deepseek-ai/DeepSeek-V4.1-Flash-1017:baseten', 'https://huggingface.co/settings/tokens', 'Create a token with the Inference Providers permission and paste it. Press Model to name any open model on the Hub.'],
  ['kimi', 'Kimi', 'https://api.moonshot.ai/v1/chat/completions', 'kimi-k3.1-pro', 'https://platform.kimi.ai/console/api-keys', 'Create a key and paste it.'],
  ['cohere', 'Cohere', 'https://api.cohere.ai/compatibility/v1/chat/completions', 'command-a-plus-05-2026', 'https://dashboard.cohere.com/api-keys', 'Copy your trial key and paste it. The trial key is free for 1,000 calls a month.'],
  ['sambanova', 'SambaNova', 'https://api.sambanova.ai/v1/chat/completions', 'gpt-oss-120b', 'https://cloud.sambanova.ai', 'Sign up, open API keys and URLs, create a key and paste it. The free tier needs no card and allows 20 calls a day.'],
  ['zai', 'Z.ai', 'https://api.z.ai/api/paas/v4/chat/completions', 'glm-4.7-flash', 'https://z.ai/manage-apikey/apikey-list', 'Sign up, create an API key and paste it. Z.ai lists GLM-4.7-Flash as free; its newer models are paid.'],
]
// Free models behind one address that asks for no key and no account. What it costs is said in the row: the prompt may be kept.
const KILO: Api = {
  name: 'Kilo',
  url: 'https://ai-gateway.kilo.ai/api/v1/chat/completions',
  key: '',
  model: 'kilo-auto/free',
  how: 'none',
  link: '',
  steps: 'Its free models may be busy, or over the limit of about 200 calls an hour. Try again, or pick another AI.',
  note: 'Kilo is free, with no key and no account. Whoever runs its free models may keep your prompts and train on them, so leave private details out.',
  listed: /free$/,
}
/** Open models running on this computer: no key, and the model is the first one installed unless Model names another. */
const LOCAL: readonly (readonly [string, string, string, string])[] = [
  ['ollama', 'Ollama', 'http://localhost:11434/v1/chat/completions', 'Install Ollama from ollama.com, open it, and download a model in it.'],
  ['lmstudio', 'LM Studio', 'http://localhost:1234/v1/chat/completions', 'Install LM Studio from lmstudio.ai, download a model, and press Start server on its Developer tab.'],
]
// The settings that named a model before the row had its Model button. The button's choice wins.
const MODEL_OPTION: Record<string, string> = { openrouter: 'openrouterModel', gemini: 'geminiModel', chatgpt: 'openaiModel', custom: 'customModel' }

const apis = (o: PluginOptions): Record<string, Api> => {
  const model = (id: string, fallback: string) => chosen[id] || str(o[MODEL_OPTION[id] ?? '']) || fallback

  return {
    openrouter: {
      name: 'OpenRouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: saved.openrouter ?? '',
      model: model('openrouter', 'openrouter/auto'),
      how: 'code',
      link: '',
      steps: 'Sign in or sign up, press Authorize, then paste the code it shows. One sign-in reaches GPT, Gemini, Grok, Llama and hundreds more. With no credit on the account, pick the model openrouter/free.',
      free: 'openrouter/free',
    },
    kilo: { ...KILO, model: model('kilo', KILO.model) },
    ...Object.fromEntries(
      KEYED.map(([id, name, url, fallback, link, steps]) => [id, { name, url, key: saved[id] ?? '', model: model(id, fallback), how: 'key', link, steps }]),
    ),
    ...Object.fromEntries(LOCAL.map(([id, name, url, steps]) => [id, { name, url, key: '', model: model(id, ''), how: 'none', link: '', steps }])),
    ...(str(o.customUrl)
      ? { custom: { name: 'Custom', url: str(o.customUrl), key: str(o.customKey), model: model('custom', ''), how: 'none', link: '', steps: 'Check the address in the Ape-PI settings.' } }
      : {}),
  }
}

const names = (o: PluginOptions): Record<string, string> => ({
  off: 'Off',
  claude: 'Claude',
  codex: 'Codex',
  ...Object.fromEntries(Object.entries(apis(o)).map(([id, api]) => [id, api.name])),
})

/** Whether a typed prompt is worth the wait: short replies, commands and @mentions go as typed. */
export const isWorthImproving = (text: string, o: PluginOptions) => {
  const min = typeof o.minWords === 'number' ? o.minWords : 5

  return (
    text.length <= MAX_CHARS &&
    countWords(text) >= min &&
    !/^\s*[/!#]/.test(text) &&
    // A plugin's own prompt does not expand @file mentions, so those are never held.
    !/(^|\s)@\S/.test(text)
  )
}

// Found once per load: a missing `codex` is not spawned again for every prompt.
let codexBin: string | undefined

async function findCodex($: EngineInterface) {
  for (const bin of ['codex', CODEX_IN_CHATGPT_APP]) {
    // Started in a fixed folder, never the session's: a program named codex inside a project is not this one.
    const isThere = await $.process.run([bin, '--version'], { cwd: '/' }).then(
      r => r.exitCode === 0,
      () => false,
    )
    if (isThere) return bin
  }
  throw failure('Codex was not found.')
}

async function askCodex($: EngineInterface, system: string, text: string) {
  codexBin ??= await findCodex($)
  // No shell or web tools, none of the person's Codex plugins, and not their project folder: it gets the prompt text only.
  const done = await $.process.run(
    [
      codexBin, 'exec', '-s', 'read-only', '--ephemeral', '--color', 'never', '--skip-git-repo-check',
      '--ignore-user-config', '--ignore-rules', '--disable', 'shell_tool', '--disable', 'unified_exec',
      '--disable', 'view_image', '--disable', 'apps', '-c', 'web_search="disabled"', '-',
    ],
    { cwd: '/', stdin: `${system}\n\nThe prompt:\n\n${text}`, timeoutMs: CODEX_MS },
  )
  if (done.exitCode !== 0) throw failure(`Codex stopped with exit code ${done.exitCode}. Pick Codex in the dropdown again to check its sign-in.`)
  // The host keeps only so much of what a program prints. Half an answer is not a rewrite.
  if (done.isStdoutTruncated) throw failure('Codex: the answer was cut off, so it was not used.')

  return done.stdout
}

// The session's own Claude: nothing to connect, and no other company sees the prompt. It alone gets the chat and the project, which it already has.
// A project's files can be a stranger's, so they are left out when nobody will read the rewrite before it is sent.
/** `work`, or `late` once `ms` have passed. The host is told its own time limits, and may not keep them: this one is the plugin's own. The work itself cannot be stopped: its answer is dropped. */
function within<T>($: EngineInterface, ms: number, work: Promise<T>, late: T) {
  return new Promise<T>((resolve, reject) => {
    const timer = $.clock.after(ms, () => resolve(late))
    void work.then(resolve, reject).finally(() => timer.cancel())
  })
}
// Reading a project took 20 to 60 milliseconds when measured. A slow disk or a huge repository does not hold the prompt: the rewrite is made without the project, and the row says so.
const BRIEF_MS = 1_500
const NO_BRIEF = { brief: '', names: ['no project, as reading it took too long'] }

// The model for a push, by its full id: in Claude Code 2.1.352 the short name "opus" still means Opus 5.5. Its own default effort, medium, scored the same as low and took no longer.
const PUSH_MODEL = 'claude-opus-5-6'

async function askClaude($: EngineInterface, system: string, text: string, isRead: boolean, model = 'haiku', ifChat = '', given?: readonly SessionMessage[]) {
  const maxTokens = 8000
  const read = given ?? (await $.session.messages({ last: 400 }).catch(() => []))
  const rows = Array.isArray(read) ? read : []
  const chat = chatFor(rows, text)
  const { brief, names: projects } = isRead ? await within($, BRIEF_MS, projectBrief($, rows, text), NO_BRIEF) : { brief: '', names: [] }
  const around = [brief && `<project>\n${brief}\n</project>`, chat && `<chat>\n${chat}\n</chat>`].filter(Boolean)
  // A cut can land inside an emoji, and half of one is not text a request may carry.
  const prompt = [...around, around.length > 0 ? `The rough prompt to rewrite:\n\n${text}` : text].join('\n\n').replace(/\p{Cs}/gu, '')
  const send = (by: string) => $.model.complete({ model: by, system: system + (brief && WITH_PROJECT) + (chat && WITH_CHAT + ifChat), prompt, maxTokens, timeoutMs: CHAT_MS })
  let r = await send(model)
  // An account, a provider or an organization's rules may not offer the push model: those refusals go to Sonnet, which every push used before.
  if (!r.isAnswered && model === PUSH_MODEL && r.reason === 'api-error' && [400, 403, 404].includes(r.status ?? 0)) r = await send('sonnet')
  if (!r.isAnswered) throw new Error(`Claude did not answer (${r.reason}).`)
  // Nothing in the reply says it was cut off: reaching the cap is the only sign.
  if (r.usage.output_tokens >= maxTokens) throw failure('The rewrite was too long and may be cut off, so it was not used.')

  // A folder can be named anything, and the row draws no control character.
  return { text: r.text, shown: prompt, saw: [chat && 'this chat', ...projects.map(clean), !isRead && 'no project, as Send without asking is on'].filter(Boolean).join(', ') }
}

// Some open models write their reasoning into the reply itself, up to a </think>, and some runners leave out the tag that opens it.
// With no opening tag, only a Kind or Goal line right under the closing one tells it from a rewrite that speaks of such a tag.
const REASONING = /^(?:(?:\s*<(think(?:ing)?)>[\s\S]*?(?:<\/\1>|$))+|(?!\W*(?:kind|goal)\b)[\s\S]*?<\/think>(?=\s*\n[^\w\n]*(?:kind|goal)\b))\s*/i

const json = (text: string) => {
  try {
    const body = JSON.parse(text)

    return Array.isArray(body) ? body[0] : body
  } catch {
    return undefined
  }
}

async function askApi($: EngineInterface, api: Api, system: string, text: string, listed = '', timeoutMs = CHAT_MS) {
  if (!isSafeUrl(api.url)) {
    throw failure(`${api.name}: the address must start with https, unless it is on this computer.`)
  }
  const auth: Record<string, string> = api.key ? { authorization: `Bearer ${api.key}` } : {}
  // Nothing listening (a local runner that is closed) is said in plain words, with what to do.
  const down = () => {
    throw failure(`${api.name} did not answer. ${api.how === 'none' ? api.steps : 'Check your connection.'}`)
  }
  // No model named: the first chat model the service lists, which for a local runner is one the person installed.
  let model = api.model || listed
  if (!model) {
    const list = await $.http.fetch(api.url.replace(/chat\/completions$/, 'models'), { headers: auth, ...LIST }).catch(down)
    const data: unknown = list.ok ? json(list.text)?.data : undefined
    model = (Array.isArray(data) ? data : []).map(modelId).find(Boolean) ?? ''
  }
  if (!model) throw failure(`${api.name} has no model ready. ${api.steps}`)
  const res = await $.http
    .fetch(api.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...auth },
      ...CHAT,
      timeoutMs,
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text },
        ],
      }),
    })
    .catch(down)
  const body = json(res.text)
  if (!res.ok) {
    // The body is never shown raw: an error page can echo the prompt or part of a key. Services word the reason four ways.
    const raw = str(body?.error?.message) || str(body?.error) || str(body?.message) || str(body?.detail)
    // A service can echo the key it was sent, whole, cut short or in other case. When what would be shown shares a run of the key, only the status is said.
    const low = raw.slice(0, 200).toLowerCase()
    const isEchoed = Array.from({ length: Math.max(0, api.key.length - 5) }, (_, i) => api.key.slice(i, i + 6).toLowerCase()).some(run => low.includes(run))
    const said = isEchoed ? '' : clean(clip(raw, 160))
    // A 403 can also be about the model, the country or the account: it counts against the key only when it says so, or says nothing.
    const isKey = Boolean(api.key) && (res.status === 401 || (res.status === 403 && !raw) || ((res.status === 400 || res.status === 403) && /api.?key/i.test(raw)))
    // Only a 402 says for sure that money is the reason, and then a model that costs nothing is the way on.
    const free = res.status === 402 && api.free && model !== api.free ? `. The model "${api.free}" costs nothing: pick it in the model dropdown, or type it with the Model or Other model button` : ''
    const why = isKey
      ? 'the key was refused'
      : res.status === 402 || res.status === 429
        ? api.key
          ? `the key works, but the account has no credit left or is over its limit${free}`
          : `it is busy or over its limit. ${api.steps.replace(/\.$/, '')}`
        : res.status === 404
          ? `the model "${model}" was not found. Pick another in the model dropdown`
          : res.status >= 300 && res.status < 400
            ? 'it tried to pass the request on to another address, which Ape-PI does not follow'
            : said
    throw failure(`${api.name}: ${why || `it answered ${res.status}`}.`, isKey)
  }
  const choice = body?.choices?.[0]
  if (choice?.finish_reason === 'length') throw failure(`${api.name}: the answer was cut off.`)

  const said = str(choice?.message?.content)
  const rest = said.replace(REASONING, '')

  // A person who writes about such tags gets a rewrite that names them: then only what stands before a Kind or Goal line is reasoning.
  return /<\/?think/i.test(text) && !/^\W*(?:kind|goal)\b/i.test(rest) ? said : rest
}

// A rewrite the check flags is mended once by the AI that wrote it, told exactly what the check found: a model finds its own slips badly and mends named ones well.
// Bounded on purpose: one try, a wait the plugin ends itself after REPAIR_MS (a mend took 2 to 7 seconds when measured), and the mend is used only when it passes the same check
// and differs from the first rewrite by at most one sentence for each thing the check named. A rewrite that passes costs nothing more.
const REPAIR_MS = 8_000
const REPAIR = `A prompt was rewritten for Claude Code, and a check found something in the rewrite that the person did not ask for. You get the person's rough prompt, the rewrite, and what the check found. Mend only what the check found:
- "Not in your prompt or anything the AI was shown" lists a command, file or link that was made up. Take each one out and have Claude find out the real one instead ("find how this project is tested"), or use the one the person typed.
- "Left out" lists what the person typed and the rewrite dropped. Put each one back exactly as typed, where it belongs.
- "A limit you did not type" quotes a sentence that narrows what Claude may do. Take the limit out of that sentence and keep whatever else the sentence asks for.
- "A stop or a question you did not ask for" quotes a sentence that tells Claude to stop, wait or ask. Make it say that Claude picks the most sensible answer, goes on, and names the choice in its report.
- "Your own word is gone or doubted" lists what the person calls a thing. Use that word for it, in place of the name that replaced it, and take out any doubt about it.
- "A count you did not type" is a number of tests that may be copied from earlier. Where it counts the tests that exist today, write "the existing tests" in its place.
Change nothing else: the same words, order, language and length otherwise. Reply with the mended prompt only, with no Kind or Goal line and no note about what you changed.`

// What Ape-PI learns from: one record on this computer, in $.store under one key and in no repository. An entry is made when a rewrite reaches its end.
// It holds words from the lists here and small whole numbers, and never text: no prompt, rewrite, goal, check line, error or name, and no hash of one.
const RECORD = 'record'
// Entries kept. The oldest go first.
const KEEP = 300
const BYS = ['claude', 'codex', 'openrouter', 'kilo', ...KEYED.map(([id]) => id), ...LOCAL.map(([id]) => id), 'other']
const KIND_IDS = [...Object.keys(KINDS), 'unknown']
const ENDS = ['sent', 'edited', 'original', 'discarded', 'pushed', 'failed', 'cancelled', 'unread'] as const
const PHASES = ['watch', 'trial', 'kept', 'rest'] as const
// Four choices, made before any outcome existed. They are not measurements, and the README says what each one does.
/** Counted outcomes of one kind before anything is decided, and the size of each block that is judged. */
export const MIN = 12
/** Switched on only when "changed" is ahead of "sent as written" by this many in a block. */
export const LEAD = 4
/** Kept only when "changed" falls by this many in the next block, made with the sentence on. */
export const DROP = 3
/** After a trial that did not pass, counted outcomes of that kind before it may be tried again. */
export const REST = 48
// No rewrite waits this many seconds, and no count is kept past the second number.
const MOST_SECS = 600
const MOST_SEEN = 99_999

type End = (typeof ENDS)[number]
type Entry = { by: string; kind: string; style: string; end: End; doubt: boolean; mended: boolean; adjusted: boolean; typed: number; rewrite: number; sent: number; secs: number }
type Phase = { phase: (typeof PHASES)[number]; seen: number; changed: number; was: number }

const FRESH: Phase = { phase: 'watch', seen: 0, changed: 0, was: 0 }
// A stored value is read by its own fields only: "constructor" and "__proto__" are fields every object seems to have.
const own = (o: object, key: string): unknown => (Object.hasOwn(o, key) ? (o as Record<string, unknown>)[key] : undefined)
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && list.includes(v as T)
const isCount = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= most

/** One stored entry, checked field by field against the lists and the ranges. One field off drops the entry. */
const entryOf = (v: unknown): Entry | undefined => {
  if (!v || typeof v !== 'object') return undefined
  const [by, kind, style, end, doubt, mended, adjusted, typed, rewrite, sent, secs] = ['by', 'kind', 'style', 'end', 'doubt', 'mended', 'adjusted', 'typed', 'rewrite', 'sent', 'secs'].map(key => own(v, key))
  const isWords = isOneOf(BYS, by) && isOneOf(KIND_IDS, kind) && isOneOf(Object.keys(STYLES), style) && isOneOf(ENDS, end)
  const isFlags = typeof doubt === 'boolean' && typeof mended === 'boolean' && typeof adjusted === 'boolean'

  return isWords && isFlags && isCount(typed, MAX_CHARS) && isCount(rewrite, MAX_CHARS) && isCount(sent, MAX_CHARS) && isCount(secs, MOST_SECS)
    ? { by, kind, style, end, doubt, mended, adjusted, typed, rewrite, sent, secs }
    : undefined
}
/** Where one kind stands, as stored. Anything off starts that kind afresh. */
const phaseOf = (v: unknown): Phase => {
  if (!v || typeof v !== 'object') return FRESH
  const [phase, seen, changed, was] = ['phase', 'seen', 'changed', 'was'].map(key => own(v, key))
  const most = phase === 'kept' ? MOST_SEEN : phase === 'rest' ? REST : MIN

  return isOneOf(PHASES, phase) && isCount(seen, most) && isCount(changed, Math.min(seen, MIN)) && isCount(was, MIN) ? { phase, seen, changed, was } : FRESH
}
/**
 * The record as stored, read the way keys and models are: anything that is not the expected shape is an empty record.
 * Only the newest KEEP entries are looked at, however many are stored, and only the kinds of the list have a state.
 */
export const recordOf = (v: unknown) => {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  const [since, entries, adjust] = ['since', 'entries', 'adjust'].map(key => own(o, key))
  const states = adjust && typeof adjust === 'object' ? adjust : {}

  return {
    since: typeof since === 'string' && since.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : '',
    entries: (Array.isArray(entries) ? entries.slice(-KEEP) : []).flatMap(e => entryOf(e) ?? []),
    adjust: Object.fromEntries(Object.keys(KINDS).map(kind => [kind, phaseOf(own(states, kind))])),
  }
}

/**
 * Moves one kind's state by one outcome. Only a rewrite the person read and then sent something for counts:
 * "changed" is edited then sent, or their original sent. Discarded, cancelled, failed, pushed and unread ones count for nothing.
 * watch: a block of MIN made without the sentence; it goes on trial when "changed" leads by LEAD. trial: the next MIN made with it;
 * kept when "changed" fell by DROP, else rest. rest: REST outcomes, then watch again. kept stays, and counts on.
 */
export const step = (s: Phase, e: Entry): Phase => {
  const isChanged = e.end === 'edited' || e.end === 'original'
  if (!isChanged && e.end !== 'sent') return s
  if (s.phase === 'rest') return s.seen + 1 >= REST ? FRESH : { ...s, seen: s.seen + 1 }
  if (e.adjusted !== (s.phase !== 'watch')) return s
  if (s.phase === 'kept') return { ...s, seen: Math.min(s.seen + 1, MOST_SEEN) }
  const seen = s.seen + 1
  const changed = s.changed + (isChanged ? 1 : 0)
  if (seen < MIN) return { ...s, seen, changed }
  if (s.phase === 'watch') return changed - (seen - changed) >= LEAD ? { phase: 'trial', seen: 0, changed: 0, was: Math.min(changed, MIN) } : FRESH

  return s.was - changed >= DROP ? { phase: 'kept', seen, changed, was: s.was } : { phase: 'rest', seen: 0, changed: 0, was: 0 }
}

/**
 * Whether the learned sentence may be added at all, and whether an outcome counts toward it: Claude as the rewriter, learning on, the default style,
 * and a person reading each rewrite. The sentence says something the record holds, so no other AI is ever sent it: with another AI picked,
 * the instructions are the same whatever the record says. "Send without asking" sends what it sent before.
 */
const adjusts = (o: PluginOptions, who: string) => who === 'claude' && o.learn !== false && o.autoSend !== true && styleNote(str(o.style)) === ''
/** The one learned sentence. Its only moving part is the kinds' names, which come from the list above and from nowhere else. */
export const learned = (kinds: readonly string[]) => {
  const said = Object.keys(KINDS).filter(kind => kinds.includes(kind)).map(kind => KINDS[kind])

  return said.length > 0
    ? `\n\nWhen the prompt is ${said.join(' or ')}, stay closer than usual to what the person typed, because this person has mostly changed or replaced such rewrites before sending them: keep their own words and the order they gave them in, add only what Claude could not do the job without, and make the rewrite shorter than you otherwise would.`
    : ''
}
/** The kinds the record has the sentence switched on for: none when the store cannot be read or holds anything unexpected. A declaration, as `ask` hands it $. */
async function learnt($: EngineInterface) {
  try {
    const { adjust } = recordOf(await $.store.get(RECORD))

    return Object.keys(KINDS).filter(kind => adjust[kind]?.phase === 'trial' || adjust[kind]?.phase === 'kept')
  } catch {
    return []
  }
}

// Rewrites whose end is on record already: one entry each, whichever press or hook reports it first.
const noted = new Set<number>()
// One session-local handoff for both the text and its learning outcome. A second asynchronous state write
// after releasing the draft would let Enter race the handoff and rewrite the filled text again.
let editing: Draft | undefined
// Prompts whose hook threw, each with its draft: the engine sends them on as typed, and that is written down then.
const thrown = new Map<string, number>()
// One write at a time in this session. Two sessions writing at once may lose an entry: there is no lock.
let writing: Promise<void> = Promise.resolve()

/**
 * Writes down how one rewrite ended. Called once the prompt has gone where it is going, and never awaited by what sends it:
 * a store that will not read or write, or anything else that goes wrong here, changes nothing except that nothing is learned.
 */
function recordEnd($: EngineInterface, o: PluginOptions, d: Pick<Draft, 'by' | 'original'> & Partial<Draft>, end: End, sent = 0) {
  if (o.learn === false || (d.id !== undefined && noted.has(d.id))) return writing
  // Only a rewrite that was there to be read can be sent, edited, replaced, discarded or pushed.
  if (end !== 'failed' && end !== 'cancelled' && d.status !== 'ready') return writing
  if (d.id !== undefined) noted.add(d.id)
  const run = async () => {
    try {
      const size = (n: number) => Math.max(0, Math.min(Math.round(n) || 0, MAX_CHARS))
      const style = Object.hasOwn(STYLES, str(o.style)) ? str(o.style) : 'sharpen'
      const kind = Object.hasOwn(KINDS, d.kind ?? '') ? (d.kind ?? '') : 'unknown'
      const secs = Math.max(0, Math.min(Math.round((d.ms ?? 0) / 1000) || 0, MOST_SECS))
      const entry: Entry = { by: BYS.includes(d.by) ? d.by : 'other', kind, style, end, doubt: Boolean(d.doubt), mended: Boolean(d.mended), adjusted: d.adjusted === true, typed: size(d.original.length), rewrite: size(d.improved?.length ?? 0), sent: size(sent), secs }
      const rec = recordOf(await $.store.get(RECORD))
      // Another AI's rewrites, "Send without asking" and another style count nothing toward the sentence: it is added for none of them, and was judged for none.
      const state = kind !== 'unknown' && adjusts(o, d.by) ? { [kind]: step(rec.adjust[kind] ?? FRESH, entry) } : {}
      await $.store.set(RECORD, { since: rec.since || new Date(await $.clock.now()).toISOString().slice(0, 10), entries: [...rec.entries, entry].slice(-KEEP), adjust: { ...rec.adjust, ...state } })
    } catch {
      // Nothing is learned from this one.
    }
  }
  writing = writing.then(run, run)

  return writing
}
// shortcut: a count for one week, to decide whether to skip clear prompts. Remove it, or say so in the README, before a release.
// Two numbers and the day it began, no prompt text. Two sessions writing at once can lose one, which a rough share can bear.
const CLEAR_COUNT = 'clearCount'
function countClear($: EngineInterface, o: PluginOptions, text: string) {
  if (o.learn === false) return
  const run = async () => {
    try {
      const was = (await $.store.get(CLEAR_COUNT)) as { since: string; checked: number; clear: number } | undefined
      const { since, checked, clear } = was ?? { since: new Date(await $.clock.now()).toISOString().slice(0, 10), checked: 0, clear: 0 }
      await $.store.set(CLEAR_COUNT, { since, checked: checked + 1, clear: clear + (looksClear(text) ? 1 : 0) })
    } catch {
      // This one is not counted.
    }
  }
  writing = writing.then(run, run)
}
/** `went`, with `write` run once the prompt has gone, or `back` when it was refused on its way. Never awaited, and a prompt that did not go writes nothing. */
const after = <T extends { drop?: unknown } | undefined>(went: Promise<T>, write: () => unknown, back?: () => unknown) => {
  void Promise.resolve(went)
    .then(to => (to?.drop === undefined ? write() : back?.()))
    .catch(() => undefined)

  return went
}
/** The row's Forget: erases the record's one key, and nothing else. */
const forget = async ($: EngineInterface) => {
  // Serialize Forget with recordEnd so an older write cannot restore erased entries.
  const erase = async () => { await $.store.delete(RECORD) }
  writing = writing.then(erase, erase)
  const isGone = await writing.then(
    () => true,
    () => false,
  )
  if (isGone) await update($, setup, s => ({ ...s, isCounting: false }))
  $.ui.toast(isGone ? 'Ape-PI: the record is erased.' : 'Ape-PI could not erase the record. Press Forget again.')
}

/** What one rewrite waits for: the saved keys, the setup, and the one call. A declaration, as `improve` hands it $. `switched` stands in for the record when given. */
async function ask($: EngineInterface, o: PluginOptions, who: string, text: string, system: string, isPush: boolean, rows?: readonly SessionMessage[], switched?: readonly string[]) {
  await refresh($, 'keys', saved)
  const api = apis(o)[who]
  if (api && (api.how !== 'none' ? !api.key : Boolean(api.note) && !saved[who])) {
    await update($, setup, s => ({ ...s, keyed: Object.keys(saved) }))
    throw failure(`${api.name} was disconnected in another session. Connect it again or pick another AI.`)
  }
  if (!api && who !== 'codex' && who !== 'claude') throw failure(`"${who}" is not set up. Pick another AI in the dropdown.`)
  // The model the dropdown shows when none was picked is the one used.
  const listed = api && !api.model ? ((await read($, setup)).models?.[0] ?? '') : ''
  // Pushing further is asked for by hand and is worth a stronger model: Opus 5.6 took 6 to 10 seconds when measured, against 2 to 10 for Haiku.
  // The hint that a prompt is a pick goes only where the chat it picks from is shown.
  // The one learned sentence, for the kinds the record has it switched on for, and for Claude alone: the record is not read at all for another AI.
  // Never on a push, which asks for more and not less.
  const kinds = isPush || !adjusts(o, who) ? [] : (switched ?? (await learnt($)))
  const full = system + learned(kinds)
  const got: { text: string; shown?: string; saw?: string } =
    who === 'claude' ? await askClaude($, full, text, o.autoSend !== true, isPush ? PUSH_MODEL : 'haiku', pointsBack(text) ? NARROW : '', rows) : { text: await (api ? askApi($, api, full, text, listed) : askCodex($, full, text)) }

  return { ...got, api, listed, kinds }
}

/**
 * One rewrite, checked: what the row shows and what decides whether it may go unread. `rows` stands in for the chat when given, and `switched` for the kinds the record has the learned sentence on for.
 * It and the helpers it hands $ to are declarations, not arrows: check/probe.ts imports it, and the engine follows $ past an import only into those.
 */
export async function improve($: EngineInterface, o: PluginOptions, who: string, text: string, isPush = false, rows?: readonly SessionMessage[], switched?: readonly string[]) {
  const style = str(o.style)
  const system = INSTRUCTIONS + (isPush ? PUSH : styleNote(style))
  const by = names(o)[who] ?? who
  if (who !== 'claude' && holdsKey(text)) throw failure(`Your prompt looks like it holds a key or token, so it was not sent to ${by}.`)
  // The plugin's own limit on all a prompt waits for, the reads before the call as much as the call. An answer that comes later is dropped.
  const got = await within($, (who === 'codex' ? CODEX_MS : CHAT_MS) + OWN_MS, ask($, o, who, text, system, isPush, rows, switched), undefined)
  if (!got) throw failure(`${by} took too long to answer, so it was not used.`)
  const { api, listed } = got
  const { kind, goal, answer } = head(clean(got.text))
  // Everything the rewrite is checked for is one list, in criteria.ts. `kind` is the rewriter's own word for the prompt.
  const seen = (said: string) => judge({ typed: text, shown: got.shown ?? text, answer: said, kind, style })
  const first = seen(answer)
  const refused = first.find(f => f.does === 'refuse')
  if (refused) throw failure(`${by} ${refused.says}`)
  const flags = first.filter(f => f.does === 'flag')
  // The line is drawn in the row, and may quote what was typed.
  const doubt = clean(flags.map(f => f.says).join(' '))
  const named = flags.reduce((sum, f) => sum + f.found.length, 0)
  let mended = ''
  if (doubt) {
    const found = `The rough prompt:\n\n${text}\n\nThe rewrite:\n\n${answer}\n\nWhat the check found:\n\n${doubt}`
    // Mending is one sentence's work, so the quick model does it, also after a push. A reply that reached the cap may be cut off.
    const again = got.shown !== undefined
      ? $.model.complete({ model: 'haiku', system: REPAIR, prompt: found, maxTokens: 8000, timeoutMs: REPAIR_MS }).then(r => (r.isAnswered && !(r.usage.output_tokens >= 8000) ? r.text : ''))
      : api && (api.model || listed)
        ? askApi($, api, REPAIR, found, listed, REPAIR_MS)
        : // Codex takes longer to start than the wait allows, and a service with no model named would be asked for its list first: those keep their check line.
          Promise.resolve('')
    mended = head(clean(await within($, REPAIR_MS, again.catch(() => ''), ''))).answer
  }
  // A note in place of the prompt ("Fixed."), a command, a refusal, a mend the check still flags, or one that changed more than what the check named
  // (a dropped request, an added line of its own) is not the mend asked for.
  const second = mended ? seen(mended) : []
  const said = parts(answer)
  const now = parts(mended)
  const [was, is] = [new Set(said), new Set(now)]
  const isMended = mended.length >= answer.length / 3 && said.filter(part => !is.has(part)).length <= named && now.filter(part => !was.has(part)).length <= named && second.every(f => f.does === 'hold')
  // A stop nobody asked for never goes out: what the mend left in is cut here.
  const kept = isMended ? mended : answer
  const cut = first.some(f => f.id === 'ask') ? withoutStops(text, kept, kind) : kept
  const isCut = cut !== kept
  const final = isCut ? seen(cut) : isMended ? second : first
  // Removing a first sentence can expose a command or refusal, or leave no prompt at all.
  const invalid = final.find(f => f.does === 'refuse')
  if (invalid) throw failure(`${by} ${invalid.says}`)
  const isClean = isMended || (isCut && final.every(f => f.does === 'hold'))
  // Why this rewrite would not be sent with nobody reading it. Looked at only when "Send without asking" is on.
  const hold = clean(final.filter(f => f.does === 'hold').map(f => f.says).join('; '))

  return { answer: isCut ? cut : kept, saw: got.saw, kind, goal, doubt: isClean ? '' : clean(final.filter(f => f.does === 'flag').map(f => f.says).join(' ')), mended: isClean ? doubt : '', hold, fired: final.map(f => f.id), adjusted: got.kinds.includes(kind) }
}

const isConnected = (who: string, o: PluginOptions, s: Setup) => {
  const api = apis(o)[who]
  // A service with no key that may keep what it is sent is used only once the person has agreed to that.
  const isOpen = api?.how === 'none' && (!api.note || (s.keyed ?? []).includes(who))

  return who === 'claude' || (who === 'codex' ? s.codex === 'ok' : isOpen || Boolean(api?.key))
}

const checkCodex = async ($: EngineInterface) => {
  const codex = await findCodex($).then(
    // A check that cannot run counts as signed out, so the row offers Connect.
    bin => $.process.run([(codexBin = bin), 'login', 'status'], { cwd: '/' }).then(r => (r.exitCode === 0 ? 'ok' : 'signedOut') as Setup['codex'], () => 'signedOut' as const),
    () => 'missing' as const,
  )
  await update($, setup, s => ({ ...s, codex }))

  return codex
}

/** Opens Codex's own sign-in in the browser and waits for it. */
const connectCodex = async ($: EngineInterface) => {
  await $.process.run([codexBin ?? 'codex', 'login'], { cwd: '/', timeoutMs: 300_000 }).catch(() => undefined)
  const isIn = (await checkCodex($)) === 'ok'
  $.ui.toast(isIn ? 'Codex is connected.' : 'The Codex sign-in did not finish. Press Connect Codex to try again.')
}

// The sign-in call swaps a code for a key. It is small, and waits no longer than this.
const SIGN_IN_MS = 20_000
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Opens the Connect steps for `who`. A browser sign-in gets a fresh one-time page to send the person to. */
const openConnect = async ($: EngineInterface, o: PluginOptions, who: string) => {
  let link = apis(o)[who]?.link ?? ''
  if (apis(o)[who]?.how === 'code') {
    verifier = crypto.randomUUID() + crypto.randomUUID()
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
    link = `https://openrouter.ai/auth?code_challenge=${challenge}&code_challenge_method=S256&key_label=Ape-PI`
  }
  await update($, setup, s => ({ ...s, connecting: who, link, problem: '' }))
}

/** Takes what the person pasted (a key, or a sign-in code), proves it with one real call, and only then saves it. */
const finishConnect = async ($: EngineInterface, o: PluginOptions, who: string, pasted: string) => {
  const api = apis(o)[who]
  if (!api || !pasted.trim()) return
  const fail = (problem: string) => update($, setup, s => ({ ...s, problem }))
  let key = pasted.trim()
  // Checked before anything is sent: a paste of some other text (a note, two lines, a password) goes to no service and is not saved.
  if (!KEY.test(key)) return fail(`That does not look like a ${api.how === 'code' ? 'code' : 'key'}: it is one line with no spaces, at least 8 characters long. Copy it again and paste only that.`)
  if (api.how === 'code') {
    const res = await within(
      $,
      SIGN_IN_MS,
      $.http
        .fetch('https://openrouter.ai/api/v1/auth/keys', {
          method: 'POST',
          redirect: 'manual',
          timeoutMs: SIGN_IN_MS,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: key, code_verifier: verifier, code_challenge_method: 'S256' }),
        })
        .catch(() => undefined),
      undefined,
    )
    key = str(json(res?.text ?? '')?.key)
    if (!KEY.test(key)) {
      // A code works once and for ten minutes, so a retry needs a new page.
      await openConnect($, o, who)

      return fail('That code was not accepted. Open the sign-in page again for a new code.')
    }
  }
  // Only a refused key is thrown away. No credit, a model that moved or a service that is down says nothing
  // against the key, and a sign-in code cannot be used twice to get it again.
  let note = ''
  try {
    await askApi($, { ...api, key }, 'Reply with the word OK.', 'OK?')
  } catch (err) {
    note = err instanceof Error ? err.message : String(err)
    if ((err as { isKey?: boolean }).isKey) return fail(`${note} Paste again to retry.`)
  }
  await keep($, 'keys', saved, who, key)
  await update($, setup, s => ({ ...s, connecting: '', link: '', problem: '', keyed: Object.keys(saved) }))
  $.ui.toast(note ? `${api.name}: the key is saved, but the test call failed. ${note}` : `${api.name} is connected.`)
  await listModels($, o, who)
}

/** Makes `mine` what is stored now: another session may have saved or removed entries since this one read them. */
// The store is a file on this computer that anything can have written. Only an entry that is a text of the right shape is taken:
// a key is one line of key characters ("agreed" stands for a yes), and a model is a short name with nothing unseen in it.
async function refresh($: EngineInterface, name: 'keys' | 'models', mine: Record<string, string>) {
  const stored: unknown = await $.store.get(name)
  for (const id of Object.keys(mine)) delete mine[id]
  if (!stored || typeof stored !== 'object') return
  for (const [id, value] of Object.entries(stored)) {
    if (typeof value === 'string' && (name === 'keys' ? /^[\w.~+/=:-]{1,400}$/.test(value) : value.length > 0 && value.length <= 200 && value === clean(value))) mine[id] = value
  }
}

/** Writes one entry of a stored map. */
const keep = async ($: EngineInterface, name: 'keys' | 'models', mine: Record<string, string>, who: string, value: string) => {
  await refresh($, name, mine)
  if (value) mine[who] = value
  else delete mine[who]
  await $.store.set(name, mine)
}

/** The yes to a service that asks for no key but may keep prompts. It is kept like a key, and Disconnect takes it back. */
const agree = async ($: EngineInterface, o: PluginOptions, who: string) => {
  await keep($, 'keys', saved, who, 'agreed')
  await update($, setup, s => ({ ...s, keyed: Object.keys(saved) }))
  await listModels($, o, who)
}

const disconnect = async ($: EngineInterface, who: string) => {
  await keep($, 'keys', saved, who, '')
  await update($, setup, s => ({ ...s, keyed: Object.keys(saved) }))
}

/** Loads the models `who` offers, for the row's second dropdown. None when the service will not list them: the row keeps its typing box. */
const listModels = async ($: EngineInterface, o: PluginOptions, who: string) => {
  const api = apis(o)[who]
  let models: string[] = []
  if (api && isSafeUrl(api.url) && isConnected(who, o, await read($, setup))) {
    const res = await $.http
      .fetch(api.url.replace(/chat\/completions$/, 'models'), { headers: api.key ? { authorization: `Bearer ${api.key}` } : {}, ...LIST })
      .catch(() => undefined)
    const data: unknown = res?.ok ? json(res.text)?.data : undefined
    if (Array.isArray(data)) {
      // A dropdown holds 64 entries at most: chat models only, the newest first where the service dates them.
      // A service on this computer keeps its own order: its first model is used until the person picks one.
      models = api.how !== 'none'
        ? [...data]
            .sort((a, b) => (Number(b?.created) || 0) - (Number(a?.created) || 0))
            .map(modelId)
            .filter(Boolean)
            .slice(0, MAX_LISTED)
            .sort()
        : data.map(modelId).filter(id => id && (api.listed?.test(id) ?? true)).slice(0, MAX_LISTED)
    }
  }
  // The person may have picked another AI while this one answered.
  if ((await read($, provider)) === who) await update($, setup, s => ({ ...s, models }))
}

/** The Model button's box: a model ID for `who`, or empty to go back to the default. */
const setModel = async ($: EngineInterface, who: string, value: string) => {
  const api = apis({})[who]
  // With no key, only the models the service gives away answer.
  // Stored as it is read back: nothing unseen in it, and no longer than a name is.
  const id = clean(value).trim().slice(0, 200)
  if (id && api?.listed && !api.listed.test(id)) return $.ui.toast(`${api.name} answers here only for its free models: their IDs end in "free".`)
  await keep($, 'models', chosen, who, id)
  await update($, setup, s => ({ ...s, isNaming: false }))
}

// Ends the wait of the rewrite under way. The call itself cannot be stopped: its answer is dropped when it comes.
let stop: ((id: number) => void) | undefined
// Submit hooks still running, each prompt with the draft it started: when the engine gives up on one, that draft alone is let go.
const under = new Map<string, number>()
// True from a submit's claim until its draft is written.
let isStarting = false
// Drafts whose prompt went to Claude while the row could not be cleared. The row does not offer them again, and Send does nothing for them.
const sent = new Set<number>()
// Drafts being pushed further: the push says where their skill line went.
const pushing = new Set<number>()
/** The draft as the row may offer it: none when its prompt already went to Claude. */
const live = (d: Draft | null) => (d && sent.has(d.id) ? null : d)
// Buttons belong to one rendering of a draft. A late press must not affect a replacement or a send in progress.
const matches = (now: Draft | null, d: Draft) => now?.id === d.id && now.status === d.status && now.status !== 'sending' && !sent.has(d.id)
const removeDraft = async ($: EngineInterface, d: Draft) => {
  let cleared = false
  await update($, draft, now => {
    cleared = matches(now, d)
    return cleared ? null : now
  })
  return cleared
}

const discard = async ($: EngineInterface, o: PluginOptions, d: Draft) => {
  if (!(await removeDraft($, d))) return
  if (d.status === 'working') stop?.(d.id)
  else void recordEnd($, o, d, 'discarded')
  await offerBack($)
}

/** A cancelled prompt as the row holds it: the person's words, with Try again, Edit, Send my original and Discard beside them. */
const kept = async ($: EngineInterface, text: string, error: string): Promise<Draft> => ({ id: await $.clock.now(), status: 'failed', by: await read($, provider), original: text, improved: '', error })

/** Puts the oldest prompt that was set aside into the row, when the row is free. Answers the prompt it put there. */
const offerBack = async ($: EngineInterface) => {
  const [text] = await read($, aside)
  if (text === undefined || (await read($, draft))) return undefined
  const held = await kept($, text, 'Cancelled earlier. The chat box was busy, so your prompt is kept here.')
  let isShown = false
  await update($, draft, now => {
    isShown = now === null

    return now ?? held
  })
  if (isShown) await update($, aside, list => list.filter((_, i) => i > 0))

  return isShown ? text : undefined
}

/** Lets go of the draft `id` as its prompt goes to Claude: that draft, never a newer one. A row that will not clear must not offer the prompt again. */
const letGo = ($: EngineInterface, id: number) =>
  update($, draft, now => (now?.id === id ? null : now))
    .then(() => offerBack($))
    .catch(() => void sent.add(id))

/** Runs one rewrite as the held draft. Answers the finished draft, or nothing when it was cancelled meanwhile. */
const start = async ($: EngineInterface, o: PluginOptions, original: string, isPush = false, at?: number) => {
  const id = at ?? (await $.clock.now())
  const base = { id, by: await read($, provider), original, improved: '' }
  await update($, draft, (): Draft => ({ ...base, status: 'working' }))
  isStarting = false
  let done: Draft
  try {
    const work = improve($, o, base.by, original, isPush)
    const gone = new Promise<never>((_, reject) => {
      stop = target => {
        if (target === id) reject(new Error('Cancelled.'))
      }
    })
    // Whichever loses the race still settles later, with nobody waiting for it.
    work.catch(() => undefined)
    gone.catch(() => undefined)
    const { answer, saw, kind, goal, doubt, mended, hold, adjusted } = await Promise.race([work, gone])
    done = { ...base, status: 'ready', improved: answer, ...(saw ? { saw } : {}), ...(kind ? { kind } : {}), ...(goal ? { goal } : {}), ...(doubt ? { doubt } : {}), ...(mended ? { mended } : {}), ...(hold ? { hold } : {}), ...(adjusted ? { adjusted } : {}), ms: (await $.clock.now()) - id }
  } catch (err) {
    const said = clean(err instanceof Error ? err.message : String(err))
    done = { ...base, status: 'failed', error: (err instanceof Error && 'isKey' in err ? said : clip(said, 160)) || 'The rewrite failed.' }
  }
  let isKept = false
  await update($, draft, now => {
    isKept = now?.id === id && now.status === 'working'

    return isKept ? done : now
    // A row that cannot take the result must not show this rewrite as under way for ever: its own draft goes, and the caller hears of the failure.
  }).catch(async err => {
    await update($, draft, now => (now?.id === id ? null : now)).catch(() => undefined)
    throw err
  })

  // Not waited for: the rewrite can be sent before a skill is found.
  if (isKept && done.status === 'ready' && !isPush && done.improved !== original.trim() && o.skills !== false && o.autoSend !== true) void suggest($, done).catch(() => undefined)

  return isKept ? done : undefined
}

// The skills the person turned down, by name, in $.store. They are not offered again.
const REFUSED = 'refusedSkills'
const refused = async ($: EngineInterface) => {
  const list = await $.store.get(REFUSED)
  return Array.isArray(list) ? list.filter(n => typeof n === 'string') : []
}
// Nothing from a prompt that holds a key is searched, so nothing is said about a search.
const mayNotSearch = (d: Draft) => holdsKey(d.original) || holdsKey(d.improved)
/** Looks for one skill that fits the draft `d` and offers it. Answers whether one was found. The row shows how it goes. */
const suggest = async ($: EngineInterface, d: Draft) => {
  // Push further swaps the draft under a search. A ready one for the same prompt takes the outcome; until then it stays with `d`, which push() moves.
  const at = async () => {
    const now = await read($, draft)
    return now?.original === d.original && now.status === 'ready' ? now.id : d.id
  }
  const tell = async (now: Hunt | null) => {
    const id = await at()
    await update($, hunt, was => (was?.draft === id ? now && { ...now, draft: id } : was))
  }
  if (mayNotSearch(d)) return false
  await update($, hunt, (): Hunt => ({ draft: d.id, status: 'looking' }))
  try {
    const has = await $.command.list()
    // A follow-up says little on its own ("make it nicer"): its rewrite names the job.
    const found = await findSkill($, d.kind === 'follow-up' ? d.improved : d.original, new Set([...has.map(c => c.name.replace(/^.*:/, '')), ...(await refused($))]))
    // A skill offered or downloading for this draft meanwhile stays.
    if (found && (await read($, draft))?.original === d.original) {
      const id = await at()
      await update($, skill, (now): Skill | null => (now?.draft === id ? now : { ...found, draft: id, status: 'offered' }))
    }
    await tell(found ? null : { draft: d.id, status: 'none' })
    return !!found
  } catch (error) {
    await tell({ draft: d.id, status: 'failed' })
    throw error
  }
}
/** The card's Find a skill. Unlike the search that runs by itself, it says how it went. */
const lookForSkill = async ($: EngineInterface, d: Draft) => {
  const under = await read($, hunt)
  if (under?.draft === d.id && under.status === 'looking') return
  $.ui.toast('Ape-PI: looking for a skill on skills.sh…')
  const isFound = await suggest($, d).catch(() => undefined)
  if (!isFound) $.ui.toast(isFound === false ? 'Ape-PI: no skill on skills.sh clearly fits this prompt.' : 'Ape-PI: the skill search could not finish. Try again.')
}
/** Adds the line that uses an installed skill to the draft `id` it belongs to, once. Answers whether that draft has it. */
const addUse = async ($: EngineInterface, id: number) => {
  const s = await read($, skill)
  const use = s?.draft === id ? s.use : undefined
  let isThere = false
  if (use) await update($, draft, now => {
    isThere = now?.id === id && now.status === 'ready' && !sent.has(id)
    return isThere && now && !now.improved.includes(use) ? { ...now, improved: `${now.improved}\n\n${use}` } : now
  })
  return isThere
}

// The download and the send can both end up here for one skill: it is said once.
const sayGone = async ($: EngineInterface, name: string) => {
  let isSaid = false
  await update($, skill, now => {
    isSaid = now?.name === name && now.isTold === true
    return now?.name === name ? { ...now, isTold: true } : now
  })
  if (!isSaid) $.ui.toast(`The ${name} skill is installed, but its line is not in your prompt, so ask Claude to use it.`)
}
const isIt = (now: Skill | null, s: Skill): now is Skill => now?.name === s.name && now.source === s.source && now.status === 'getting'
/** The row's Get skill: downloads it, then adds a line to the rewrite that has Claude use it. A second press does nothing. */
const getSkill = async ($: EngineInterface, s: Skill) => {
  let isMine = false
  await update($, skill, (now): Skill | null => {
    isMine = now?.draft === s.draft && now.name === s.name && now.status === 'offered'
    return isMine && now ? { ...now, status: 'getting', error: undefined } : now
  })
  if (!isMine) return
  try {
    const use = `Use the ${s.name} skill for this. Its instructions are in ${await installSkill($, s)}.`
    // Push further may have moved the skill to a newer draft meanwhile. A push still running adds the line when it ends.
    let at = s.draft
    await update($, skill, (now): Skill | null => (isIt(now, s) ? ((at = now.draft), { ...now, status: 'had', use }) : now))
    // While this draft is pushed or sent, how that ends decides what is said. Another prompt's rewrite decides nothing.
    if (!(await addUse($, at)) && !pushing.has(at)) {
      const shown = await read($, draft)
      if (!(shown?.id === at && shown.status === 'sending') && !shown?.improved.includes(use)) await sayGone($, s.name)
    }
  } catch (err) {
    const error = clean(err instanceof Error ? err.message : String(err))
    let at = -1
    await update($, skill, (now): Skill | null => (isIt(now, s) ? ((at = now.draft), { ...now, status: 'offered', error }) : now))
    // The row shows the error only beside the draft the skill was found for, while that one waits.
    const shown = await read($, draft)
    if (shown?.id !== at || shown.status !== 'ready') $.ui.toast(`The ${s.name} skill was not installed. ${error}`)
  }
}
const refuseSkill = async ($: EngineInterface, s: Skill) => {
  await update($, skill, now => (now?.draft === s.draft ? null : now))
  await $.store.set(REFUSED, [...(await refused($)), s.name].slice(-200))
}

/** Sends `text` to Claude for the draft `d`. The draft goes only once Claude has taken it, and a second press does nothing. */
const send = async ($: EngineInterface, o: PluginOptions, d: Draft, text: string, end: End) => {
  // A row drawn before its prompt went to Claude may still show Send: the press sends nothing and empties the row.
  if (sent.has(d.id)) return void (await update($, draft, now => (now?.id === d.id ? null : now)))
  // The hook that started this draft has not answered yet: it sends the prompt itself, or leaves the row to the person. Until then a press sends nothing.
  if ([...under.values()].includes(d.id)) return
  let isMine = false
  await update($, draft, (now): Draft | null => {
    isMine = matches(now, d)

    return isMine ? { ...d, status: 'sending' } : now
  })
  if (!isMine) return
  const entered = await $.prompt.submit({ text, asUser: true }).catch(() => undefined)
  const isIn = entered !== undefined && entered.drop === undefined
  await update($, draft, now => (now?.id !== d.id ? now : isIn ? null : { ...d, error: `Claude did not take it. ${d.status === 'failed' ? 'Press Send my original again' : 'Try again'}.` }))
  if (isIn) void recordEnd($, o, d, end, text.length)
  // A skill can have landed while the send was out: a refused draft still takes its line, and a prompt sent without it is said.
  const s = await read($, skill)
  if (!isIn) await addUse($, d.id)
  else if (s?.draft === d.id && s.use && !text.includes(s.use)) await sayGone($, s.name)
  await offerBack($)
}

// Nobody reads an auto-sent rewrite first, so it must come from a service with a known address: not Custom, not a local port, not one with no key.
// Nor one the check line speaks about, one that was mended, or one that any `hold` entry of the criteria list fired on (`d.hold` says which).
const canAuto = (o: PluginOptions, d: Draft) => d.status === 'ready' && o.autoSend === true && !d.doubt && !d.mended && !d.hold && apis(o)[d.by]?.how !== 'none'

/** Puts a cancelled prompt in the chat box, after anything typed there meanwhile. A box that will not take it leaves it held in the row, and a row taken by a newer prompt leaves it set aside until the row is free. Answers where it went. */
const giveBack = async ($: EngineInterface, text: string) => {
  // A box that fails is a box that is busy: the person pressed Cancel, so the prompt is kept, never sent.
  const { isFilled } = await $.prompt.fill({ text, mode: 'append' }).catch(() => ({ isFilled: false }))
  if (isFilled) return 'box'
  let isShown = false
  // A row that cannot be written is a row that is taken.
  await kept($, text, 'Cancelled. The chat box was busy, so your prompt is kept here.')
    .then(held =>
      update($, draft, now => {
        isShown = now === null

        return now ?? held
      }),
    )
    .catch(() => (isShown = false))
  if (isShown) return 'row'
  // The one write of this path that may fail the hook: with the box, the row and this list all refusing, the prompt is sent on, not lost.
  await update($, aside, list => [...list, text])

  // The row may have come free just before that write, with nothing left to offer it then.
  return (await offerBack($).catch(() => undefined)) === text ? 'row' : 'aside'
}

/** Notes whether the chat has grown long, for the row's notice. */
const noteDepth = async ($: EngineInterface) => {
  const isDeep = (await $.session.turns().catch(() => 0)) >= DEEP_TURNS
  if (((await read($, setup)).isDeep ?? false) !== isDeep) await update($, setup, s => ({ ...s, isDeep }))
}

// The row's words under way from its box, by session. One Enter can reach the row twice: the second, with the same words, is the same prompt, so it is dropped and a Cancel gives the prompt back once.
const fromRow = new Set<string>()

// From the row's own box: nothing is waiting in the chat box, so a rewrite that needs no approval is sent from here.
const fromBox = async ($: EngineInterface, o: PluginOptions, text: string) => {
  if (!text.trim()) return
  // Keyed by session too: the same words typed in another session are another prompt.
  const key = JSON.stringify([await $.session.id().catch(() => ''), text])
  if (fromRow.has(key)) return
  fromRow.add(key)
  try {
    await fromBoxOnce($, o, text)
  } finally {
    fromRow.delete(key)
  }
}

const fromBoxOnce = async ($: EngineInterface, o: PluginOptions, text: string) => {
  // A row taken by another prompt meanwhile, or a rewrite that cannot start, gives the prompt back like a cancelled one.
  let isBegun = false
  const d = await read($, draft)
    .then(now => (live(now) ? undefined : ((isBegun = true), start($, o, text))))
    .catch(() => null)
  // No hook stands behind this prompt for the engine to send it on: with the box, the row and the set-aside list all refusing, it is sent from here, not lost.
  if (!d) {
    await giveBack($, text).catch(() => $.prompt.submit({ text, asUser: true }))
    // A rewrite that began and was cancelled. A row that was taken, or one that could not take the result, began or ended none.
    if (isBegun && d === undefined) void recordEnd($, o, { by: await read($, provider).catch(() => 'off'), original: text }, 'cancelled')
  } else if (d.status === 'failed') void recordEnd($, o, d, 'failed')
  else if (canAuto(o, d)) await send($, o, d, d.improved, 'unread')
}

/** The row's Push further: the same prompt again, bolder, in place of the ready draft `d`. A second press, or one after Send, does nothing. */
const push = async ($: EngineInterface, o: PluginOptions, d: Draft) => {
  let isMine = false
  await update($, draft, now => {
    isMine = matches(now, d)

    return isMine ? null : now
  })
  if (!isMine) return
  pushing.add(d.id)
  // A pushed rewrite adds the most, so it is never sent from here: it waits to be read.
  const pushed = await start($, o, d.original, true).catch(() => null)
  if (pushed?.status === 'ready') {
    // The skill was found for these same words, so it moves along, and so does the line that uses it.
    await update($, skill, now => (now?.draft === d.id ? { ...now, draft: pushed.id } : now))
    await update($, hunt, now => (now?.draft === d.id ? { ...now, draft: pushed.id } : now))
    await addUse($, pushed.id)
    pushing.delete(d.id)
    return void recordEnd($, o, d, 'pushed')
  }
  // A push that failed, could not start or was cancelled costs nothing: the first rewrite is back, unless another prompt is held by now.
  const error = pushed ? `Push further did not work. ${pushed.error ?? ''}` : pushed === null ? 'Push further did not work.' : 'Push further was cancelled.'
  let isBack = false
  await update($, draft, now => {
    isBack = !now || now.id === pushed?.id

    return isBack ? { ...d, error } : now
  })
  // A skill can have landed while the push ran. With the row taken, its line has nowhere to go.
  const hasUse = isBack && (await addUse($, d.id))
  pushing.delete(d.id)
  const s = await read($, skill)
  if (!hasUse && s?.draft === d.id && s.status === 'had') await sayGone($, s.name)
  // The push itself ended as a failure or a cancel. The first rewrite is still open: its own end is written down when it comes.
  if (pushed) void recordEnd($, o, pushed, 'failed')
  else if (pushed === undefined) void recordEnd($, o, { by: d.by, original: d.original }, 'cancelled')
  // The row was taken meanwhile: the prompt waits its turn like any other that found the row busy.
  if (!isBack) await update($, aside, list => [...list, d.original]).then(() => offerBack($))
}

/** The row's Try again: the same prompt once more. The row is not offered to a prompt set aside in between, which would take this one's place. */
const retry = async ($: EngineInterface, o: PluginOptions, d: Draft) => {
  let isMine = false
  await update($, draft, now => {
    isMine = matches(now, d)

    return isMine ? null : now
  })
  if (isMine) await fromBox($, o, d.original)
}

const pick = async ($: EngineInterface, o: PluginOptions, value: string) => {
  if (!Object.hasOwn(names(o), value)) return
  await update($, provider, () => value)
  // The old service's models go at once: the new list can take a while.
  await update($, setup, s => ({ ...s, connecting: '', problem: '', isNaming: false, models: [] }))
  // A rewrite under way was for the old choice: its prompt goes back to the box.
  let cancelled: number | undefined
  await update($, draft, now => {
    cancelled = now?.status === 'working' ? now.id : undefined
    return cancelled === undefined ? now : null
  })
  if (cancelled !== undefined) stop?.(cancelled)
  await offerBack($)
  await $.store.set('provider', value)
  if (value === 'codex') await checkCodex($)
  await listModels($, o, value)
}

// Minimize, Maximize and Hide others, kept for the next session as Ponytail keeps its Details toggle.
const setView = async ($: EngineInterface, next: View) => {
  await update($, view, () => next)
  await $.store.set('view', next)
}

const edit = async ($: EngineInterface, o: PluginOptions, d: Draft) => {
  if (!matches(await read($, draft), d) || [...under.values()].includes(d.id)) return
  const text = d.improved || d.original
  const { isFilled } = await $.prompt.fill({ text }).catch(() => ({ isFilled: false }))
  if (!isFilled) return $.ui.toast('The chat box is busy. Close what is open there, then press Edit again.')
  // Install the one-use handoff before the empty row becomes visible. Enter can arrive
  // before the state write answers, so never put the handoff back after a successful write.
  const previous = editing
  let cleared = false
  const rollback = () => {
    if (editing === d) editing = previous
  }
  try {
    await update($, draft, now => {
      cleared = matches(now, d)
      if (!cleared) {
        rollback()
        return now
      }
      editing = d
      return null
    })
  } catch (err) {
    rollback()
    throw err
  }
  if (!cleared) return
  if (previous) void recordEnd($, o, previous, 'discarded')
  await offerBack($)
}

export const register: Register = (on, options) => {
  // False under `claude -p`: nobody is there to approve, so prompts pass untouched.
  let isInteractive = false
  // The name the engine knows this plugin's row by, learnt when the row is drawn.
  let self = ''

  on('session.start', async ($, e, next) => {
    isInteractive = e.isInteractive
    // Whatever goes wrong while Ape-PI gets ready, the session starts. What was not read stays at its safe default: rewriting off.
    try {
      // A first run starts on Claude, which needs no setup and sends the prompt to no one new.
      const first = await $.store.get('provider')
      const stored = str(first)
      // Only a name the dropdown offers: a stored "constructor" is no AI.
      await update($, provider, () => (Object.hasOwn(names(options), stored) ? stored : first === undefined ? 'claude' : 'off'))
      const seen = await $.store.get('view')
      if (seen && typeof seen === 'object') {
        const { isMini, isSolo } = seen as Partial<View>
        await update($, view, () => ({ isMini: isMini === true, isSolo: isSolo === true }))
      }
      await refresh($, 'keys', saved)
      await refresh($, 'models', chosen)
      await update($, setup, s => ({ ...s, connecting: '', link: '', problem: '', isNaming: false, keyed: Object.keys(saved) }))
      if (isInteractive) {
        const who = await read($, provider)
        // Load the dropdown while counting turns. A slow service must not hold up the session.
        void listModels($, options, who).catch(() => undefined)
        await noteDepth($)
        if (who === 'codex') await checkCodex($)
      }
    } catch {
      await update($, provider, () => 'off').catch(() => undefined)
    }
    editing = undefined
    await update($, skill, now => (now?.status === 'getting' ? null : now))
    await update($, hunt, now => (now?.status === 'looking' ? null : now))
    // A reload mid-rewrite: the prompt is kept, with Try again beside it.
    await update($, draft, (now): Draft | null =>
      now?.status === 'working' || now?.status === 'sending'
        ? { ...now, status: 'failed', error: 'The rewrite was interrupted.' }
        : now,
    )

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const isTyped = e.origin.kind === 'composer' || e.origin.kind === 'bridge' || e.origin.kind === 'sdk'
    /** An edited rewrite on its way, with an image or while Ape-PI is off too: sent on as it is, and its one pass is used. Refused, it is still the person's, and the next Enter sends it. */
    const passEdited = () => {
      const was = editing
      if (!was || !isAbout(e.text, was.improved || was.original)) return undefined
      editing = undefined

      return after(next(e), () => recordEnd($, options, was, e.text.trim() === was.improved ? 'sent' : 'edited', e.text.length), () => (editing ??= was))
    }
    if (!isInteractive || !isTyped || e.command || e.isMeta) return next(e)
    // With an image, a few words ("like this") are a prompt of their own: the edited one is still in the box.
    if (e.attachments?.length) return (editing && topicsOf(e.text).size * 2 >= topicsOf(editing.improved || editing.original).size && passEdited()) || next(e)
    await noteDepth($)
    const passed = passEdited()
    if (passed) return passed
    const who = await read($, provider)
    // An AI that is not connected holds nothing: the row offers Connect, and the prompt goes as typed.
    if (who === 'off' || !isConnected(who, options, await read($, setup))) return next(e)
    if (editing) void recordEnd($, options, editing, 'discarded')
    editing = undefined
    if (!isWorthImproving(e.text, options) || live(await read($, draft))) return next(e)

    // Two submits can pass the check above before either has a draft: the later one goes as typed, as when a draft is held.
    if (isStarting) return next(e)
    isStarting = true
    countClear($, options, e.text)
    const id = await $.clock.now().catch(err => {
      isStarting = false
      throw err
    })
    under.set(e.text, id)
    try {
      // Awaited here: time spent inside a `$` call does not count against the hook's budget.
      const d = await start($, options, e.text, false, id)
      // The engine gave up on this hook meanwhile and sent the prompt on: nothing more is done with it.
      if (sent.has(id)) return next(e)
      if (!d) {
        const where = await giveBack($, e.text)
        void recordEnd($, options, { id, by: who, original: e.text }, 'cancelled')

        return { drop: `Ape-PI: cancelled. Your prompt is ${where === 'box' ? 'back in the box' : where === 'row' ? 'kept in the row above the prompt box' : 'kept, and comes back in the row above the prompt box once the prompt there is done'}.` }
      }
      // A rewrite that failed never holds the prompt: it goes to Claude as it was typed, and a toast says why.
      if (d.status === 'failed') {
        await letGo($, id)
        const why = d.error ?? 'The rewrite failed.'

        return after(next(e), () => {
          $.ui.toast(`Ape-PI: ${why}${/[.!?]$/.test(why) ? '' : '.'} Your prompt went to Claude as typed.`)

          return recordEnd($, options, d, 'failed', e.text.length)
        })
      }
      const isUnchanged = d.status === 'ready' && d.improved === e.text.trim()
      if (isUnchanged || canAuto(options, d)) {
        await letGo($, id)

        return after(next({ ...e, text: d.improved }), () => recordEnd($, options, d, 'unread', d.improved.length))
      }

      return { drop: 'Ape-PI is holding your prompt. Choose what to send in the row above the prompt box.' }
    } catch (err) {
      // What this hook started is let go before the engine sends the prompt on.
      await letGo($, id)
      thrown.set(e.text, id)
      throw err
    } finally {
      isStarting = false
      // Only its own entry: the same words typed again meanwhile are a newer hook's, which may still be running.
      if (under.get(e.text) === id) under.delete(e.text)
    }
    // The engine asks this when the hook above threw, answered something it refuses, or ran out of time. The prompt is not Ape-PI's to keep:
    // it goes on as typed, once (a `next` already called is replayed, not run again). A hook that threw has let go of its own draft by then,
    // and one that ran out of time is still running: its draft is let go here. No other prompt's draft is touched, whatever its text or state.
    // This outranks Cancel: were the box, the row and the set-aside list all to refuse a cancelled prompt, a prompt sent is better than a prompt lost.
  }).catch(async ($, e, next) => {
    const id = next.error.kind === 'timeout' ? under.get(e.text) : undefined
    if (id !== undefined) {
      sent.add(id)
      await update($, draft, now => (now?.id === id ? null : now)).catch(() => undefined)
    }
    await offerBack($).catch(() => undefined)
    // The rewrite did not come in time, or its hook threw: the prompt goes as typed, which is a failed rewrite's end.
    const lost = id ?? thrown.get(e.text)
    thrown.delete(e.text)

    return after(next(e), async () => lost !== undefined && recordEnd($, options, { id: lost, by: await read($, provider), original: e.text }, 'failed', e.text.length))
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Button, Input, Link, Select, Text } = $.ui.resolve(e)
    // The terminal draws no Svg: there a clay diamond stands for the logo, and the walk is left out.
    const Svg = e.surface === 'terminal' ? undefined : $.ui.resolve(e).Svg
    const mark = Svg ? <Svg source={LOGO} alt="Ape-PI logo" width={24} height={24} /> : <Text color="claude">◆</Text>
    const who = await read($, provider)
    const d = live(await read($, draft))
    const s = await read($, setup)
    const all = names(options)
    const v = await read($, view)
    const tip = await read($, skill)
    const search = await read($, hunt)
    self = e.plugin ?? self
    // Minimized: one line. A prompt waiting for approval, and Connect steps under way, still show in full.
    if (v.isMini && !d && !s.connecting) {
      return (
        <Box key="row" flexDirection="column" paddingX="sm" paddingY="xs">
          <Box alignItems="center" columnGap="md">
            <Box alignItems="center" columnGap="xs">
              {mark}
              <Text weight="semibold">Ape-PI</Text>
            </Box>
            <Text dimColor size="footnote">{all[who] ?? who}</Text>
            <Box flexGrow={1} />
            <Button key="maximize" plain dimColor label="Maximize" onPress={() => setView($, { isMini: false, isSolo: false })} />
          </Box>
        </Box>
      )
    }
    // The app skips a handler that runs over 10 s, and a rewrite or a send can: those start the work and return.
    // Wraps: on a narrow window the buttons drop to a second line instead of running over each other.
    const rows = [
      <Box flexWrap="wrap" alignItems="center" columnGap="md" rowGap="xs">
        <Box alignItems="center" columnGap="xs">
          {mark}
          <Text weight="semibold">Ape-PI</Text>
        </Box>
        <Select
          key="provider"
          label="improve with"
          value={who}
          options={Object.entries(all).map(([value, label]) => ({ value, label }))}
          onSelect={value => void pick($, options, value)}
        />
        {/* Not for Claude, which needs no connection, nor beside Disconnect, which says it already. */}
        {who !== 'off' && who !== 'claude' && !s.keyed?.includes(who) && isConnected(who, options, s) ? <Text color="success" size="footnote">connected</Text> : null}
        {s.keyed?.includes(who) ? <Button key="disconnect" plain dimColor label="Disconnect" onPress={() => void disconnect($, who)} /> : null}
        {!apis(options)[who] || !isConnected(who, options, s) ? null : s.models?.length ? (
          <Select
            key="model"
            label="model"
            value={apis(options)[who]?.model || s.models[0]}
            options={[...new Set([apis(options)[who]?.model || '', ...s.models.slice(0, MAX_LISTED)])].filter(Boolean).map(value => ({ value, label: value }))}
            onSelect={value => void setModel($, who, value)}
          />
        ) : null}
        {/* Beside a full list too: a service can offer more models than the dropdown holds. */}
        {apis(options)[who] && isConnected(who, options, s) && s.models?.length >= MAX_LISTED ? (
          <Button key="othermodel" plain dimColor label="Other model" onPress={() => update($, setup, now => ({ ...now, isNaming: !now.isNaming }))} />
        ) : !apis(options)[who] || !isConnected(who, options, s) || s.models?.length ? null : (
          <Button
            key="model"
            plain
            dimColor
            label={apis(options)[who]?.model || 'Model: first installed'}
            onPress={() => update($, setup, now => ({ ...now, isNaming: !now.isNaming }))}
          />
        )}
        {/* The quiet controls keep to the right edge as one group; on a narrow window the group drops to its own line, still right-aligned. */}
        <Box flexGrow={1} justifyContent="flex-end" alignItems="center" columnGap="sm">
          {/* Up here, not beside Send: under a long rewrite the card's buttons are out of sight. */}
          {d?.status === 'ready' && options.skills !== false && tip?.draft !== d.id && !mayNotSearch(d) && !(search?.draft === d.id && search.status === 'looking') ? <Button key="findskill" plain label="Find a skill" onPress={() => void lookForSkill($, d)} /> : null}
          <Button
            key="minimize"
            plain
            dimColor
            label="Minimize"
            onPress={() => {
              // The row stays open for a held prompt and for Connect steps: without a word, the press would look dead.
              if (d || s.connecting) $.ui.toast('Ape-PI: the row shrinks once this is done.')

              return setView($, { isMini: true, isSolo: false })
            }}
          />
          <Button
            key="solo"
            plain
            dimColor
            label={v.isSolo ? 'Show others' : 'Hide others'}
            onPress={() => setView($, { isMini: false, isSolo: !v.isSolo })}
          />
          <Button key="learning" plain dimColor label={s.isCounting ? 'Hide learning' : 'Learning'} onPress={() => update($, setup, now => ({ ...now, isCounting: !now.isCounting }))} />
        </Box>
      </Box>,
    ]

    // The record as plain counts, drawn here for the person alone: every number comes from the record, and none is a rate.
    if (s.isCounting) {
      const rec = options.learn === false ? undefined : await $.store.get(RECORD).then(recordOf, () => undefined)
      const count = (end: End, kind?: string) => (rec?.entries ?? []).filter(x => x.end === end && (kind === undefined || x.kind === kind)).length
      const lit = Object.keys(KINDS).filter(kind => rec?.adjust[kind]?.phase === 'trial' || rec?.adjust[kind]?.phase === 'kept')
      rows.push(
        <Box flexDirection="column" borderStyle="round" borderColor="subtle" borderDimColor paddingX="sm">
          <Text dimColor>
            {options.learn === false
              ? 'Learning is off in the settings: nothing is recorded and nothing is adjusted.'
              : !rec
                ? 'The record could not be read.'
                : rec.entries.length === 0
                  ? 'Nothing is on record yet. It is kept on this computer only.'
                  : `What you did with each rewrite, counted on this computer since ${rec.since}. It does not say a rewrite helped: Send is also the easy choice, and Ape-PI cannot see what Claude made of it.`}
          </Text>
          {KIND_IDS.filter(kind => rec?.entries.some(x => x.kind === kind)).map(kind => (
            <Text>
              {(Object.hasOwn(KINDS, kind) && KINDS[kind]) || 'a prompt'}: {count('sent', kind)} sent as written, {count('edited', kind)} edited, {count('original', kind)} your original sent, {count('discarded', kind)} discarded
            </Text>
          ))}
          {rec && rec.entries.length > 0 ? <Text dimColor>Also: {count('pushed')} pushed further, {count('failed')} failed, {count('cancelled')} cancelled, {count('unread')} sent without being read.</Text> : null}
          {lit.map(kind => (
            <Text dimColor>
              Staying closer to your words is on for {KINDS[kind]}, {rec?.adjust[kind]?.phase === 'trial' ? `on trial for ${MIN} outcomes` : 'and kept'}: {rec?.adjust[kind]?.seen} so far.
            </Text>
          ))}
          {rec && lit.length === 0 ? <Text dimColor>No wording is adjusted{adjusts(options, who) ? '' : ', and none is while another AI rewrites, "Send without asking" is on or the style is not sharpen'}.</Text> : null}
          {rec && lit.length > 0 && !adjusts(options, who) ? (
            <Text dimColor>It is not added as things are set now: only with Claude as the rewriter, "Send without asking" off and the style sharpen. Another AI is never sent it.</Text>
          ) : null}
          <Box alignItems="center" columnGap="sm">
            <Button key="forget" label="Forget" onPress={() => void forget($)} />
            <Text dimColor>erases this record and nothing else.</Text>
          </Box>
        </Box>,
      )
    }

    if (s.isNaming && apis(options)[who]) {
      rows.push(
        <Input
          key="modelname"
          label="Model ID"
          value={apis(options)[who]?.model}
          placeholder="Any model this service offers. Empty goes back to the default"
          submitLabel="Set"
          onSubmit={value => void setModel($, who, value)}
        />,
      )
    }

    if (d?.status === 'working' || d?.status === 'sending') {
      // The words sit in their own bordered box, above the drawing, so they are seen first.
      rows.push(
        <Box flexWrap="wrap" alignItems="center" columnGap="sm" borderStyle="round" borderColor={EMBER} borderDimColor paddingX="sm">
          <Text color="claude" weight="semibold">{d.status === 'sending' ? 'Sending to Claude…' : `${all[d.by] ?? d.by} is improving your prompt…`}</Text>
          {d.status === 'working' ? <Button key="cancel" label="Cancel" onPress={() => discard($, options, d)} /> : null}
        </Box>,
        // The one thing that moves. Interactive: the sandboxed frame is what runs its animation.
        <Box>{Svg ? <Svg source={THINKING} alt="Thinking: a monkey evolving into a Neanderthal" width={728} height={168} isInteractive /> : <Text color="claude">░▒▓</Text>}</Box>,
      )
    } else if (d) {
      const isReady = d.status === 'ready'
      rows.push(
        // The card: a dim clay rounded border. It draws the same on the terminal.
        <Box flexDirection="column" rowGap="xs" borderStyle="round" borderColor={EMBER} borderDimColor paddingX="sm">
          <Text dimColor size="footnote">You wrote: {clean(clip(d.original, 300))}</Text>
          {d.saw ? <Text dimColor size="footnote">Claude used: {d.saw}</Text> : null}
          {isReady && (d.kind || d.goal) ? <Text dimColor size="footnote">Read as {(Object.hasOwn(KINDS, d.kind ?? '') && KINDS[d.kind ?? '']) || 'a prompt'}{d.goal ? `: ${d.goal}` : '.'}</Text> : null}
          {isReady && d.doubt ? <Text color="warning">Check before sending. {d.doubt}</Text> : null}
          {isReady && d.mended ? <Text dimColor size="footnote">Mended after a check. {d.mended}</Text> : null}
          {isReady && d.hold && options.autoSend === true && !d.doubt && !d.mended ? <Text dimColor size="footnote">Not sent without asking: {d.hold}.</Text> : null}
          {isReady ? (
            <Text size="body" weight="medium">{d.improved.length > SHOWN ? `${d.improved.slice(0, SHOWN)}… (${d.improved.length - SHOWN} more characters are sent too: press Edit to read them all)` : d.improved}</Text>
          ) : (
            <Text color="error">{d.error ?? 'It failed.'}</Text>
          )}
          {isReady && d.error ? <Text color="error">{d.error}</Text> : null}
          <Box flexWrap="wrap" alignItems="center" columnGap="sm" paddingTop={1}>
            {isReady ? (
              <Button key="send" label="Send to Claude" variant="primary" onPress={() => void send($, options, d, d.improved, 'sent')} />
            ) : (
              <Button key="retry" label="Try again" onPress={() => void retry($, options, d)} />
            )}
            <Button key="edit" label="Edit" onPress={() => edit($, options, d)} />
            {/* The same prompt again, taken as far as it will go. A pick from the chat is meant to stay small, whatever the rewriter called it. */}
            {isReady && d.kind !== 'follow-up' && !pointsBack(d.original) ? <Button key="push" label="Push further" onPress={() => void push($, options, d)} /> : null}
            <Button key="original" plain label="Send my original" onPress={() => void send($, options, d, d.original, 'original')} />
            <Button key="discard" plain dimColor label="Discard" onPress={() => discard($, options, d)} />
            <Box flexGrow={1} />
            {d.ms === undefined ? null : <Text dimColor tabular size="caption">{all[d.by] ?? d.by}, {(d.ms / 1000).toFixed(1)} s</Text>}
          </Box>
        </Box>,
      )
      if (isReady && tip?.draft === d.id) {
        // Above the card: under a long rewrite it was past the visible part, and the row grows upwards, so the card's buttons stay put.
        rows.splice(1, 0,
          <Box alignItems="center" columnGap="md" borderStyle="round" borderColor={EMBER} paddingX="sm">
            {Svg ? <Svg source={FOUND} alt="A Neanderthal cheering: a skill was found" width={104} height={88} isInteractive /> : null}
            <Box flexDirection="column" flexShrink={1}>
              {tip.status === 'offered' ? <Text color="claude" weight="semibold">Skill found</Text> : null}
              <Text>{tip.status === 'had' ? `The ${tip.name} skill is installed${tip.use && d.improved.includes(tip.use) ? ', and the prompt now tells Claude to use it' : ''}.` : `This skill may help: ${tip.name}. ${clip(tip.about, 160)}`}</Text>
              {tip.status === 'had' ? null : <Text dimColor size="footnote">By {tip.source}, {tip.installs.toLocaleString('en-US')} installs{tip.warning ? '' : ', no audit warnings'}. Found on skills.sh by searching "{tip.words}". A skill can run commands as you, so read it first if you don't know the author.</Text>}
              {tip.warning && tip.status !== 'had' ? <Text color="warning">One security audit, by {tip.warning.replace(/-/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase())}, gave this skill a warning. The others passed it.</Text> : null}
              {tip.error ? <Text color="error">{tip.error}</Text> : null}
              {tip.status === 'offered' ? (
                <Box flexWrap="wrap" alignItems="center" columnGap="sm">
                  <Button key="getskill" label="Get skill" onPress={() => void getSkill($, tip)} />
                  <Link href={skillPage(tip)} label="Read it first" />
                  {tip.warning ? <Link href={warningPage(tip)} label="Read the warning" /> : null}
                  <Button key="noskill" plain dimColor label="Not this one" onPress={() => void refuseSkill($, tip)} />
                </Box>
              ) : tip.status === 'getting' ? <Text dimColor>Downloading the skill…</Text> : null}
            </Box>
          </Box>,
        )
      } else if (isReady && search?.draft === d.id) {
        const isLooking = search.status === 'looking'
        const alt = isLooking ? 'A Neanderthal looking around for a skill' : 'A Neanderthal shrugging: no skill was found'
        rows.splice(1, 0,
          <Box alignItems="center" columnGap="md" borderStyle="round" borderColor={EMBER} borderDimColor paddingX="sm">
            {Svg ? <Svg source={isLooking ? SEARCHING : NOT_FOUND} alt={alt} width={104} height={88} isInteractive /> : null}
            <Box flexDirection="column" flexShrink={1}>
              <Text color={isLooking ? 'claude' : undefined} weight="semibold">{isLooking ? 'Looking for a skill…' : search.status === 'none' ? 'No skill found' : 'The skill search failed'}</Text>
              <Text dimColor size="footnote">{isLooking ? 'Searching skills.sh and checking the audits.' : search.status === 'none' ? 'Nothing on skills.sh clearly fits this prompt.' : 'The search did not finish. Press Find a skill to try again.'}</Text>
            </Box>
          </Box>,
        )
      }
    } else if (who === 'off') {
      rows.push(<Text dimColor>Pick an AI and it rewrites each prompt the way an expert Claude Code user would. You approve it first.</Text>)
    } else if (who === 'codex' && s.codex === 'missing') {
      rows.push(
        <Text dimColor>Codex is OpenAI's command-line tool. It lets Ape-PI use your ChatGPT plan with no API key, but it is not installed.</Text>,
        <Box flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="xs">
          <Link href="https://github.com/openai/codex#quickstart" label="1. Install Codex" />
          <Text dimColor>2.</Text>
          <Button key="recheck" label="Check again" variant="primary" onPress={() => void checkCodex($)} />
          <Text dimColor>Or pick another AI: Claude needs no setup.</Text>
        </Box>,
      )
    } else if (who === 'codex' && s.codex !== 'ok') {
      rows.push(
        s.codex === '' ? (
          <Text dimColor>Checking Codex…</Text>
        ) : (
          <Box flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="xs">
            <Text dimColor>Codex is installed but signed out.</Text>
            <Button key="connect" label="Connect Codex" variant="primary" onPress={() => void connectCodex($)} />
            <Text dimColor>It opens the ChatGPT sign-in in your browser.</Text>
          </Box>
        ),
      )
    } else if (!isConnected(who, options, s)) {
      const api = apis(options)[who]
      const short = all[who] ?? who
      rows.push(
        api?.note ? (
          <Box flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="xs">
            <Text dimColor>{api.note} Until you agree, prompts go to Claude as typed.</Text>
            <Button key="connect" label={`Use ${short}`} variant="primary" onPress={() => void agree($, options, who)} />
          </Box>
        ) : s.connecting !== who ? (
          <Box flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="xs">
            <Text dimColor>{short} is not connected, so prompts go to Claude as typed.</Text>
            <Button key="connect" label={`Connect ${short}`} variant="primary" onPress={() => void openConnect($, options, who)} />
          </Box>
        ) : (
          <Box flexDirection="column">
            {/* The link and the steps each get a line: a long sentence beside the link cannot wrap and ran over it. */}
            <Box>
              <Text dimColor>1. </Text>
              <Link href={s.link} label={api?.how === 'code' ? `Open the ${short} sign-in page` : `Open the ${short} key page`} />
            </Box>
            <Text dimColor>2. {api?.steps}</Text>
            {s.problem ? <Text color="error">{s.problem}</Text> : <Text dimColor>It is tested with one call, then saved on this computer in Ape-PI's settings file.</Text>}
            <Input
              key="apikey"
              placeholder={api?.how === 'code' ? 'Paste the code' : 'Paste the API key'}
              submitLabel="Connect"
              onSubmit={value => void finishConnect($, options, who, value)}
            />
          </Box>
        ),
      )
    } else if (who !== 'off') {
      if (who !== 'claude' && s.isDeep && !s.isTipHidden) {
        rows.push(
          <Box flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="xs">
            <Text dimColor>{all[who] ?? who} can't see this chat, so its rewrites may miss what you already covered. Claude can.</Text>
            <Button key="useclaude" label="Use Claude" onPress={() => void pick($, options, 'claude')} />
            <Button key="hidetip" plain label="Hide" onPress={() => update($, setup, now => ({ ...now, isTipHidden: true }))} />
          </Box>,
        )
      }
      const note = apis(options)[who]?.note
      if (note) rows.push(<Text dimColor>{note}</Text>)
      rows.push(
        <Input
          key="rough"
          placeholder="Type a rough prompt"
          submitLabel="Improve"
          onSubmit={value => void fromBox($, options, value)}
        />,
      )
    }

    // No `blur` here: every plugin's row shares one limit on it, and past that the engine drops a whole row, this one where it comes last.
    return (
      <Box key="row" flexDirection="column" paddingX="sm" paddingY="xs">
        <Box flexDirection="column" rowGap={Svg ? 'md' : 'sm'}>
          {rows}
        </Box>
      </Box>
    )
    // The engine asks this when the row above could not be drawn. A prompt the row holds must still be reachable: the plainest row that can send it or let it go.
  }).catch(async ($, e, next) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    let d: Draft | null
    try {
      d = live(await read($, draft))
    } catch {
      // Not even the draft can be read. The row still stands and says so; nothing is written, so a prompt it holds stays held.
      return <Text color="error">Ape-PI could not read its row. A prompt it holds is kept.</Text>
    }
    if (!d) return next(e)
    const held = d

    return (
      <Box flexDirection="column">
        <Text color="error">Ape-PI could not draw its row. Your prompt is kept.</Text>
        {/* This row shows no rewrite, so nothing sent from it counts as a choice against one that was read: the prompt went as typed after a failure. */}
        <Box columnGap="sm">
          {held.status === 'working' ? <Button key="cancel" label="Cancel" onPress={() => discard($, options, held)} /> : <Button key="original" label="Send my original" onPress={() => void send($, options, held, held.original, 'failed')} />}
          <Button key="discard" label="Discard" onPress={() => discard($, options, held)} />
        </Box>
      </Box>
    )
  })

  // "Hide others": the rows above the prompt are the engine's list, and a mod may leave some out.
  // Nothing is hidden unless Ape-PI's own row is there to bring the others back from.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const mine = e.props.rows.filter(row => row.plugin === self)
    if (!(await read($, view)).isSolo || mine.length === 0) return next(e)

    return next({ ...e, props: { ...e.props, rows: mine } })
  })
}
