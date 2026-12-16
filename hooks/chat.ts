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

// Claude Code's own notes inside a message: never the person's words.
const NOTES = /<(system-reminder|task-notification)>[\s\S]*?<\/\1>/g
// What a slash command or a ! shell line printed is a row of tags, and never the person's words.
const OUTPUT = /^<(local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr)>/
// A slash command is a row of tags too. Only what the person typed after the command is theirs.
const COMMAND = /^<(command-name|command-message|command-args)>/
// After a compaction, one row holds Claude Code's summary of all that came before. Its role is 'user', but the words are not the person's.
const SUMMARY = /^This session is being continued from a previous conversation/
// The chat and the project are sent between tags. No text inside may open or close one, however the tag is spelled or nested.
const TAG = /<\s*\/?\s*(project|chat)\b[^>]*>/gi
export const untag = (text: string) => {
  // Half an emoji inside a tag would hide it here, and is dropped before the text is sent.
  let out = text.replace(/\p{Cs}/gu, '')
  for (let last = ''; last !== out; ) [last, out] = [out, out.replace(TAG, '')]

  return out
}
const clean = (text: string) => {
  const words = untag(text.replace(NOTES, '')).trim()
  if (OUTPUT.test(words)) return ''

  return COMMAND.test(words) ? (/<command-args>([\s\S]*?)<\/command-args>/.exec(words)?.[1] ?? '').trim() : words
}
// Both ends are kept: a long answer often closes with what is still open.
const middleCut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max / 2)}\n… (${text.length - max} characters left out) …\n${text.slice(-max / 2)}` : text)
// What is scored is what is sent: pieces of at most PART_CHARS, cut at an empty line, then between lines, then inside a line that is longer. A heading stays with what it heads.
const LONG_LINE = new RegExp(`.{1,${PART_CHARS}}`, 'gs')
const pieces = (text: string) =>
  text
    .replace(/^(#{1,6} .*|.{1,80}:)\n\s*\n/gm, '$1\n')
    .split(/\n\s*\n/)
    .flatMap(part => {
      const out = ['']
      for (const line of part.split('\n').flatMap(l => l.match(LONG_LINE) ?? [''])) {
        if (out.at(-1) && `${out.at(-1)}\n${line}`.length > PART_CHARS) out.push('')
        out[out.length - 1] += `${out.at(-1) ? '\n' : ''}${line}`
      }

      return out
    })
// "number 4" in a prompt means the line that starts with 4 in a list. A line that starts with "4.2 seconds" is not one.
const listed = (text: string) => [...text.matchAll(/^[\s>*_#-]*(\d{1,3})[.):](?!\d)/gm)].map(m => `#${m[1]}`)
// A number after "number", "item" or "#" is a list item, and then "in 2 days" is not. With no such word, every number may be one.
const NAMED = /(?:\b(?:numbers?|nos?\.?|items?|points?|steps?|issues?)\s*|#)(\d{1,3}\b(?:\s*(?:,|and|or|&)\s*\d{1,3}\b)*)/gi
const asked = (text: string) => {
  const named = [...text.matchAll(NAMED)].flatMap(m => m[1]?.match(/\d+/g) ?? [])

  return (named.length > 0 ? named : (text.match(/\b\d{1,3}\b/g) ?? [])).map(n => `#${n}`)
}
// Words of almost any prompt. They do not say what it is about, and would bring back older parts at random.
const COMMON = new Set('about above again also before could earlier from have here into item items just later leave like list make more number numbers only other please point points rest said same should some still stuff that them then there these they thing things this those what when will with would your'.split(' '))

/** The chat for a rewrite of `text`, oldest first. Words only: no tool calls and no tool output. Empty when there is none. */
export const chatFor = (rows: readonly SessionMessage[], text: string) => {
  const said = rows.flatMap(r => {
    const words = clean(r.text)
    // A real summary is long. A short message that starts the same way was typed or pasted by the person.
    const isSummary = r.role === 'user' && words.length > MESSAGE_CHARS && SUMMARY.test(words)

    return !words || words === 'No response requested.' ? [] : [{ by: isSummary ? 'Summary of the earlier chat' : r.role === 'user' ? 'Person' : 'Claude', words, isSummary }]
  })
  // The newest messages, each cut to MESSAGE_CHARS, as far as CHAT_CHARS goes. The summary is long and mostly about other things: only its matching parts are shown.
  const shown: { by: string; words: string; size: number; isList: boolean }[] = []
  // What is not shown: where to look for parts that match.
  const hidden: { by: string; words: string; isList: boolean }[] = []
  let room = CHAT_CHARS
  let isFull = false
  const newest = [...said].reverse()
  // "That list" is the newest list: a number counts only in the newest message that lists every number asked for, or failing that any of them.
  // The summary is a numbered list itself, and an older plan is another list.
  const refs = asked(text)
  const has = (m: (typeof said)[number]) => (m.isSummary ? [] : refs.filter(n => listed(m.words).includes(n)))
  const list = (refs.length > 0 && newest.find(m => has(m).length === refs.length)) || newest.find(m => has(m).length > 0)
  for (const m of newest) {
    const size = Math.min(m.words.length, MESSAGE_CHARS)
    // The label, the gap between two messages and the note of a cut take room too.
    const cost = size + m.by.length + 4 + (m.words.length > size ? 40 : 0)
    if (m.isSummary || isFull || cost > room) {
      hidden.push({ ...m, isList: m === list })
      isFull ||= !m.isSummary
    } else {
      shown.unshift({ ...m, size, isList: m === list })
      room -= cost
    }
  }
  // Room that is left goes to the newest cut messages: a list in the middle of the last answer is what "number 4" points at.
  for (const m of [...shown].reverse()) {
    const more = Math.min(m.words.length - m.size, room)
    m.size += more
    room -= more
    if (m.size < m.words.length) hidden.push({ ...m, words: m.words.slice(m.size / 2, -m.size / 2) })
  }
  const parts = hidden.flatMap(m => pieces(m.words).map(part => ({ line: `${m.by}: ${part}`, topics: new Set([...topicsOf(part), ...(m.isList ? listed(part) : [])]) })))
  // A word found in few parts says more than one found everywhere.
  const weights = [...[...topicsOf(text)].filter(topic => !COMMON.has(topic)), ...refs].map(topic => ({ topic, weight: 1 / Math.max(1, parts.filter(p => p.topics.has(topic)).length) }))
  const matches: string[] = []
  let size = 0
  for (const { line } of parts
    .map(p => ({ ...p, score: weights.reduce((sum, w) => sum + (p.topics.has(w.topic) ? w.weight : 0), 0) }))
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)) {
    if (size + line.length + 2 > MATCH_CHARS) continue
    size += line.length + 2
    matches.push(line)
  }
  const latest = shown.map(m => `${m.by}: ${middleCut(m.words, m.size)}`)

  return [
    matches.length > 0 && `Parts of the chat that match the rough prompt, best match first:\n\n${matches.join('\n\n')}`,
    latest.length > 0 && `${matches.length > 0 ? 'The newest messages, oldest first:\n\n' : ''}${latest.join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n')
}
