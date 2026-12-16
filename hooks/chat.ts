import type { SessionMessage } from 'claude-code'

// How much of the chat Claude rereads for a rewrite: the newest messages, each cut in the middle when long, then older parts that match the prompt.
const CHAT_CHARS = 24_000
const MESSAGE_CHARS = 2_000
const MATCH_CHARS = 6_000
const PART_CHARS = 1_500

// Chinese and Japanese put no spaces between words. Two characters are about one word.
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u30fc'
const CJK_MARKS = '\\u3000-\\u303f\\uff01-\\uff0f\\uff1a-\\uff20'
const WORD = new RegExp(`[${CJK}]{1,2}|[^\\s${CJK}${CJK_MARKS}]+`, 'gu')
const CJK_RUN = new RegExp(`[${CJK}]{2,}`, 'gu')

/** How many words `text` has, in a language with or without spaces. */
export const countWords = (text: string) => text.match(WORD)?.length ?? 0

/** The words that say what `text` is about, in lower case: those of four letters or more, and each pair of neighbouring Chinese or Japanese characters. */
export const topicsOf = (text: string) => {
  const said = text.toLowerCase()
  const pairs = (said.match(CJK_RUN) ?? []).flatMap(run => [...run].slice(1).map((c, i) => `${[...run][i]}${c}`))

  return new Set([...(said.replace(CJK_RUN, ' ').match(/[\p{L}\p{N}_-]{4,}/gu) ?? []), ...pairs])
}

/** Whether `text` is still about what `before` is: at least half of the shorter one's topics are in both. */
export const isAbout = (text: string, before: string) => {
  const [a, b] = [topicsOf(text), topicsOf(before)]
  const least = Math.min(a.size, b.size)

  return least === 0 || [...a].filter(t => b.has(t)).length >= least / 2
}

const clean = (text: string) => text.trim().replace(/<\/?(project|chat)>/gi, '')
const who = (r: SessionMessage) => (r.role === 'user' ? 'Person' : 'Claude')
// Both ends are kept: a long answer often closes with what is still open.
const middleCut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max / 2)}\n… (${text.length - max} characters left out) …\n${text.slice(-max / 2)}` : text)

/** The chat for a rewrite of `text`, oldest first. Words only: no tool calls and no tool output. Empty when there is none. */
export const chatFor = (rows: readonly SessionMessage[], text: string) => {
  const said = rows.filter(r => r.text.trim())
  const newest: string[] = []
  // What is not shown whole: where to look for parts that match.
  const hidden: SessionMessage[] = []
  let size = 0
  for (const r of [...said].reverse()) {
    const line = `${who(r)}: ${middleCut(clean(r.text), MESSAGE_CHARS)}`
    const isShown = (size += line.length) <= CHAT_CHARS
    if (isShown) newest.unshift(line)
    if (!isShown || r.text.length > MESSAGE_CHARS) hidden.push(r)
  }
  const parts = hidden.flatMap(r => clean(r.text).split(/\n\s*\n/).map(part => ({ line: `${who(r)}: ${part.slice(0, PART_CHARS)}`, topics: topicsOf(part) })))
  // A word found in few parts says more than one found everywhere.
  const weights = [...topicsOf(text)].map(topic => ({ topic, weight: 1 / Math.max(1, parts.filter(p => p.topics.has(topic)).length) }))
  const matches: string[] = []
  size = 0
  for (const { line } of parts
    .map(p => ({ ...p, score: weights.reduce((sum, w) => sum + (p.topics.has(w.topic) ? w.weight : 0), 0) }))
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)) {
    if (size + line.length > MATCH_CHARS) break
    size += line.length
    matches.push(line)
  }

  return [
    matches.length > 0 && `Parts of the chat that match the rough prompt, best match first:\n\n${matches.join('\n\n')}`,
    newest.length > 0 && `${matches.length > 0 ? 'The newest messages, oldest first:\n\n' : ''}${newest.join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n')
}
