// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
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
  const pairs = (said.match(CJK_RUN) ?? []).flatMap(run => [...run].map((c, i, all) => `${c}${all[i + 1] ?? ''}`).slice(0, -1))

  return new Set([...(said.replace(CJK_RUN, ' ').match(/[\p{L}\p{N}_-]{4,}/gu) ?? []), ...pairs])
}

/** Whether `text` is still about what `before` is: at least half of the shorter one's topics are in both. */
export const isAbout = (text: string, before: string) => {
  const [a, b] = [topicsOf(text), topicsOf(before)]
  const least = Math.min(a.size, b.size)

  return least === 0 || [...a].filter(t => b.has(t)).length >= least / 2
}

// Claude Code's own notes inside a message: never the person's words. Each goes from where it opens to where it first closes.
// Read in one pass by hand: a pattern looks to the end of the text again for every opening that never closes, and a message has no size limit.
const unnote = (text: string) => {
  // Where each kind of note opens next. A kind with no close ahead is done: none of its later openings has one either.
  const kinds = ['system-reminder', 'task-notification'].map(kind => ({ open: `<${kind}>`, close: `</${kind}>`, at: text.indexOf(`<${kind}>`) }))
  let out = ''
  let from = 0
  for (;;) {
    const first = kinds.filter(kind => kind.at >= 0).sort((a, b) => a.at - b.at)[0]
    if (!first) break
    const end = text.indexOf(first.close, first.at + first.open.length)
    if (end < 0) {
      first.at = -1
      continue
    }
    out += text.slice(from, first.at)
    from = end + first.close.length
    for (const kind of kinds) if (kind.at >= 0 && kind.at < from) kind.at = text.indexOf(kind.open, from)
  }

  return out + text.slice(from)
}
// What a slash command or a ! shell line printed is a row of tags, and never the person's words.
const OUTPUT = /^<(local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr)>/
// A slash command is a row of tags too. Only what the person typed after the command is theirs.
const COMMAND = /^<(command-name|command-message|command-args)>/
// After a compaction, one row holds Claude Code's summary of all that came before. Its role is 'user', but the words are not the person's.
const SUMMARY = /^This session is being continued from a previous conversation/
// The chat and the project are sent between tags. No text inside may open or close one, however the tag is spelled or nested.
// A tag that closes within a line goes whole. One that does not loses its "<", which is enough: the next message's ">" would close it.
const TAG = /<(?:\s*\/)?\s*(?:(?:project|chat)\b[^<>\n]{0,60}>|(?=(?:project|chat)\b))/gi
export const untag = (text: string) => {
  // Half an emoji or a character nobody can see inside a tag would hide it here, and is dropped before the text is sent.
  // The emoji mark stays only where it follows an emoji. A tag is made of plain letters, so a character nobody sees can hide one only next to a plain letter:
  // between two letters of another script it is part of honest text (the joiner in a Persian word, or in an emoji made of two), and stays.
  // Each run of them is looked at once, with the character on either side: a pattern that asks what follows the run starts over at every character of a long one.
  let out = text
    .replace(/\p{Cs}|(?<!\p{Extended_Pictographic})\ufe0f/gu, '')
    .replace(/(?:(?!\ufe0f)\p{Default_Ignorable_Code_Point})+/gu, (run, at: number, all: string) => (at > 0 && all.charCodeAt(at - 1) > 0x7f && at + run.length < all.length && all.charCodeAt(at + run.length) > 0x7f ? run : ''))
  // A tag inside a tag is taken out pass by pass. Nested deeper than anyone writes one, every "<" goes, so a long text cannot hold up the rewrite.
  for (let pass = 0, last = ''; last !== out; pass++) [last, out] = [out, pass < 8 ? out.replace(TAG, '') : out.replaceAll('<', '')]

  return out
}
// Each message is sent after a label. A line inside one that starts with a label would read as the next turn, so its colon goes.
// This is done to the text as it is sent, after any cut: a cut makes new line starts.
const TURN = /^([ \t>*_#-]*(?:Person|Claude|Summary of the earlier chat))[ \t]*:/gm
const unturn = (text: string) => text.replace(TURN, '$1 -')
const clean = (text: string) => {
  const words = untag(unnote(text)).trim()
  if (OUTPUT.test(words)) return ''

  return COMMAND.test(words) ? (/<command-args>([\s\S]*?)<\/command-args>/.exec(words)?.[1] ?? '').trim() : words
}
// Both ends are kept: a long answer often closes with what is still open.
const middleCut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max / 2)}\n… (${text.length - max} characters left out) …\n${text.slice(-max / 2)}` : text)
// What is scored is what is sent: pieces of at most PART_CHARS, cut at an empty line, then between lines, then inside a line that is longer. A heading stays with what it heads.
// The pieces of one paragraph stay together in a list of their own.
const LONG_LINE = new RegExp(`.{1,${PART_CHARS}}`, 'gs')
const pieces = (text: string) =>
  text
    .replace(/^(#{1,6} .*|.{1,80}:)\n\s*\n/gm, '$1\n')
    .split(/\n\s*\n/)
    .map(part => {
      const out = ['']
      for (const line of part.split('\n').flatMap(l => l.match(LONG_LINE) ?? [''])) {
        if (out.at(-1) && `${out.at(-1)}\n${line}`.length > PART_CHARS) out.push('')
        out[out.length - 1] += `${out.at(-1) ? '\n' : ''}${line}`
      }

      return out
    })
// "number 4" in a prompt means the line that starts with 4 in a list. A line that starts with "4.2 seconds" is not one.
// One word may stand before the number ("Option 2:", "Approach 2 — rewrite it"), and a table row may start with it ("| 4 | the cancel button |").
const listed = (text: string) => [...text.matchAll(/^[ \t>*_#(|-]*(?:[A-Za-z]+[ \t]+)?(\d{1,3})(?:[.):](?!\d)|\**[ \t]+[—–-][ \t]|[ \t]*\|)/gm)].map(m => `#${m[1]}`)
// A number after "number", "item" or "#" is a list item, and then "in 2 days" is not. With no such word, every number may be one.
const NAMED = /(?:\b(?:numbers?|nos?\.?|items?|options?|points?|steps?|issues?)\s*|#)(\d{1,3}\b(?:\s*(?:,\s*(?:(?:and|or|&)\s*)?|(?:and|or|&|-|–|—|to|through)\s*)#?\d{1,3}\b)*)/gi
// "2-5" and "2 to 5" are every number from 2 to 5.
const RANGE = /(\d+)\s*(?:-|–|—|to|through)\s*#?(\d+)/g
const span = (a: number, b: number) => (b > a && b - a <= 50 ? Array.from({ length: b - a + 1 }, (_, i) => a + i).join(',') : `${a},${b}`)
const asked = (text: string) => {
  const named = [...text.matchAll(NAMED)].flatMap(m => (m[1] ?? '').replace(RANGE, (_, a, b) => span(Number(a), Number(b))).match(/\d+/g) ?? [])

  return (named.length > 0 ? named : (text.match(/\b\d{1,3}\b/g) ?? [])).map(n => `#${n}`)
}
/** Whether a prompt picks items out of the conversation ("number 4 and 6", "option 2", "from that list"). Such a prompt stays as small as it is. */
// "issue #42", "step 3 of the installer", "#333" and "the number 1 priority" are a task's own words, and "nothing else breaks" is a check.
// "My number 1 priority" and "the number 1 bug" rank a thing and pick nothing, "no 2 users" is not "no. 2", and "the numbers 1 to 100" are values.
const RANKED = /\bnumber 1\s+(?!(?:and|or|from|then|first|please|too|only|to|through|in|on|of)\b)[a-z]/gi
export const pointsBack = (text: string) =>
  /\b(?:numbers?|nos?\.|items?|options?)\s*#?\d{1,3}\b(?!\s*(?:%|percent|(?:to|through|-|–|—)\s*\d{3}))|\bthat list\b|\bfrom (the|this) list\b|\bthe list above\b/i.test(text.replace(RANKED, ''))
// Words of almost any prompt. They do not say what it is about, and would bring back older parts at random.
const COMMON = new Set('about above again also before could earlier from have here into item items just later leave like list make more number numbers only other please point points rest said same should some still stuff that them then there these they thing things this those what when will with would your'.split(' '))

/** The chat for a rewrite of `text`, oldest first. Words only: no tool calls and no tool output. Empty when there is none. */
export const chatFor = (rows: readonly SessionMessage[], text: string) => {
  const said = rows.flatMap(r => {
    // What the host hands over is not trusted to be well formed: a row that is no row, or has no text, is skipped, where it would have failed every rewrite.
    if (typeof r?.text !== 'string') return []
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
  // "That list" is the list with the most of the numbers asked for, and the newest of those: a number that is no item ("under 50 lines") does not hand the pick to another list.
  // The summary is a numbered list itself, and an older plan is another list.
  // A pasted table is full of numbers: each is looked for once, and each message's list is read once.
  const refs = [...new Set(asked(text))]
  const has = new Map(
    newest.map(m => {
      const all = new Set(m.isSummary ? [] : listed(m.words))

      return [m, refs.filter(n => all.has(n)).length]
    }),
  )
  const most = Math.max(0, ...has.values())
  const list = most > 0 ? newest.find(m => has.get(m) === most) : undefined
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
  const parts = hidden.flatMap((m, at) => pieces(m.words).flatMap((cut, i) => cut.map(part => ({ line: `${m.by}: ${unturn(part)}`, topics: new Set([...topicsOf(part), ...(m.isList ? listed(part) : [])]), of: `${at}.${i}` }))))
  // A word found in few parts says more than one found everywhere.
  const weights = [...[...topicsOf(text)].filter(topic => !COMMON.has(topic)), ...refs].map(topic => ({ topic, weight: 1 / Math.max(1, parts.filter(p => p.topics.has(topic)).length) }))
  const matches: string[] = []
  let size = 0
  const scored = parts.map(p => ({ ...p, score: weights.reduce((sum, w) => sum + (p.topics.has(w.topic) ? w.weight : 0), 0) }))
  // A long list is cut into pieces. When one of them matches, the others come with it: half a list would be passed on as the whole of it.
  // So a paragraph that fits goes in whole or not at all, and its room is taken at its first piece.
  const costs = new Map<string, number>()
  for (const p of scored) costs.set(p.of, (costs.get(p.of) ?? 0) + p.line.length + 2)
  const whole = new Map<string, number>()
  for (const p of scored) if ((costs.get(p.of) ?? 0) <= MATCH_CHARS) whole.set(p.of, Math.max(whole.get(p.of) ?? 0, p.score))
  const isIn = new Map<string, boolean>()
  for (const p of scored
    .map(p => ({ ...p, score: whole.get(p.of) ?? p.score }))
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)) {
    const cost = whole.has(p.of) ? (costs.get(p.of) ?? 0) : p.line.length + 2
    if (!isIn.has(p.of) || !whole.has(p.of)) {
      isIn.set(p.of, size + cost <= MATCH_CHARS)
      if (isIn.get(p.of)) size += cost
    }
    if (isIn.get(p.of)) matches.push(p.line)
  }
  const latest = shown.map(m => `${m.by}: ${unturn(middleCut(m.words, m.size))}`)

  return [
    matches.length > 0 && `Parts of the chat that match the rough prompt, best match first:\n\n${matches.join('\n\n')}`,
    latest.length > 0 && `${matches.length > 0 ? 'The newest messages, oldest first:\n\n' : ''}${latest.join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n')
}
