// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import { App } from '@modelcontextprotocol/ext-apps'
import { parseLookup, publicQuery, topic } from './discovery'
import { holdsKey } from '@hooks/criteria'
import { FOUND, NOT_FOUND, SEARCHING, THINKING } from '@hooks/ember'
import { KINDS } from '@hooks/instructions'
import { LOGO } from '@hooks/logo'
import type { Found as Match } from './skills'
import { DEFAULTS, PROVIDERS, type Provider } from './providers'
import type { End, Saved, Settings } from './store'
import { PROMPT_LIMIT, TARGETS } from './words'

declare const VERSION: string
type Found = Match & { offer: string }

type State = Omit<Saved, 'refused'> & { damaged?: boolean; available: Provider[]; codex: 'ok' | 'signed-out' | 'missing' }
type Rewrite = { kind: string; goal: string; answer: string; doubt: string; words: string }
type Draft = Rewrite & { typed: string; base: string; by: string; secs: number; edited: boolean; target: Settings['target']; /** The line of each skill installed for it. */ use?: string[]; error?: string; /** The rewrite a push started from, edits included. */ before?: Draft }
type Hunt = { state: 'looking' | 'none' | 'failed'; skill?: undefined } | { state: 'offered' | 'confirm' | 'getting' | 'had'; skill: Found; error?: string }

const app = new App({ name: 'ape-pi', version: VERSION }, {})
const root = document.getElementById('app')!
let s: State | undefined
let rough = ''
let draft: Draft | undefined
let hunt: Hunt | undefined
/** The rewrite or send under way. A new one, or Cancel, makes every later answer to the old one stale. */
type Work = { id?: string; says: string; canStop: boolean; before?: Draft }
let work: Work | undefined
let saves = Promise.resolve()
let matches: Found[] = []
let huntJob = 0
let query = ''
let manual = false
let searched = ''
let automatic: { words: string; state: Hunt; results: Found[] } | undefined
let autoJob = 0
let searchError = ''
let isEditing = false
/** A model name being typed. A redraw keeps it, and leaving the box saves it. */
let typedModel: string | undefined
let isDrawing = false
let open: '' | 'learning' | 'settings' = ''
let note: { text: string; isBad?: boolean } | undefined
let failed: { typed: string; push: boolean; before?: Draft; error: string } | undefined

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const why = (err: unknown) => (err instanceof Error ? err.message : String(err))
async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await app.callServerTool({ name, arguments: args })
  if (r.isError) throw new Error(r.content.map(c => (c.type === 'text' ? c.text : '')).join(' ') || 'Ape-PI did not answer.')

  return r.structuredContent as T
}
/** What a job came to. `isOn` false means nobody waits for it any more. */
async function finish<T>(id: string, isOn: () => boolean): Promise<T | undefined> {
  let misses = 0
  for (let ms = 300; isOn(); ms = Math.min(ms * 1.3, 1500)) {
    await wait(ms)
    if (!isOn()) return undefined
    let j
    try {
      j = await call<{ state: string; result?: T; error?: string }>('panel_job', { id })
      misses = 0
    } catch (err) {
      if (++misses > 3) throw err
      continue
    }
    if (j.state === 'done') return j.result
    if (j.state === 'failed') throw new Error(j.error)
  }
  return undefined
}

type Child = Node | string | false | undefined | null
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown>, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  Object.assign(e, props)
  // Text is always set as text: rewrites, skill names and errors come from outside.
  e.append(...children.filter((c): c is Node | string => Boolean(c)))

  return e
}
const button = (label: string, onclick: () => unknown, look = '') => el('button', { type: 'button', className: `btn ${look}`, onclick: () => void onclick() }, label)
const ghost = (label: string, onclick: () => unknown) => button(label, onclick, 'btn-ghost')
const text = (className: string, ...children: Child[]) => el('p', { className }, ...children)
/** One of the plugin's own drawings. Each has its own styles, so each gets a root of its own. */
function drawing(svg: string, className: string, alt: string) {
  const e = el('div', { className, role: 'img', ariaLabel: alt })
  // The drawings follow the computer's light or dark setting. In here they follow the app's, which can differ.
  const isLight = getComputedStyle(document.documentElement).colorScheme === 'light'
  if (document.documentElement.dataset.theme) svg = svg.replace(/\(prefers-color-scheme: ?(light|dark)\)/g, (_, want) => ((want === 'light') === isLight ? 'all' : 'not all'))
  e.attachShadow({ mode: 'open' }).innerHTML = `<style>svg{display:block;width:100%;height:100%}</style>${svg}`

  return e
}
function pick<T extends string>(label: string, value: T, all: Record<T, string>, onPick: (v: T) => unknown) {
  const list = el('select', { onchange: () => void onPick(list.value as T) }, ...Object.entries<string>(all).map(([value, name]) => el('option', { value }, name)))
  list.value = value

  return el('label', {}, label, list)
}
function link(label: string, url: string) {
  return el('a', { href: url, className: 'btn', onclick: (e: Event) => {
    e.preventDefault()
    void app.openLink({ url }).catch(err => tell(why(err), true))
  } }, label)
}
function tell(said: string, isBad = false) {
  note = said ? { text: said, isBad } : undefined
  draw()
}

const available = (st: State) => st.available.includes(st.by) && (st.by !== 'codex' || st.codex === 'ok')
const providerName = (st: State) => st.by === 'codex' ? 'Codex' : PROVIDERS[st.by]
const kindOf = (k: string) => (Object.hasOwn(KINDS, k) ? KINDS[k] : 'a prompt')
const canDraft = () => Boolean((app.getHostCapabilities()?.experimental as Record<string, unknown> | undefined)?.['openai/message'])
const countEnd = (end: End, kind = draft?.kind) => void call<Pick<State, 'counts' | 'since'>>('panel_count', { end, kind: kind || 'unknown' }).then(c => s && Object.assign(s, c), () => {})

// A setting saved in another panel should only affect newly opened panels.
function set(change: Partial<Settings>) {
  if (!s) return
  if (change.skills === false) stopAuto()
  Object.assign(s, change)
  note = undefined
  if (!('model' in change) || 'by' in change) draw()
  // A model belongs to its rewriter, and another panel can have saved a different one since.
  const sent = 'model' in change ? { by: s.by, ...change } : change
  saves = saves.then(async () => {
    try {
      await call('panel_set', sent)
    } catch {
      tell('Using these settings here. Could not save them for new panels.', true)
    }
  })
}

const UNSURE = 'The chat did not confirm. Check whether your prompt is there before sending again.'
async function post(said: string, meta?: Record<string, unknown>) {
  try {
    return await app.sendMessage({ role: 'user', content: [{ type: 'text', text: said }], ...(meta ? { _meta: { 'openai/message': meta } } : {}) } as Parameters<App['sendMessage']>[0])
  } catch (err) {
    if ((err as { code?: number })?.code === -32001 || /^(?:MCP error -?\d+: )?request timed out/i.test(why(err)))
      throw new Error(UNSURE)
    throw err
  }
}

async function improve(typed: string, push = false) {
  if (!typed.trim() || work || !s) return
  heard = undefined
  if (!available(s)) return tell('Choose an available rewriter first.', true)
  const before = push ? draft : undefined
  const { by, model, target, style, skills } = s
  const who = providerName(s)
  // A skill's line goes round the rewriter only while it stands as it was added. An edited one is the person's own words.
  const said = before?.answer.split('\n') ?? []
  const lines = before?.use?.filter(line => said.includes(line)) ?? []
  const use = target === 'codex' ? lines : []
  const prompt = before?.edited ? said.filter(line => !lines.includes(line)).join('\n').trimEnd() : before?.base ?? typed
  const length = prompt.trim().length
  if (!length) return tell('Add some text to improve first.', true)
  const extra = length - PROMPT_LIMIT
  if (extra > 0) return tell(`This prompt is too long. Remove ${extra} character${extra === 1 ? '' : 's'}.`, true)
  if (holdsKey(prompt)) {
    if (before) return tell('Remove the apparent key or token before improving this prompt.', true)
    failed = { typed, push, error: 'Remove the apparent key or token before improving this prompt.' }
    draw()
    return
  }
  const mine: Work = { says: `${who} is ${push ? 'pushing your prompt further' : 'improving your prompt'}…`, canStop: true, ...(before ? { before } : {}) }
  work = mine
  stopAuto()
  draft = failed = note = undefined
  isEditing = false
  draw()
  const from = Date.now()
  try {
    const { id, message } = await call<{ id: string; message?: string }>('panel_rewrite', { prompt, push, by, model, target, style, skills })
    mine.id = id
    // Cancel was pressed before there was a job to stop.
    if (work !== mine) return void call('panel_cancel', { id })
    if (message && by !== 'chat') throw new Error('Unexpected chat request. Reopen the panel and try again.')
    if (message) {
      // Unconfirmed is not refused: the chat may be writing the rewrite, so wait for it as usual.
      const r = await post(message).catch(err => {
        if (why(err) !== UNSURE) throw err
      })
      if (r?.isError) throw new Error('The chat did not take the message. It may be busy: try again when it has finished.')
    }
    const r = await finish<Rewrite>(id, () => work === mine)
    if (work !== mine || !r) return
    if (push) countEnd('pushed', before?.kind)
    draft = { ...r, typed, base: prompt, target, by: who, use, secs: (Date.now() - from) / 1000, edited: false, ...(before ? { before } : {}) }
    for (const line of use) if (!draft.answer.includes(line)) draft.answer = `${draft.answer.trimEnd()}\n\n${line}`
    if (!use.length && skills && s.skills) {
      const words = topic(r.words) || topic(prompt)
      if (words) void suggest(words)
    }
  } catch (err) {
    if (work !== mine) return
    if (mine.id) void call('panel_cancel', { id: mine.id }).catch(() => {})
    // A push that fails gives the first rewrite back.
    if (before) draft = { ...before, error: why(err) }
    else {
      failed = { typed, push, error: why(err) }
      countEnd('failed', 'unknown')
    }
  }
  work = undefined
  draw()
}
function cancel() {
  const id = work?.id
  if (id) void call('panel_cancel', { id }).catch(() => {})
  // A push that is stopped gives the rewrite it started from back.
  draft = work?.before
  work = undefined
  countEnd('cancelled', 'unknown')
  draw()
}

function clear() {
  stopAuto()
  draft = failed = undefined
  isEditing = false
}
async function send(said: string, end: End, asDraft = false) {
  if (work || !said.trim()) return
  if (holdsKey(said)) return tell('Remove the apparent key or token before sending this prompt.', true)
  const kind = draft?.kind
  work = { says: asDraft ? 'Putting it in the message box…' : 'Sending to this chat…', canStop: false }
  draw()
  try {
    const r = await post(said, asDraft ? { send: false } : undefined)
    if (r.isError) throw new Error(`This chat did not take the message. It may be busy: try again when it has finished.`)
    if (!asDraft) countEnd(end, kind)
    clear()
    rough = ''
    note = { text: asDraft ? 'It is in the message box, not sent yet.' : 'Sent to the chat.' }
  } catch (err) {
    if (draft) draft.error = why(err)
    else if (failed) failed.error = why(err)
  }
  work = undefined
  draw()
}
function discard() {
  if (draft) countEnd('discarded')
  rough = ''
  clear()
  draw()
}

function stopAuto() {
  autoJob++
  automatic = undefined
  if (!manual) stopHunt()
}
function showAuto() {
  if (!automatic) return
  stopHunt()
  manual = false
  matches = automatic.results
  hunt = automatic.state
  searchError = ''
  searched = automatic.words
  draw()
}
async function suggest(words: string) {
  const mine = ++autoJob
  const update = (state: Hunt, results: Found[] = []) => {
    if (mine !== autoJob) return
    automatic = {words, state, results}
    if (!manual) showAuto()
    else draw()
  }
  update({state:'looking'})
  let id: string | undefined
  try {
    const job = await call<{id:string}>('panel_find_skill', {prompt:words, words, browse:true})
    id = job.id
    const found = await finish<Found[]>(id, () => mine === autoJob)
    if (found?.[0]) update({state:'offered',skill:found[0]},found)
    else update({state:'none'})
  } catch {
    update({state:'failed'})
  } finally {
    if (mine !== autoJob && id) void call('panel_cancel',{id}).catch(()=>{})
  }
}
function stopHunt() {
  huntJob++
  matches = []
  hunt = undefined
}
async function lookForSkill() {
  if (hunt?.state === 'getting') return
  manual = true
  heard = draft?.error ?? failed?.error
  searchError = ''
  const words = publicQuery(query)
  if (!parseLookup(words)) {
    stopHunt()
    searchError = 'Describe a task without private details, links or keys.'
    draw()
    root.querySelector<HTMLTextAreaElement>('textarea.search')?.focus()
    return
  }
  const mine = ++huntJob
  searched = words
  hunt = {state:'looking'}
  draw()
  try {
    const { id } = await call<{ id:string }>('panel_find_skill', {prompt:words, words, browse:true})
    const found = await finish<Found[]>(id, () => {
      if (huntJob === mine) return true
      void call('panel_cancel', { id }).catch(() => {})
      return false
    })
    if (huntJob !== mine) return
    matches = found ?? []
    const skill = matches[0]
    hunt = skill ? { state: 'offered', skill } : { state: 'none' }
  } catch {
    if (huntJob !== mine) return
    hunt = { state: 'failed' }
  }
  draw()
}
function savedFiles(name: string) {
  return `Only the text files for ${name} were saved from skills.sh. Fonts or images may be missing.`
}
async function getSkill(skill: Found) {
  const mine = huntJob
  const on = draft
  hunt = { state: 'getting', skill }
  draw()
  try {
    const { id } = await call<{ id: string }>('panel_get_skill', { skill: skill.offer })
    const got = await finish<{ use: string }>(id, () => true)
    if (automatic?.results.some(r => r.name === skill.name)) automatic = undefined
    // Sent or discarded meanwhile: the skill is saved, and its line has no prompt to go in.
    if (huntJob === mine && (!on || draft !== on || on.target !== 'codex' || work)) {
      hunt = { state: 'had', skill }
      draw()
      return
    }
    if (huntJob !== mine || !on) return tell(`The ${skill.name} skill is installed, but its line is not in your prompt, so ask Codex to use it. ${savedFiles(skill.name)}`)
    on.use = [...(on.use ?? []), got!.use]
    on.answer = `${on.answer.trimEnd()}\n\n${got!.use}`
    hunt = { state: 'had', skill }
  } catch (err) {
    if (huntJob !== mine) return tell(`The ${skill.name} skill was not installed. ${why(err)}`, true)
    hunt = { state: 'offered', skill, error: why(err) }
  }
  draw()
}
function refuseSkill(skill: Found) {
  if (automatic?.results.some(r => r.name === skill.name)) automatic = undefined
  void call('panel_refuse_skill', { name: skill.name }).catch(err => tell(why(err), true))
  matches = matches.filter(m => m !== skill)
  hunt = matches[0] ? {state:'offered',skill:matches[0]} : undefined
  draw()
}

function header(st: State) {
  return el('header', {},
    el('div', { className: 'line top' },
      el('span', { className: 'brand' }, drawing(LOGO, 'mark', 'Ape-PI logo'), 'Ape-PI'),
      el('span', { className: 'end' },
        ghost(open === 'learning' ? 'Hide learning' : 'Learning', () => { open = open === 'learning' ? '' : 'learning'; draw() }),
        ghost(open === 'settings' ? 'Hide settings' : 'Settings', () => { open = open === 'settings' ? '' : 'settings'; draw() }))),
    el('div', { className: 'choices' },
      pick('Improve with', st.by, PROVIDERS, by => set({ by, model: '' })),
      pick('Wording for', st.target, TARGETS, to => set({ target: to }))))
}
function learning(st: State) {
  const kinds = Object.entries(st.counts)
  const sum = (end: End) => kinds.reduce((n, [, c]) => n + (c[end] ?? 0), 0)

  return el('section', { className: 'box plain small' },
    text('quiet', kinds.length ? `What you did with each rewrite, counted on this computer since ${st.since}. It does not say a rewrite helped: Ape-PI cannot see what the chat made of it.` : 'Nothing is on record yet. It is kept on this computer only, as counts, never as text.'),
    ...kinds.filter(([k]) => k !== 'unknown').map(([k, c]) => text('', `${kindOf(k)}: ${c.sent ?? 0} sent as written, ${c.edited ?? 0} edited, ${c.original ?? 0} your original sent, ${c.discarded ?? 0} discarded`)),
    kinds.length > 0 && text('quiet', `Also: ${sum('pushed')} pushed further, ${sum('failed')} failed, ${sum('cancelled')} cancelled.`),
    kinds.length > 0 && el('div', { className: 'line' }, button('Forget', async () => { Object.assign(st, await call('panel_count', { forget: true })); draw() }), el('span', { className: 'quiet' }, 'erases these counts and nothing else.')))
}
function saveModel(name: string) {
  typedModel = undefined
  set({ model: name.trim() })
}
function settings(st: State) {
  const model = el('input', { type: 'text', ariaLabel: 'Model', value: typedModel ?? st.model, placeholder: DEFAULTS[st.by] || 'First installed model',
    oninput: () => { typedModel = model.value },
    onchange: () => saveModel(model.value),
    // A redraw takes the box away, which is not leaving it. After one, the browser no longer reports a change.
    onblur: () => { if (!isDrawing && typedModel !== undefined) saveModel(model.value) } })
  const skills = el('input', { type: 'checkbox', checked: st.skills, onchange: () => void set({ skills: skills.checked }) })

  return el('section', { className: 'box plain small' },
    st.by !== 'codex' && st.by !== 'chat' && el('label', {}, 'Model ID only', model),
    pick('Style', st.style, { sharpen: 'Sharpen: a fuller prompt', tidy: 'Tidy: only wording and typos', ask: 'Ask: have it ask me first' }, style => set({ style })),
    el('label', {}, skills, 'Suggest skills automatically'),
    text('quiet', 'Looking for a skill sends a few plain search words to skills.sh, which can include words from your prompt, and the name of a skill\'s repository to GitHub.'))
}
function connect(st: State) {
  if (available(st)) return null
  const again = async () => {
    try {
      const { available, codex } = await call<State>('panel_state')
      if (s) Object.assign(s, { available, codex })
      draw()
    } catch (err) {
      tell(why(err), true)
    }
  }

  return el('section', { className: 'box plain' },
    text('', st.by !== 'codex' ? `${PROVIDERS[st.by]} needs ${st.by === 'kilo' ? 'APE_PI_ENABLE_KILO=1' : 'APE_PI_' + st.by.toUpperCase() + '_API_KEY'} in the server environment. Restart the app after setup. Never paste keys here.` : st.codex === 'missing' ? 'Codex was not found on this computer, so your ChatGPT plan cannot be used here.' : 'Codex is signed out. Sign in to Codex in the ChatGPT app, then check again.'),
    el('div', { className: 'line' }, button('Use this chat instead', () => set({ by: 'chat', model: '' }), 'btn-primary'), button('Check again', again)))
}
function working(w: NonNullable<typeof work>) {
  return [
    el('section', { className: 'box' }, el('div', { className: 'line' }, el('span', { className: 'clay' }, w.says), w.canStop && button('Cancel', cancel))),
    drawing(THINKING, 'walk', 'Thinking: a monkey evolving into a Neanderthal'),
  ]
}
function finder() {
  const busy = hunt?.state === 'looking'
  const getting = hunt?.state === 'getting'
  const field = el('textarea', { className: 'search', rows: 1, ariaLabel: 'Describe the skill you need', value: query,
    placeholder: 'Describe a skill or task', maxLength: 500, disabled: getting,
    oninput: () => {
      query = field.value
      manual = true
      searched = ''
      searchError = ''
      if (hunt) stopHunt()
      root.querySelector('.match')?.replaceChildren()
      root.querySelector('.terms')?.replaceChildren()
      const restore = root.querySelector<HTMLButtonElement>('.restore')
      if (restore) restore.hidden = false
      const action = root.querySelector<HTMLButtonElement>('.lookup button')
      if (action) action.textContent = 'Search'
    },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void lookForSkill() } },
  })
  const action = button(busy ? 'Stop search' : 'Search', () => {
    if (hunt?.state === 'looking') { if (manual) stopHunt(); else stopAuto(); draw() }
    else void lookForSkill()
  })
  action.disabled = getting
  return el('section', { className: 'finder', ariaLabel: 'Skill finder' },
    el('strong', {}, 'Find a skill'),
    el('div', { className: 'lookup' }, field, action),
    text('quiet small', 'skills.sh gets terms, GitHub gets repo names.'),
    automatic && !getting && Object.assign(ghost('For this prompt · ' + automatic.words, showAuto), {className:'btn btn-ghost restore',hidden:!manual}),
    text('quiet small terms', hunt && searched ? (manual ? 'Search' : 'For this prompt') + ' · ' + searched : ''),
    el('div', { className: 'match' }, searchError ? text('bad small', searchError) : hunt && skillCard(hunt)))
}
function skillCard(h: Hunt) {
  const box = (art: string, alt: string, look: string, ...rows: Child[]) => el('section', { className: `box skill ${look}` }, drawing(art, 'scout', alt), el('div', {}, ...rows))
  if (h.state === 'looking') return box(SEARCHING, 'A Neanderthal looking around for a skill', '', text('clay', 'Looking for a skill…'), text('quiet small', 'Searching skills.sh and checking the audits.'))
  if (h.state === 'none') return box(NOT_FOUND, 'A Neanderthal shrugging: no skill was found', '', text('', 'No skill found'), text('quiet small', 'Try a broader term or remove @owner. Installed and dismissed skills are hidden.'))
  if (h.state === 'failed') return box(NOT_FOUND, 'A Neanderthal shrugging: the search failed', '', text('', 'The skill search failed'), el('div', {}, button('Try again', () => manual ? void lookForSkill() : void suggest(searched))))
  if (!h.skill) return null
  const { skill: k } = h
  const forCodex = (draft?.target ?? s?.target) === 'codex'
  const index = matches.indexOf(k)
  const step = (offset: number) => {
    const next = matches[(index + offset + matches.length) % matches.length]
    if (next) { hunt = {state:'offered',skill:next}; draw() }
  }
  const auditor = k.warning?.replace(/-/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase())

  return box(FOUND, 'A Neanderthal cheering: a skill was found', 'bright',
    h.state === 'had' ? text('', `The ${k.name} skill is installed for Codex.`) : text('clay', k.name),
    h.state === 'had' && text('quiet small', savedFiles(k.name)),
    h.state !== 'had' && k.partial && text('quiet small', 'Partial match'),
    h.state !== 'had' && text('', k.about.length > 115 ? k.about.slice(0, 116).replace(/\s+\S*$/, '') + '…' : k.about),
    h.state !== 'had' && text('quiet small', `${k.source} · ${k.installs.toLocaleString('en-US')} installs · ${k.stars?.toLocaleString('en-US')} stars${k.warning ? '' : ' · No audit warnings'}`),
    h.state === 'offered' && matches.length > 1 && el('div', {className:'line pager'}, button('Previous', () => step(-1)), text('small quiet', `${index+1} of ${matches.length}`), button('Next', () => step(1))),
    h.state !== 'had' && auditor && text('warn', `One security audit, by ${auditor}, gave this skill a warning. The others passed it.`),
    !forCodex && h.state === 'offered' && text('quiet small', 'Local skills install in Codex only.'),
    h.error && text('bad', h.error),
    h.state === 'getting' && text('quiet', 'Downloading the skill…'),
    h.state === 'confirm' && text('warn small', 'Skills can run commands. Review the source before installing for all Codex projects.'),
    (h.state === 'offered' || h.state === 'confirm') && el('div', { className: 'line links' },
      link('Read it first', k.page), link('Source', 'https://github.com/' + k.source), k.warningPage && link('Read the warning', k.warningPage)),
    h.state === 'confirm' && el('div', {className:'line'},
      forCodex && !work && button('Install for all projects', () => getSkill(k)),
      ghost('Back', () => { hunt = {state:'offered',skill:k}; draw() })),
    h.state === 'offered' && el('div', { className: 'line' },
      forCodex && !work && button('Get skill', () => { hunt = {state:'confirm', skill:k}; draw() }),
      ghost('Not this one', () => refuseSkill(k))))

}
function card(d: Draft) {
  const area = el('textarea', { className: 'said', value: d.answer, ariaLabel: 'The rewrite', oninput: () => { d.answer = area.value; d.edited = true } })
  const isGetting = hunt?.state === 'getting'

  return el('section', { className: 'box' },
    text('quiet small', `You wrote: ${d.typed.length > 300 ? `${d.typed.slice(0, 300)}…` : d.typed}`),
    text('quiet small', `For ${TARGETS[d.target]}${d.by === TARGETS[d.target] ? '' : ' · by ' + d.by} · ${d.secs.toFixed(1)} s`),
    (d.kind || d.goal) && text('quiet small', `Read as ${kindOf(d.kind)}${d.goal ? `: ${d.goal}` : '.'}`),
    d.doubt && text('warn', `Check before sending. ${d.doubt}`),
    isEditing ? area : text('said', d.answer),
    d.error && text('bad', d.error),
    el('div', { className: 'line actions' },
      button('Send to this chat', () => send(d.answer, d.edited ? 'edited' : 'sent'), 'btn-primary'),
      // The skill's line is added to the text when the download ends, so the box is not open meanwhile.
      !isGetting && button(isEditing ? 'Done' : 'Edit', () => { isEditing = !isEditing; draw(); if (isEditing) root.querySelector<HTMLElement>('textarea.said')?.focus() }),
      d.kind !== 'follow-up' && !isGetting && button('Push further', () => improve(d.typed, true)),
      d.before && button('Back to previous', () => { stopAuto(); draft = d.before; isEditing = false; draw() }),
      canDraft() && button('Put in message box', () => send(d.answer, d.edited ? 'edited' : 'sent', true)),
      ghost('Send my original', () => send(d.typed, 'original')),
      ghost('Discard', discard)))
}
function failure(f: NonNullable<typeof failed>) {
  return el('section', { className: 'box' },
    text('quiet small', `You wrote: ${f.typed.length > 300 ? `${f.typed.slice(0, 300)}…` : f.typed}`),
    text('bad', f.error),
    el('div', { className: 'line' }, button('Try again', () => improve(f.typed, f.push), 'btn-primary'), button('Edit', () => { rough = f.typed; clear(); draw(); root.querySelector('textarea')?.focus() }), ghost('Send my original', () => send(f.typed, 'original')), ghost('Discard', discard)))
}
function entry(st: State) {
  const area = el('textarea', {
    value: rough, placeholder: 'Type a rough prompt', ariaLabel: 'Your rough prompt',
    oninput: () => { rough = area.value },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void improve(rough) },
  })

  return [
    area,
    el('div', { className: 'line improve' },
      Object.assign(button('Improve', () => improve(rough), 'btn-primary'), { disabled: !available(st) }),
      st.by === 'codex' && st.codex === 'ok' && el('span', { className: 'good small' }, 'Codex connected')),
    text('quiet small', st.by === 'chat' ? 'Improve posts your rough prompt to this chat for context.' :
      `Improve uses ${providerName(st)}${st.by === 'codex' ? ' with your current sign-in' : st.by === 'ollama' || st.by === 'lmstudio' ? ' on this computer' : ' and may cost money'}. Send goes to this chat.`),
  ]
}

// The error a skill search was started after: it has been read out, and the search is the news now.
let heard: string | undefined
function draw() {
  if (!s) return
  const live = document.getElementById('live')!
  const searchStatus = searchError || (hunt?.state === 'offered' ? `Skill found: ${hunt.skill.name}.` :
    hunt?.state === 'none' ? 'No skill found.' : hunt?.state === 'failed' ? 'Search failed.' :
    hunt?.state === 'looking' ? 'Searching skills.' : hunt?.state === 'had' ? `Skill installed. ${savedFiles(hunt.skill.name)}` : '')
  if (work) heard = undefined
  const wrong = draft?.error ?? failed?.error
  const spoken = work?.says ?? note?.text ?? (wrong && wrong !== heard ? wrong : undefined) ?? (searchStatus || (draft ? 'Your rewrite is ready.' : ''))
  if (live.textContent !== spoken) live.textContent = spoken
  // A focused text box keeps its place when something else on the page changes.
  const held = document.activeElement
  const was = held instanceof HTMLTextAreaElement ? held : undefined
  const at = was && ([was.selectionStart, was.selectionEnd, was.ariaLabel, was.selectionDirection] as const)
  isDrawing = true
  root.replaceChildren(...[
    header(s),
    s.damaged && !s.skills && text('warn small', 'Could not read your settings. Skill suggestions are off.'),
    (draft || failed) && !work && connect(s),
    open === 'learning' && learning(s),
    open === 'settings' && settings(s),
    ...(work ? working(work) : [
      draft ? card(draft) : failed ? failure(failed) : null,
      ...(draft || failed ? [] : [connect(s), ...entry(s)]),
    ]),
    note && text(note.isBad ? 'bad' : 'good', note.text),
    finder(),
  ].filter((c): c is HTMLElement => Boolean(c)))
  isDrawing = false
  // So does a button or a list. One that is gone hands over to the page, so the next Tab starts from the top of the panel.
  if (held instanceof HTMLButtonElement || held instanceof HTMLSelectElement || held instanceof HTMLInputElement) {
    // Learning and Hide learning are one button. A list goes by its label.
    const nameOf = (e: Element) => ((e instanceof HTMLButtonElement ? e : e.parentElement)?.textContent ?? '').replace(/^Hide /, '').toLowerCase()
    // The finder and the rewrite each have a "Try again", and one of them can cost money.
    const wasFinder = Boolean(held.closest('.finder'))
    const same = [...root.querySelectorAll<HTMLElement>(held.localName)].find(e => nameOf(e) === nameOf(held) && Boolean(e.closest('.finder')) === wasFinder)
    if (held.closest('.lookup')) {
      root.querySelector<HTMLButtonElement>('.lookup button')?.focus({ preventScroll: true })
    } else (same ?? root).focus({ preventScroll: true })
    if (held instanceof HTMLInputElement && held.type === 'text' && same instanceof HTMLInputElement) same.setSelectionRange(held.selectionStart, held.selectionEnd, held.selectionDirection ?? undefined)
  }
  const now = at && [...root.querySelectorAll('textarea')].find(a => a.ariaLabel === at[2])
  if (now) {
    now.focus()
    now.setSelectionRange(at[0], at[1], at[3])
  }
}

function dress() {
  const c = app.getHostContext()
  if (c?.theme) document.documentElement.dataset.theme = c.theme
  for (const [name, value] of Object.entries(c?.styles?.variables ?? {})) if (value) document.documentElement.style.setProperty(name, value)
}
app.onhostcontextchanged = () => {
  dress()
  draw()
}
void app.connect().then(async () => {
  dress()
  s = await call<State>('panel_state')
  draw()
  root.querySelector('textarea')?.focus()
}).catch(err => root.replaceChildren(text('bad', `Ape-PI could not start. ${why(err)}`)))
