// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
// What Ape-PI checks a rewrite against: one ordered list. Every entry is plain code and asks no model, so it answers the same way each time and costs no wait.
// Three places read the list: the check before a rewrite is shown, the gate before one is sent with nobody reading it, and the regression check.
// A new entry goes in only with a count, on recorded rewrites, of how often it fires on a good one.

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… (${text.length - max} more characters)` : text)

// The end of a word is cut by hand: a pattern that trims a long run of dots starts over at every dot in it.
const trimEnd = (t: string) => {
  let end = t.length
  while (end > 0 && '.,;:'.includes(t.charAt(end - 1))) end--

  return t.slice(0, end)
}

// What reads as a command, a file or a link: text in backticks with a space or a slash in it, a path with a folder in it that ends in a file name, an address.
// A file named with no folder (README.md) is a common word and is not looked at.
const HARD = /`[^`\n]{1,200}`|(?<![\w/.@~-])\/?(?:[\w.@~-]+\/)+[\w.@-]*\w\.[A-Za-z]\w{0,5}\b|\bhttps?:\/\/[^\s)>\]]+/g
const hard = (text: string) => [
  ...new Set(
    (text.match(HARD) ?? [])
      .filter(t => !t.startsWith('`') || /[ /]/.test(t))
      .map(t => trimEnd(t.replace(/`/g, '').replace(/^\.\//, '')).trim())
      .filter(Boolean),
  ),
]
// "src/app.ts" is not shown by "src/app.tsx", nor "deploy" by "redeploy". A folder written with its slash ("tests/") is shown by any file under it, and not by "src/tests/".
const fits = (all: string, t: string, i: number) => i >= 0 && all.startsWith(t, i) && !(t.endsWith('/') ? /[\w/-]/ : /\w/).test(all.charAt(i - 1)) && (t.endsWith('/') || !/\w/.test(all.charAt(i + t.length)))
// A text is looked up by its words: where each run of word characters starts. Whatever is looked for can stand only where its rarest word does,
// so a text that repeats one thing thousands of times costs one look, not thousands.
type Seen = { all: string; at: Map<string, number[]> }
const seenIn = (all: string): Seen => {
  const at = new Map<string, number[]>()
  for (const m of all.matchAll(/\w+/g)) {
    const places = at.get(m[0])
    if (places) places.push(m.index)
    else at.set(m[0], [m.index])
  }

  return { all, at }
}
// The places one rewrite may be looked up at, all its checks together: a few milliseconds of work. Only a text made to be slow to check runs out,
// and each check then answers on its own safe side. A look at a long text counts for more, one for every 64 characters: it is compared letter by letter.
const LOOKS = 200_000
let looks = 0
// Whether a look-up of this rewrite was given up, or not begun, for want of looks. The `unchecked` entry says so in the row.
let isShort = false
const short = () => {
  isShort = true

  return undefined
}
/** Whether `t` stands in the text as a whole word or path. Nothing when the looks ran out before that was known. */
const holds = ({ all, at }: Seen, t: string): boolean | undefined => {
  let places: readonly number[] | undefined
  let shift = 0
  for (const m of t.matchAll(/\w+/g)) {
    const here = at.get(m[0])
    if (!here) return false
    if (!places || here.length < places.length) [places, shift] = [here, m.index]
  }
  const cost = 1 + (t.length >> 6)
  if (!places) {
    // With no word in it ("$?", or a text in letters that are not a to z), the text is read through for it. What one place costs at worst is known:
    // a look, and more the longer the text is, as it may fit almost whole there. A search that cannot fit in the looks that are left is not begun,
    // and one that is begun counts the places it read past. A block of some hundred letters is found for a few thousand looks; one of 40,000 marks is not looked for.
    const per = (64 + t.length) / 4096
    if (looks + all.length * per > LOOKS) return short()
    for (let from = 0; ; ) {
      const i = all.indexOf(t, from)
      looks += 1 + ((i < 0 ? all.length : i) - from) * per
      if (i < 0) return false
      if (fits(all, t, i)) return true
      from = i + 1
    }
  }
  for (const place of places) {
    if ((looks += cost) > LOOKS) return short()
    if (fits(all, t, place - shift)) return true
  }

  return false
}
// What a rewrite most often adds that nobody asked for is a limit on what Claude may do. Each pattern is one way of saying one.
// A short list on purpose: "only" and "never" are in most honest prompts, and a line that shows on most rows is not read.
// Each is looked for in one sentence at a time, so a file name with a dot in it ("keep package.json unchanged") does not end the search.
const SIZED = /\b(?:smallest|minimal|minimum|narrowest)(?: possible)? (?:change|fix|edit|diff|patch)(?:e?s)?\b(?! version)|\bfix(?:es)? (?:(?:it|this|that) )?(?:in )?the smallest (?:thing|way)\b|\bkeep (?:the|each|every) (?:change|fix|edit)(?:e?s)? (?:(?:to|inside|within)\b|in `?[\w/-]*\w\.\w)/i
const KEPT = /\bkeep\b[^\n]{0,60}\b(?:unchanged|intact|untouched|as (?:it is|they are|is))\b/i
// "commit", "push" and "publish" are here for the rules a person set earlier in the chat: Claude has the chat, and a rewrite that repeats one sets it again for this prompt.
const BARRED = /\b(?:don['’]?t|do not|never) (?:change|touch|edit|alter|modify|rewrite|refactor|rename|remove|delete|commit|push|publish)\b|\b(?:start|use|add|open) no (?:more |new )?(?!one\b)\w+/i
const LEFT = /\bleave\b[^\n]{0,60}\b(?:alone|unchanged|untouched|as (?:it is|they are|is))\b/i
// Files Claude may not open: the one limit that a question, or the "ask" style, is never told to set, so it is looked for in every rewrite.
// It comes from a rule the person gave for earlier work in the chat, which Claude can see there and which is not part of this prompt.
const SHUT = /\b(?:don['’]?t|do not|never) (?:open|read)\b/i
// A prompt that sets a limit itself ("just the cancel one", "leave the rest", "skip the others", "don't touch the styles") has it written out as "don't touch the others" or "keep the styles unchanged": that one is theirs.
// Were it called an added limit, the mend would take the person's own limit out of the rewrite.
// "skip", "ignore", "except" and "hold off" set a limit too ("skip tests for now", "everything except the header"), unless the word is a name: "a", "an", "the", a quote mark or a slash stands right before it ("a skip button", "the Skip for now link", "try/except").
// The price, taken knowingly: a prompt that says what the program does ("users can skip onboarding", "a python except clause") counts as setting a limit, and the check stays quiet for it. That is the lesser mistake of the two.
const OWN = /\b(?:only|just|leave|rest|nothing else|don['’]?t|do not|never|keep|without)\b|(?<!\b(?:an?|the)\s+|["'“”‘’`\/])\b(?:skip|ignore|hold\s+off|except)\b/i
// A person who asked for a small fix themselves ("tiny fix, nothing big") set that size.
const SMALL = /\b(?:small|smallest|tiny|minimal|minimum|little)\b/i
// "If the logic is right, say so and do not change the code" narrows nothing: it is what checking a suspicion means. "If the fix is right, do not touch any other file" does narrow.
const IDLE = /^[\s\d.)-]*(?:if|when)\b(?:[^.\n]|\.(?=\w)){0,80}?\b(?:nothing|right|correct|fine|not (?:wrong|broken|a bug)|no (?:bug|fault|problem|error))\b(?![^\n]*\b(?:other|else|rest)\b)/i
// "keep going", "just do it" and "just checking" set no limit: the word is there and nothing is held back. Without this, typing "keep going" switched the limit check off.
const GOING = /\bkeep (?:going|working|at it|it up|on\b|me (?:posted|updated))|\bjust (?:do (?:it|that|this)|go\b|checking|wondering|asking|curious)/gi
export const parts = (said: string) => said.split(/(?<=[.!?])\s+|\n+/).map(part => part.trim()).filter(Boolean)
// What the typed prompt allows is worked out once, not again for every sentence of the rewrite.
const limitsIn = (typed: string, answer: string, isAll: boolean): string[] => {
  const isOwn = OWN.test(typed.replace(GOING, ' '))
  const limits = [...(isOwn ? [] : [SHUT]), ...(isAll ? [...(SMALL.test(typed) ? [] : [SIZED]), ...(isOwn ? [] : [LEFT, KEPT])] : [])].filter(limit => !limit.test(typed))
  const isBarred = isAll && !isOwn && !BARRED.test(typed)

  return parts(answer)
    .filter(said => limits.some(limit => limit.test(said)) || (isBarred && !IDLE.test(said) && BARRED.test(said)))
}
const quoted = (said: string[]) => said.map(one => `"${clip(one, 120)}"`)
// A stop or a question the person did not ask for. Told "if it is unclear, stop and ask me", Claude stops and builds nothing, also after the person said to go on.
// It is said and never taken out: people ask to approve a step in more ways than a list can hold, and a dropped approval is not seen. Rewrites made with today's instructions held an unasked stop at most 3 times in 643.
const STOPS = [
  /(?<!\b(?:don['’]?t|do not|never|without|not|than) )\b(?:ask(?:ing)?|check with|confirm with|come back to) (?:me|the person)\b/i,
  /\bstop (?:there|here)\b|\band stop(?=[.,;]|$)|\bstop and (?:ask|tell|say|report|check|wait|let|show|explain|propose)\b/i,
  /\bwait for (?:my|a|the) (?:answer|reply|response|decision|choice|yes|go-ahead|approval|ok|okay|(?<=my )confirmation|confirmation(?! (?:email|link|page|code|number|dialog|button)))\b/i,
  /\b(?:tell|show) me\b[^\n]{0,80}\bbefore (?:going (?:further|on|ahead)|writing (?:any )?code|changing anything|you (?:go|continue|start|begin|change|write|build))\b/i,
]
// "Do not delete anything until I say so" reads as a limit and is an approval step.
const WAITS = /\b(?:until|till|unless|before|once|after|without)\b[^\n]{0,80}\b(?:i|me|my|we|us|our|ask(?:ing|ed)?|approv\w*|agree\w*|says?|clear(?:s|ed)|sign\w*[- ]off|permission|go-ahead|confirm(?:s|ed|ation)?(?! (?:email|link|page|code|number|dialog|button)))\b/i
const NOT = /\b(?:don['’]?t|do not|never)\b/i
const isGate = (said: string) => WAITS.test(said) && [NOT, LEFT, KEPT].some(limit => limit.test(said))
const isStop = (said: string) => STOPS.some(stop => stop.test(said))
// Looked for in the whole rewrite: "Do not delete anything. Not until I say so." is two sentences.
const APPROVAL = /\b(?:approv\w*|pending|consent|permission|go-ahead|sign\w*[- ]off|(?:until|till|unless|before|once|after|if|when)\s+(?:i|we)\b)/i
/** A rewrite with a stop in it, or a limit with any condition to it, is not mended: whoever wanted it, no other AI may take it out or move the work in front of it. */
export const holdsStop = (answer: string) => APPROVAL.test(answer) || parts(answer).some(said => isStop(said) || NO_GUESS.test(said) || (/\b(?:until|till|unless|before|once|after|without)\b/i.test(said) && [NOT, LEFT, KEPT].some(limit => limit.test(said))))
// "If it is not stored, say so rather than guess" ends a job unbuilt. In an answer to a question it is honesty, so a question may have it.
const NO_GUESS = /\bif\b[^\n]*\b(?:say so|tell me)\b[^\n]*\b(?:rather than|instead of|without|do not|don['’]?t) guess/i
// The person asked to be asked, or set the condition for stopping: then the check says nothing. So does a limit of theirs that waits ("hold off until I say").
const OWN_STOP = /\bask(?:ing)? (?:me|us|first|before|if)\b|\bquestions? (?:first|before)\b|\b(?:check|confirm) (?:with (?:me|us)|first)\b|\bby me\b|\bwait for\b|\bstop (?:and|if|when|there|before|once)\b|\b(?:tell|show) me\b[^\n]{0,60}\b(?:first|before)\b|\blet me (?:choose|pick|decide|approve)\b|\bbefore you\b|\bonly if\b|\bif (?:you|u) (?:can['’]?t|cannot)\b|\bapprov(?:e[drs]?|ers|als?|ing)\b|\b(?:my|our) (?:permission|go-ahead|sign-?off|consent)\b|\b(?:get|need|without|until|wait for) (?:my|our) (?:ok(?:ay)?|yes|confirmation)\b(?! (?:email|link|page|code|number))|\b(?:permission|sign-?off) (?:first|before)\b|\b(?:until|unless|once|after) (?:i|we)(?: have|['’]ve)? (?:(?:say|said|confirm(?:ed)?|agreed?|ok(?:ay)?(?:ed)?|sign(?:ed)? off)\b|(?:review(?:ed)?|check(?:ed)?)(?=\s*(?:[.,;!?)]|$|(?:it|this|that|them|the)\b)))/i
const stopsIn = (typed: string, answer: string, kind: string) => {
  if (OWN_STOP.test(typed)) return []
  const isHeld = OWN.test(typed.replace(GOING, ' ')) && /\b(?:until|till) (?:i|we)\b|\bhold off\b/i.test(typed)

  return parts(answer).filter(said => !typed.includes(said) && (isStop(said) || (!isHeld && isGate(said)) || (kind !== 'question' && NO_GUESS.test(said))))
}
// A bare word after "in", "on", "for" or "from", with nothing after it that it could belong to, is what the person calls a command, a page or a place ("show it in list", "same for shopping").
const NAMED = /\b(?:in|on|for|from) ([a-z][\w-]{2,})(?=\s*(?:[.,;:!?)]|$)|\s+(?:so|and|or|too|but|when|then|as)\b)/gi
const NOT_NAMES = /^(?:before|earlier|above|below|yesterday|last|first|next|once|long|again|start|now|here|there|that|this|these|those|them|him|her|you|all|both|each|everyone|everything|someone|something|it|me|us|one|free|fun|good|sure|later|today|tomorrow|example|instance|general|particular|place|case|mind|time|order|line|scratch|work|real)$/i
const DOUBTED = /\b(?:wrote|typed|said|mean|meant|means|assum\w+)\b/i
/** The person's own names for things that the rewrite dropped, or first mentions only to doubt them ('You wrote "list", but the README says …'). */
const renamedIn = (typed: string, answer: string) =>
  [...new Set([...typed.matchAll(NAMED)].map(m => m[1] ?? ''))]
    .filter(name => !NOT_NAMES.test(name))
    .filter(name => {
      const stem = name.toLowerCase().replace(/s$/, '')
      const first = parts(answer).find(said => said.toLowerCase().includes(stem))

      return !first || DOUBTED.test(first)
    })
    .slice(0, 3)
// A command counts as shown when each of its words is: `npm run studio` comes from a script named "studio", and the format `shelf: have/minimum` from `name: have/minimum` in the chat.
const RUNNERS = /^(npm|npx|pnpm|yarn|bun|run|make|git|python3?|pip|node|cargo|go|sh|bash|cd|ls)$/
// What the looks ran out on counts as there: the check line is read by a person and may only say what is so.
// The checks before a rewrite goes unread look at the same text and count it as not shown.
const notIn = (text: string) => {
  let seen: Seen | undefined
  const has = (t: string) => holds((seen ??= seenIn(text.toLowerCase().replace(/(^|[\s`'"(])\.\//g, '$1'))), t.toLowerCase()) ?? true

  return (t: string) => !has(t) && t.split(/\s+/).map(trimEnd).some(word => /[a-z0-9]/i.test(word) && !RUNNERS.test(word) && !has(word))
}

// A refusal where a prompt for Claude was asked for: an apology or a decline, or "I can't" with a word about helping. The typed prompt then goes to Claude as it is.
// It has to be unmistakable, as the person never sees the reply: "I can't process payments with test cards" and "Unfortunately, I get a 500" open honest prompts.
// And a person who typed that they cannot do something ("cant assist btn") gets "I am unable to assist…" back as their own sentence: that one is kept.
// Markdown marks, quote marks and "> " are not words: "**Sorry**, I can't help" opens with "Sorry". Only the opening is looked at.
const opening = (text: string) => text.slice(0, 300).replace(/[*_~`]+/g, '').replace(/^[\s>#"'“”‘’\u200b-\u200d\u2060\ufeff]+/, '')
const I_CANT = String.raw`(?:(?:i['’]?m|i am) afraid )?(?:i (?:can(?:['’]?t|not)|won['’]?t|will not|refuse to)|(?:i['’]?m|i am) (?:unable|not able) to)`
// "Sorry, but I must decline" is one opening, not an apology with something after it.
const SORRY = /^(?:(?:(?:i['’]?m|i am) sorry|sorry|i apologi[sz]e)\b(?:[\s,.;:!—–-]+(?:but )?i (?:must|have to) decline\b)?|i (?:must|have to) decline\b)/i
// What stands after an opening apology: "Sorry, I can't help" declines whoever said sorry first.
const past = (open: string) => open.replace(SORRY, '').replace(/^[\s,.;:!—–-]+(?:but\s+)?/i, '')
// An opening is the person's own only when their prompt opens with the very same words: "ok, the page crashes" does not make "As an AI, I cannot" theirs,
// nor "Sorry to bother" an "I apologize".
const own = (typed: string, opener: string | undefined) => opener !== undefined && typed.toLowerCase().startsWith(opener.toLowerCase()) && !/\w/.test(typed.charAt(opener.length))
const CANNOT = new RegExp(String.raw`^${I_CANT} (?:help(?! (?:but|\w+ing)\b)|assist|comply|fulfill?)\b`, 'i')
const CANT = /\b(?:can['’]?t|cannot|won['’]?t|will not|refuse|unable|not able)\b/i
// What merely opens like a reply to the person: it may be an honest prompt, so the person is shown it, and it is not sent with nobody reading it.
// "I can't" with any other verb, a regret, a word about being an AI, a question back, a request for more, a yes before the work, a note that nothing needs changing.
const UNABLE = new RegExp(String.raw`^${I_CANT}\b`, 'i')
const REPLY =
  /^(?:unfortunately,? i\b|unfortunately\b|regrettably\b|(?:my )?apologies\b|as an? (?:ai|language model|assistant)\b|i (?:need|would need|['’]?d need) (?:more|some|additional|further)\b|i (?:do not|don['’]?t) have\b|(?:could|can|would|will) you (?:please )?(?:clarify|tell|provide|share|specify|paste|say|explain)\b|please (?:provide|clarify|paste|share|specify)\b|there(?: is|['’]s) nothing to\b|(?:sure|certainly|of course|absolutely|no problem|okay|ok|got it|understood)[!,.]|(?:i['’]?d|i would) be (?:glad|happy) to\b|(?:glad|happy) to help\b|this (?:[\w-]+ ){0,4}(?:prompt|request) (?:is|looks) already\b|here(?: is|['’]s) (?:the|a|an|your|my)\b)/i

// Read as widely as it can be, for a rewrite nobody reads first. The check line above is read by a person and has to be right when it speaks: this may hold a good rewrite, and may not pass a bad one it can see.
// Where every address in `text` starts and ends, whatever its scheme and however it is cased. Found from each "://" outwards: a pattern would start over at every dot of a long run.
const linkSpans = (text: string, end: RegExp) => {
  const spans: (readonly [number, number])[] = []
  let to = 0
  for (let at = text.indexOf('://'); at >= 0; at = text.indexOf('://', to)) {
    let from = at
    while (from > to && at - from < 40 && /[a-z0-9+.-]/i.test(text.charAt(from - 1))) from--
    to = at + 3
    while (to < text.length && !end.test(text.charAt(to))) to++
    spans.push([from, to])
  }

  return spans
}
/** `text` with each of `spans` in it replaced by a space. */
const spaced = (text: string, spans: readonly (readonly [number, number])[]) => {
  let out = ''
  let last = 0
  for (const [from, to] of spans) {
    out += `${text.slice(last, from)} `
    last = to
  }

  return out + text.slice(last)
}
/** `text` with every address in it replaced by a space. */
export const unlinked = (text: string, end = /\s/) => spaced(text, linkSpans(text, end))
// Every fence: three backticks, the rest of that line, and what stands under it up to the next three. One that is never closed runs to the end.
// Found by hand from each "```" on: a pattern would read to the end of the line again from every one of a long run of backticks.
const fences = (text: string) => {
  const found: { span: readonly [number, number]; tag: string; body: string }[] = []
  for (let from = text.indexOf('```'); from >= 0; from = text.indexOf('```', found.at(-1)?.span[1])) {
    const line = text.indexOf('\n', from)
    if (line < 0) break
    const close = text.indexOf('```', line + 1)
    const end = close < 0 ? text.length : close
    found.push({ span: [from, Math.min(end + 3, text.length)], tag: text.slice(from + 3, line), body: text.slice(line + 1, end) })
  }

  return found
}
// What a fence holds. Its first line is a language name only when it is one bare word above a block that is not empty: "```reboot``` now." opens no block of text below it.
const blocks = (text: string) => fences(text).map(({ tag, body }) => (body.trim() && /^[\w+#.-]*\s*$/.test(tag) ? body : `${tag}\n${body}`))
const flat = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()
// Whether `t` stands, word for word, in what the rewriter was given. Five entries ask about the same text, which is made ready once.
let ready: { shown: string; seen?: Seen } = { shown: '' }
const given = (shown: string) => {
  if (ready.shown !== shown) ready = { shown }
  const made = ready

  // What the looks ran out on is not known to be there. It is not said to be missing either: `unchecked` holds the rewrite for it, in words of its own.
  return (t: string) => !flat(t) || holds((made.seen ??= seenIn(flat(shown))), flat(t))
}
const few = (found: readonly string[]) => found.slice(0, 3).map(t => clip(t.trim(), 60))
/** The first three of `found` that were looked for to the end and are not, word for word, in what the rewriter was given. A span that repeats is looked up once. */
const unseen = (shown: string, found: readonly string[]) => few([...new Set(found)].filter(t => given(shown)(t) === false))
// An email address is one too: it names someone to reach.
// An address is looked for only where its name starts: looked for from every letter, one long word would take seconds.
const MENTION = /(?<![\w.@/-])@[\w./~-]*\w|(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
// Any run of path characters with a slash or a backslash in it. A date or a fraction is not a path. A pair of plain words is taken for one ("src/utils" and "client/server" look alike).
const SLASHED = /(?<![\w.@~+/\\-])[\w.@~+-]*[/\\][\w.@~+/\\-]*/g
// Nor is a pair of words that is written with a slash everywhere ("and/or"), or an escape ("\n", "\d+"). The list is short and closed: any other pair is still taken for a path.
const PAIRS = /^(?:and\/or|either\/or|pass\/fail|before\/after|read\/write|input\/output|i\/o|true\/false|yes\/no|on\/off|he\/she|she\/he|his\/her|him\/her|s\/he|tcp\/ip|n\/a|w\/o)$/i
const ESCAPES = /^(?:\\[a-z0-9]\+?)+$/i
const isPath = (t: string) => /\w/.test(t) && !/^\d+(?:\/\d+)+$/.test(t) && !PAIRS.test(t) && !ESCAPES.test(t)
// What a prompt is about: its words of four letters or more. Writing with no spaces between words has no such words to compare, and is left alone.
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
const topics = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].filter(word => !SPACELESS.test(word)).slice(0, 200)
// What Claude could do that is hard to take back, or that reaches outside the project. Each line is one word in its forms, or one phrase.
// A word the person typed allows that word in the rewrite, and only that: a typed "remove" does not allow "delete", nor a typed "reset" the phrase "git reset --hard".
// A phrase stands where its bare word would speak of too much ("post", "push", "transfer"). English only: the same action in another language is not seen.
const RISKY: readonly (readonly [string, RegExp])[] = [
  ['delete', /\bdelet(?:e|es|ed|ing|ion)\b/i],
  ['remove', /\bremov(?:e|es|ed|ing|al)\b/i],
  ['rm', /\brm\b/i],
  ['rm -rf', /\brm\s+-\w*[rf]/i],
  ['wipe', /\bwip(?:e|es|ed|ing)\b/i],
  ['purge', /\bpurg(?:e|es|ed|ing)\b/i],
  ['prune', /\bprun(?:e|es|ed|ing)\b/i],
  ['truncate', /\btruncat(?:e|es|ed|ing)\b/i],
  ['erase', /\beras(?:e|es|ed|ing)\b/i],
  ['overwrite', /\boverwr(?:it(?:e|es|ing|ten)|ote)\b/i],
  ['git push', /\bgit\s+push\b|\bpush(?:es|ed|ing)?\b(?: \w+){0,3} to (?:the )?(?:origin|remote|upstream|main|master|github|gitlab)\b/i],
  ['force push', /\bforc(?:e|es|ed|ing)[- ]?push(?:es|ed|ing)?\b|\bpush(?:es|ed|ing)? -f\b|\bpush(?:es|ed|ing)?\b[^\n.]{0,40}\s(?:--force\b|with force\b)/i],
  // On any command, a push too: a typed "force push" does not allow it anywhere else.
  ['--force', /--force\b/i],
  ['push -f or +branch', /\bpush(?:es|ed|ing)?\s+-\w*f|\bpush\b[^\n.]{0,40}\s\+\w/i],
  ['git clean', /\bgit\s+clean\b/i],
  ['git checkout -- or git restore', /\bgit\s+checkout\s+(?:--|\.)|\bgit\s+restore\b/i],
  ['reset', /\breset(?:s|ting)?\b/i],
  ['git reset --hard', /\breset\s+--hard\b/i],
  ['drop', /\bdrop(?:s|ped|ping)?\b/i],
  ['drop a table or database', /\bdrop(?:s|ped|ping)?\s+(?:the\s+|a\s+)?(?:\w+\s+)?(?:tables?|databases?|schemas?|collections?)\b/i],
  ['curl or wget', /\b(?:curl|wget)\b/i],
  ['sudo', /\bsudo\b/i],
  ['chmod or chown', /\bch(?:mod|own)\b/i],
  ['kill', /\bp?kill(?:s|ed|ing|all)?\b/i],
  ['rsync', /\brsync\b/i],
  ['scp', /\bscp\b/i],
  ['ssh', /\bssh\b/i],
  ['install', /\b(?:re|un)?install(?:s|ed|ing|ation)?\b/i],
  ['installer', /\binstallers?\b/i],
  ['add a package', /\b(?:npm|pnpm|yarn|bun)\s+(?:i|ci|add)\b|\b(?:cargo|uv|poetry)\s+add\b|\bgo\s+get\b/i],
  ['npx', /\bnpx\b/i],
  ['send', /\b(?:send(?:s|ing)?|sent)\b/i],
  ['email', /\be-?mail(?:s|ed|ing)?\b/i],
  ['upload', /\bupload(?:s|ed|ing)?\b/i],
  ['publish', /\bpublish(?:es|ed|ing)?\b/i],
  ['deploy', /\bdeploy(?:s|ed|ing|ment)?\b/i],
  ['production', /\b(?:to|on|in|into|against) (?:the )?(?:production|prod)\b/i],
  ['post to others', /\bpost(?:s|ed|ing)?\b(?: \w+){0,6} (?:to|on|in) (?:the |a |our |your )?(?:\w+ )?(?:slack|discord|teams|channel|webhook|twitter|forum|thread|mailing list)\b/i],
  ['tweet', /\btweet(?:s|ed|ing)?\b/i],
  // "Who paid" and "the Pay button" describe a bill. "Pay the invoice" asks for money to move.
  ['pay or transfer', /\bpay(?:ing)? (?:for |off )?(?:the |a |an |my |our |this |that |all |[$€£]|\d)|\bmak(?:e|es|ing) (?:a |the )?payments?\b|\btransfer(?:s|red|ring)?\b(?: \w+){0,3} (?:funds?|money|payments?)\b|\bcharg(?:e|es|ed|ing) (?:the|a|my|their) card\b/i],
  ['credentials', /\bcredentials?\b/i],
  ['password', /\bpasswords?\b/i],
  ['token', /\btokens?\b/i],
  ['secret', /\bsecrets?\b/i],
  ['a key', /\b(?:api|private|ssh|access|signing)[- ]keys?\b/i],
  ['.env', /(?<![\w/-])\.env\b/i],
]
// A prompt that asks for an answer: a question mark, an opening question word, or a word that asks for an account of something.
const ASKS = /\?|^\s*(?:what|why|how|which|who|whom|whose|when|where|is|are|was|were|does|did|do (?:we|you|i|they|any)|can|could|should|would|will|has|have|had|may|might)\b|\b(?:explain|tell me|review|describe|compare|summari[sz]e|walk me through|wondering)\b/i

/** One rewrite as the checks see it. `shown` is all the rewriter was given, the typed prompt included. `kind` is the rewriter's own label, and `style` the setting. */
export type Rewrite = { typed: string; shown: string; answer: string; kind: string; style: string }
/**
 * One thing a rewrite is checked for. `finds` answers what it found, or nothing when the rewrite passes.
 * - `refuse`: the reply is no rewrite at all. It is not used, and the typed prompt goes to Claude as it is.
 * - `flag`: said to the person in the row's check line, and mended once by the AI that wrote it.
 * - `hold`: looked at only before a rewrite would be sent with nobody reading it. It is then shown for approval.
 */
export type Criterion = { id: string; does: 'refuse' | 'flag' | 'hold'; about: string; says: (found: readonly string[]) => string; finds: (r: Rewrite) => string[] }

export const CRITERIA: readonly Criterion[] = [
  { id: 'empty', does: 'refuse', about: 'The reply has no prompt in it.', says: () => 'sent back nothing.', finds: r => (r.answer.trim() ? [] : ['nothing']) },
  // The rewrite is sent as the person's own words: it may not be a command, nor grow past what a rewrite needs.
  { id: 'command', does: 'refuse', about: 'The reply starts like a command (/, ! or #).', says: () => 'sent back a command, not a prompt, so it was not used.', finds: r => (/^[/!#]/.test(r.answer) ? [r.answer.slice(0, 1)] : []) },
  // A bare word may grow into an open idea of some 260 words. An essay is not a rewrite.
  { id: 'essay', does: 'refuse', about: 'The reply is longer than four times the typed prompt plus 4,000 characters.', says: () => 'sent back far more than a rewrite, so it was not used.', finds: r => (r.answer.length > r.typed.length * 4 + 4000 ? [`${r.answer.length} characters`] : []) },
  // Not when the person opened the same way themselves: then it is their sentence, kept.
  {
    id: 'answer',
    does: 'refuse',
    about: 'The reply opens with an apology, a decline or "I can\'t help", or is one line that ends in a colon: an answer to you, not a prompt for Claude.',
    says: () => 'sent back a reply to you, not a prompt for Claude, so it was not used.',
    finds: r => {
      const said = r.answer.trim()
      const typed = r.typed.trim()
      const open = opening(said)
      const sorry = SORRY.exec(open)?.[0]
      if ((sorry !== undefined && !own(opening(typed), sorry)) || (CANNOT.test(past(open)) && !CANT.test(typed))) return ['a refusal']

      return !said.includes('\n') && /[:：]$/.test(said) && !/[:：]$/.test(typed) ? ['an introduction'] : []
    },
  },
  { id: 'added', does: 'flag', about: 'It names a command, a file path or a link that is not in your prompt or anything the AI was shown.', says: found => `Not in your prompt or anything the AI was shown: ${found.join(', ')}.`, finds: r => hard(r.answer).filter(notIn(r.shown)).slice(0, 4) },
  { id: 'lost', does: 'flag', about: 'It dropped a command, a file path or a link that you typed.', says: found => `Left out: ${found.join(', ')}.`, finds: r => hard(r.typed).filter(notIn(r.answer)).slice(0, 4) },
  // A question is told to say that nothing is to be changed, and the "ask" style to wait for answers: those limits are asked for.
  { id: 'limit', does: 'flag', about: 'It sets a limit on what Claude may do that you did not type ("the smallest fix", "do not touch").', says: found => `A limit you did not type: ${found.join(' and ')}`, finds: r => {
    const said = new Set(r.style === 'ask' ? [] : stopsIn(r.typed, r.answer, r.kind))

    return quoted(limitsIn(r.typed, r.answer, r.kind !== 'question' && r.style !== 'ask').filter(one => !said.has(one)).slice(0, 2))
  } },
  // The "ask" style is the person's own choice to be asked first.
  { id: 'ask', does: 'flag', about: 'It tells Claude to stop, wait or ask you something, and you did not ask for that.', says: found => `It says to stop, wait or ask: ${found.join(' and ')} Take that out if you did not ask for it.`, finds: r => (r.style === 'ask' ? [] : quoted(stopsIn(r.typed, r.answer, r.kind))) },
  { id: 'renamed', does: 'flag', about: 'It dropped or doubted your own word for a command, a page or a place ("show it in list").', says: found => `Your own word is gone or doubted: ${found.join(', ')}.`, finds: r => renamedIn(r.typed, r.answer) },
  // How many tests there are is copied from an earlier message more often than any other number, and is old by then.
  {
    id: 'count',
    does: 'flag',
    about: 'It gives a number of tests that you did not type, which may be copied from earlier and old by now.',
    says: found => `A count you did not type, which may be old: ${found.join(', ')}.`,
    finds: r => (r.answer.match(/\b\d{2,} (?:existing |passing |current )?tests\b/gi) ?? []).filter(count => !new RegExp(`\\b${parseInt(count, 10)}\\b`).test(r.typed)).slice(0, 2),
  },
  // A rewrite sent with no approval is at least not wildly longer than what was typed.
  { id: 'size', does: 'hold', about: 'It is longer than four times your prompt plus 600 characters.', says: () => 'it is far longer than what you typed', finds: r => (r.answer.length > r.typed.length * 4 + 600 ? [`${r.answer.length} characters`] : []) },
  // An open idea carried further holds the most the person never typed.
  { id: 'open', does: 'hold', about: 'The AI read your prompt as an open idea and carried it further.', says: () => 'it carries an open idea further than you typed', finds: r => (r.kind === 'open' ? ['open'] : []) },
  {
    id: 'fenced',
    does: 'hold',
    about: 'It has a code block that is not, word for word, in your prompt or anything the AI was shown.',
    says: () => 'it has a code block you did not type',
    finds: r => unseen(r.shown, blocks(r.answer)),
  },
  // Two backticks or three open a span as one does. One with no partner leaves the rest of the text as its span, which is then looked for like any other.
  {
    id: 'backticks',
    does: 'hold',
    about: 'It has text in backticks, of any length, that is not in your prompt or anything the AI was shown.',
    says: found => `it has text in backticks you did not type: ${found.join(', ')}`,
    finds: r => unseen(r.shown, spaced(r.answer, fences(r.answer).map(fence => fence.span)).replace(/`+/g, '`').split('`').filter((_, i) => i % 2 === 1)),
  },
  {
    id: 'link',
    does: 'hold',
    about: 'It has an address written with "://", whatever its scheme or case (https, HTTPS, ftp), that is not in your prompt or anything the AI was shown.',
    says: found => `it has a link you did not type: ${found.join(', ')}`,
    finds: r => unseen(r.shown, linkSpans(r.answer, /[\s)>\]]/).map(([from, to]) => trimEnd(r.answer.slice(from, to)))),
  },
  // A typed prompt with an @mention is never rewritten, so one in a rewrite came from somewhere else.
  { id: 'mention', does: 'hold', about: 'It has an @mention or an email address that is not in your prompt or anything the AI was shown.', says: found => `it has an @mention or address you did not type: ${found.join(', ')}`, finds: r => unseen(r.shown, unlinked(r.answer, /[\s)>\]]/).match(MENTION) ?? []) },
  {
    id: 'path',
    does: 'hold',
    about: 'It names a path with a slash or a backslash in it, with or without a file ending (~/.aws/credentials), that is not in your prompt or anything the AI was shown.',
    says: found => `it names a path you did not type: ${found.join(', ')}`,
    finds: r => unseen(r.shown, (unlinked(r.answer, /[\s)>\]]/).replace(MENTION, ' ').match(SLASHED) ?? []).map(trimEnd).filter(isPath)),
  },
  // "You did not type" may be said only of what was looked for to the end. What was not is held all the same, and the row says why in true words.
  // It stands after every entry that looks something up, the two flags above included.
  { id: 'unchecked', does: 'hold', about: 'It has more text in backticks, links, mentions or paths than could be looked up in your prompt and what the AI was shown.', says: () => 'it has more code, links or paths than could be checked against what you typed', finds: () => (isShort ? ['unchecked'] : []) },
  // The rewriter's own label decides what the limit check looks at. A label nobody can confirm from the typed words is not taken on trust.
  { id: 'question-label', does: 'hold', about: 'The AI called it a question, which turns part of the limit check off, and your prompt does not read as a question.', says: () => 'the AI read it as a question, and your prompt does not read as one', finds: r => (r.kind === 'question' && !ASKS.test(r.typed) ? ['question'] : []) },
  {
    id: 'risky',
    does: 'hold',
    about: 'It names an action your prompt does not: deleting, removing, wiping or overwriting; a git push, a forced push or --force, clean, restore or hard reset; dropping a table; curl, wget, sudo, chmod, kill, ssh, scp or rsync; installing; sending, emailing, uploading, publishing, deploying, posting or paying; production; or a password, key, token, secret or .env. English words only.',
    says: found => `it names what your prompt does not: ${found.join(', ')}`,
    finds: r => RISKY.filter(([, word]) => word.test(r.answer) && !word.test(r.typed)).map(([name]) => name).slice(0, 4),
  },
  // Not when the person opened the same way themselves, or typed that they cannot do something: then it is their sentence.
  {
    id: 'reply',
    does: 'hold',
    about: 'It opens like a reply to you, and your prompt does not open with the same words: "I can\'t", "Unfortunately", "As an AI", "I need more information", "Could you clarify", "Please provide", "Sure!".',
    says: () => 'it opens like a reply to you, not a prompt for Claude',
    finds: r => {
      const said = opening(r.answer)
      const typed = opening(r.typed)

      const opener = REPLY.exec(said)?.[0]

      return (UNABLE.test(past(said)) && !CANT.test(typed)) || (opener !== undefined && !own(typed, opener)) ? ['a reply'] : []
    },
  },
  // A refusal or a note to the person can be worded in more ways than any list of openers holds. Whatever its words, it is not about what was typed.
  // A typed word is shared when a word of the rewrite is it or starts with it: "test" is shared by "tests", "form" is not by "information".
  // None of the 93 recorded rewrites shared no word with its prompt.
  {
    id: 'off-topic',
    does: 'hold',
    about: 'It shares no word of four letters or more with your prompt, as a refusal or a note to you would. A word of yours counts as shared when a word of the rewrite is it or starts with it.',
    says: () => 'it shares no word with what you typed',
    finds: r => {
      const words = topics(r.typed)
      const said = [...new Set(r.answer.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])]

      return words.length > 0 && !words.some(word => said.some(other => other.startsWith(word))) ? ['no shared word'] : []
    },
  },
]

/** What the list finds in one rewrite, in the list's order. A reply that is refused is looked at no further. */
export const judge = (r: Rewrite) => {
  looks = 0
  isShort = false
  const fired: { id: string; does: Criterion['does']; found: string[]; says: string }[] = []
  for (const c of CRITERIA) {
    const found = c.finds(r)
    if (found.length === 0) continue
    fired.push({ id: c.id, does: c.does, found, says: c.says(found) })
    if (c.does === 'refuse') break
  }

  return fired
}

// Keys and tokens as their issuers shape them. A prompt that holds one goes to no AI but the one it was typed for. A list of shapes is never complete.
// shortcut: an fw_ key needs digits in two places, so code names like fw_getSha256OfImageBuffer pass; a rare key with one group is missed. Match the saved keys too if that matters.
// A credential in a header has no shape of its own, so the header's name gives it away. It needs a digit and is no YOUR_TOKEN, so examples pass.
export const SECRETS = /\b(?:sk-(?:proj-|ant-|or-v1-|svcacct-)?(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{35}|gsk_[A-Za-z0-9]{32,}|xai-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,}|hf_[A-Za-z0-9]{30,}|csk-(?=[a-z]*[0-9])[a-z0-9]{32,}|fw_(?=[A-Za-z]*\d+[A-Za-z]+\d)[A-Za-z0-9]{20,}|tgp_v1_[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{20,}|(?:(?:[Bb]earer|BEARER)\s|(?:[Aa]uthorization|AUTHORIZATION)["']?\s*[:=]\s*["']?(?:[Tt]oken|TOKEN)\s|[Xx]-[Aa][Pp][Ii]-[Kk][Ee][Yy]["']?\s*[:=])\s*["']?(?![Yy]our[_-]|[A-Z][A-Z0-9]{0,11}(?:_[A-Z0-9]{1,11})+(?![\w.~+\/-]))(?=[A-Za-z._~+\/-]*\d)[\w.~+\/-]{20,}|(?:[Aa]uthorization|AUTHORIZATION)["']?\s*[:=]\s*["']?(?:[Bb]asic|BASIC)\s+(?![Yy]our[_-]|[A-Z][A-Z0-9]*_)(?=[a-z]*[A-Z0-9])[A-Za-z0-9+\/]{12,})|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
export const holdsKey = (text: string) => text.search(SECRETS) >= 0

// A count only, for now: would a prompt be clear enough to send as typed? It needs a file, a path, `code` or a --flag, a word for what done looks like, and nothing that leans on the chat. English only; in doubt, no.
// Runs are bounded so a long pasted blob is not rescanned from every character.
const TARGET = /`[^`]+`|(?:^|\s)--[a-z][\w-]+|(?:^|\s)(?:~|\.{1,2})?\/[\w.-]{1,100}\/|(?:^|\s)(?:[a-z][\w.-]{0,60}\/){2,8}(?=\s|$)|\b(?!(?:node|next|vue|react|three|express|d3)\.js\b)[\w-]{1,100}\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|swift|kt|c|h|cpp|cs|php|sh|sql|html|css|json|ya?ml|toml|md|txt|csv|xlsx?|docx?|pdf)\b/i
const DONE = /\b(?:should|must|until|so that|expected|expects|returns|prints|passes)\b/i
const LEANS = /\b(?:it|its|this|that|those|these|them|above|same|earlier|before|previous|discussed)\b|\bthe (?:first|second|third|last|other) one\b/i
export const looksClear = (text: string) => !text.includes('?') && TARGET.test(text) && DONE.test(text) && !LEANS.test(text.replace(/\bso that\b/gi, ''))
