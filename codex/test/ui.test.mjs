// Presses the real buttons: the built panel in a headless Chrome, inside the stand-in app of dev/host.mjs.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { temp } from './temp.mjs'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ROOT = new URL('..', import.meta.url).pathname
const skip = existsSync(CHROME) ? false : 'Chrome was not found'
const started = []
let url
let run
let home
const line = (child, stream, pattern) => new Promise((done, fail) => {
  let all = ''
  child[stream].on('data', d => { all += d; const m = pattern.exec(all); if (m) done(m[0]) })
  child.on('exit', () => fail(new Error(`ended early: ${all}`)))
})

before(async () => {
  if (skip) return
  home = temp('ape-ui-')
  const host = spawn('node', ['dev/host.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: home, PORT: '0', APE_PI_CODEX: `${ROOT}dev/fake-codex.mjs`, FAKE_MS: '150', NODE_OPTIONS: `--import ${ROOT}test/net.mjs` } })
  const chrome = spawn(CHROME, ['--headless', '--disable-gpu', '--no-first-run', '--use-mock-keychain', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-extensions', `--user-data-dir=${join(home, 'chrome')}`, '--remote-debugging-port=0', 'about:blank'])
  started.push(host, chrome)
  const [address, socket] = await Promise.all([line(host, 'stdout', /http:\S+/), line(chrome, 'stderr', /ws:\S+/)])
  url = address
  const port = new URL(socket).port
  run = async script => {
    const { webSocketDebuggerUrl: to, id } = await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: 'PUT' })).json()
    const ws = new WebSocket(to)
    await new Promise(r => (ws.onopen = r))
    const evaluate = params => new Promise(r => {
      ws.onmessage = m => r(JSON.parse(m.data))
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params }))
    })
    // Not before the page is there: a script started on the blank page ends with it.
    for (let i = 0; i < 80 && !(await evaluate({ expression: `!!document.querySelector('pre')` })).result.result.value; i++) await new Promise(r => setTimeout(r, 50))
    // Helpers for the page: P is the panel, press and type act on it, until waits for a sight of it.
    const expression = `(async () => {
      const until = async (f, what) => { for (let i = 0; i < 120; i++) { try { const v = f(); if (v) return v } catch {} await new Promise(r => setTimeout(r, 40)) } throw new Error('never came: ' + (what ?? f)) }
      const P = await until(() => document.querySelector('iframe').contentDocument.querySelector('textarea')?.ownerDocument)
      const calls = []
      const realFetch = window.fetch
      window.fetch = (url, opts) => {
        if (url === '/call') calls.push(JSON.parse(opts.body))
        return realFetch(url, opts)
      }
      const select = (i, value) => { const t = P.querySelectorAll('select')[i]; t.value = value; t.dispatchEvent(new Event('change')) }
      const text = () => P.querySelector('main').innerText
      const button = l => [...P.querySelectorAll('button')].find(b => b.textContent === l)
      const press = async l => { const b = await until(() => button(l), l); b.focus(); b.click() }
      const type = (v, at = 'textarea') => { const t = P.querySelector(at); t.value = v; t.dispatchEvent(new Event('input')) }
      const improve = async () => { type('add stripe checkout so people can pay for a plan'); await press('Improve'); await until(() => button('Push further'), 'a rewrite') }
      ${script}
    })()`
    const { result } = await evaluate({ expression, awaitPromise: true, returnByValue: true })
    ws.close()
    await fetch(`http://127.0.0.1:${port}/json/close/${id}`)
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }
})
// Chrome writes to its profile until it has ended, so the folder can only go after that.
after(() => Promise.all(started.map(c => c.exitCode ?? c.signalCode ?? new Promise(done => c.on('exit', done).kill()))))

test('a rewrite is sent as shown, and only when Send is pressed', { skip }, async () => {
  const [early, sent, end] = await run(`await improve(); const early = sent.length; await press('Send to this chat'); await until(() => sent.length); await until(() => text().includes('Sent to the chat')); return [early, sent[0].content[0].text, P.querySelector('textarea').value]`)
  assert.equal(early, 0)
  assert.match(sent, /^Add a Stripe checkout/)
  assert.equal(end, '')
})
test('a send the app refuses keeps the edited text', { skip }, async () => {
  const [kept, sent] = await run(`await improve(); await press('Edit'); type('my own words', 'textarea.said'); window.refuse = true; await press('Send to this chat'); await until(() => text().includes('did not take')); const kept = P.querySelector('textarea.said').value; window.refuse = false; await press('Send to this chat'); await until(() => sent.length); return [kept, sent[0].content[0].text]`)
  assert.deepEqual([kept, sent], ['my own words', 'my own words'])
})
test('a send without confirmation keeps the edit and asks the person to check the chat', { skip }, async () => {
  const result = await run(`
    await improve()
    await press('Edit')
    type('Keep my edits', 'textarea.said')
    window.timeout = true
    await press('Send to this chat')
    const send = await until(() => button('Send to this chat'))
    return [P.querySelector('.bad').textContent, P.querySelector('textarea.said').value, send.disabled, sent.length]
  `)
  assert.deepEqual(result, ['The chat did not confirm. Check whether your prompt is there before sending again.', 'Keep my edits', false, 1])
})
test('a lost poll retries the same job without buying another rewrite', { skip }, async () => {
  const result = await run(`
    const fetch = window.fetch
    let lost = false
    window.fetch = async (url, opts) => {
      const response = await fetch(url, opts)
      if (lost || url !== '/call' || JSON.parse(opts.body).name !== 'panel_job') return response
      if ((await response.clone().json()).structuredContent.state !== 'done') return response
      lost = true
      return Response.json({ isError: true, content: [{ type: 'text', text: 'Lost reply' }] })
    }
    type('Review the plan')
    await press('Improve')
    await until(() => button('Push further') || button('Try again'))
    return [lost, !!button('Push further'), calls.filter(c => c.name === 'panel_rewrite').length, calls.some(c => c.name === 'panel_cancel')]
  `)
  assert.deepEqual(result, [true, true, 1, false])
})
test('Cancel stops retries after a missed poll', { skip }, async () => {
  const result = await run(`
    const fetch = window.fetch
    let polls = 0
    window.fetch = (url, opts) => {
      if (url !== '/call' || JSON.parse(opts.body).name !== 'panel_job') return fetch(url, opts)
      polls++
      return Promise.resolve(Response.json({ isError: true, content: [{ type: 'text', text: 'Lost reply' }] }))
    }
    type('Review the plan')
    await press('Improve')
    await until(() => polls)
    await press('Cancel')
    await until(() => calls.some(c => c.name === 'panel_cancel'))
    await new Promise(r => setTimeout(r, 600))
    return [polls, P.querySelector('textarea').value, !!button('Improve')]
  `)
  assert.deepEqual(result, [1, 'Review the plan', true])
})
test('Improve and Push further count only trimmed text and keep oversized prompts local', { skip }, async () => {
  const result = await run(`
    const full = 'plan '.repeat(9999) + 'plans'
    const check = async (action, field, extra) => {
      const value = '   ' + full + extra + '  '
      type(value, field)
      calls.length = 0
      await press(action)
      await until(() => P.querySelector('.bad') || calls.length)
      return [P.querySelector('.bad')?.textContent, P.querySelector(field)?.value === value, calls.length]
    }
    const rough = await check('Improve', 'textarea', 'a')
    type('  ' + full + '  ')
    await press('Improve')
    await press('Edit')
    await until(() => !button('Stop search'))
    return [rough, await check('Push further', 'textarea.said', 'abc')]
  `)
  assert.deepEqual(result, [['This prompt is too long. Remove 1 character.', true, 0], ['This prompt is too long. Remove 3 characters.', true, 0]])
})
test('a push that is cancelled, or finished, never loses the edited rewrite', { skip }, async () => {
  const [stopped, back, pushed] = await run(`await improve(); await press('Edit'); type('my own words', 'textarea.said'); await press('Done'); await press('Push further'); await press('Cancel'); await until(() => button('Push further')); const stopped = P.querySelector('.said').textContent; await press('Push further'); await press('Push further'); await press('Back to previous'); await press('Back to previous'); return [stopped, P.querySelector('.said').textContent, calls.filter(c => c.name === 'panel_rewrite').at(-1).arguments.prompt]`)
  assert.deepEqual([stopped, back, pushed], ['my own words', 'my own words', 'my own words'])
})
test('Cancel keeps what was typed, and its late answer never shows', { skip }, async () => {
  const [typed, later] = await run(`type('add stripe checkout'); await press('Improve'); await press('Cancel'); const typed = P.querySelector('textarea').value; await new Promise(r => setTimeout(r, 900)); return [typed, !!button('Push further')]`)
  assert.deepEqual([typed, later], ['add stripe checkout', false])
})
test('composer accepts the reviewed text as a draft without counting a send', { skip }, async () => {
  const [mode, counts, messages, reviewed] = await run(`
    // The generic AppBridge parses away OpenAI-specific fields. Check the wire format.
    const wire = []
    window.addEventListener('message', e => {
      if (e.source === document.querySelector('iframe').contentWindow && e.data?.method === 'ui/message') wire.push(e.data.params)
    })
    await improve()
    const expected = P.querySelector('.said').textContent
    await press('Put in message box')
    await until(() => text().includes('not sent yet'))
    return [wire[0]._meta['openai/message'].send, calls.filter(c => c.name === 'panel_count').length, wire.length, wire[0].content[0].text === expected]
  `)
  assert.equal(mode, false)
  assert.equal(counts, 0)
  assert.equal(messages, 1)
  assert.equal(reviewed, true)
})
test('review and fallback both block apparent keys before posting', { skip }, async () => {
  assert.deepEqual(await run(`
    const sample = 'sk-' + 'x1'.repeat(12)
    await improve()
    await press('Edit')
    type(sample, 'textarea.said')
    await press('Send to this chat')
    const editBlocked = text().includes('before sending this prompt')
    await press('Discard')
    type(sample)
    await press('Improve')
    await press('Send my original')
    return [editBlocked, text().includes('before sending this prompt'), sent.length]
  `), [true, true, 0])
})
test('plain writing request works without an Ape-PI prompt or rewrite call', {skip}, async () => {
  const result = await run(`
    document.querySelector('iframe').style.width='319px'
    const query='find me a skill that helps write better'
    type(query,'textarea.search')
    await press('Search')
    await until(()=>text().includes('writing-guide'))
    const field=P.querySelector('textarea.search')
    return [P.querySelector('textarea').value,field.scrollHeight<=field.clientHeight, calls.filter(c=>c.name==='panel_rewrite').length, calls.find(c=>c.name==='panel_find_skill').arguments,sent.length]
  `)
  assert.deepEqual(result,['',true,0,{prompt:'writing clearly',words:'writing clearly',browse:true},0])
})
test('both targets look up skills during Improve without posting, installing or overwriting manual search', {skip}, async () => {
  const result = await run(`
    select(1,'chatgpt')
    await improve()
    await until(()=>text().includes('stripe-payments'))
    const chat = [!!button('Get skill'),!!button('Read it first'),text().includes('Local skills install in Codex only.')]
    await press('Discard')
    select(1,'codex')
    type('help me write better','textarea.search')
    await press('Search')
    await until(()=>text().includes('writing-guide'))
    await improve()
    await until(()=>button('For this prompt · stripe'))
    const preserved=text().includes('writing-guide')
    await press('For this prompt · stripe')
    await until(()=>button('Get skill'))
    return [chat,preserved,calls.filter(c=>c.name==='panel_find_skill').map(c=>c.arguments.words),sent.length,calls.some(c=>c.name==='panel_get_skill')]
  `)
  assert.deepEqual(result,[[false,false,true],true,['stripe','writing clearly','stripe'],0,false])
})
test('explicitly turning suggestions off prevents automatic searches', {skip}, async () => {
  const result = await run(`
    await press('Settings')
    const toggle=P.querySelector('input[type=checkbox]')
    if(toggle.checked) toggle.click()
    await improve()
    const off=!calls.some(c=>c.name==='panel_find_skill')
    P.querySelector('input[type=checkbox]').click()
    await until(()=>calls.some(c=>c.name==='panel_set' && c.arguments.skills===true))
    return off
  `)
  assert.equal(result,true)
})
const saved = name => `Only the text files for ${name} were saved from skills.sh. Fonts or images may be missing.`

test('manual search waits for public words, installed skill survives Push further', { skip }, async () => {
  const [early, words, prompt, card, live, fits] = await run(`
    await improve()
    const early = calls.some(c => c.name === 'panel_find_skill' && c.arguments.words === 'stripe billing')
    type('stripe billing', 'textarea.search')
    await press('Search')
    await press('Get skill')
    await press('Install for all projects')
    await until(() => text().includes('is installed'))
    document.querySelector('iframe').style.width = '240px'
    const box = P.querySelector('.finder .skill')
    const card = box.innerText
    const live = P.querySelector('#live').textContent
    const fits = box.scrollWidth <= box.clientWidth && P.documentElement.scrollWidth <= 240
    await press('Push further')
    await until(() => button('Back to previous'))
    return [early, calls.find(c => c.name === 'panel_find_skill' && c.arguments.words === 'stripe billing').arguments.words, P.querySelector('.said').textContent, card, live, fits]
  `)
  assert.equal(early, false)
  assert.equal(words, 'stripe billing')
  assert.match(prompt, /Use the \$stripe-payments skill for this\.$/)
  assert.ok(card.includes(saved('stripe-payments')), card)
  assert.ok(live.includes(saved('stripe-payments')), live)
  assert.ok(fits)
})
test('a skill saved after discard reports missing files in the note and live region', { skip }, async t => {
  const installed = join(home, '.agents', 'skills', 'react-core')
  assert.ok(!existsSync(installed))
  t.after(() => rmSync(installed, { recursive: true, force: true }))
  const name = 'w'.repeat(64)
  const [note, live, noteFits, pageFits] = await run(`
    await improve()
    // Keep the real offer for installation, but exercise the longest unbroken display name.
    const fetch = window.fetch
    window.fetch = async (url, opts) => {
      const response = await fetch(url, opts)
      if (url !== '/call' || JSON.parse(opts.body).name !== 'panel_job') return response
      const data = await response.json()
      const result = data.structuredContent?.result
      if (Array.isArray(result) && result[0]?.name === 'react-core') result[0].name = '${name}'
      return Response.json(data)
    }
    type('react performance', 'textarea.search')
    await press('Search')
    await until(() => text().includes('${name}'))
    await press('Get skill')
    await press('Install for all projects')
    await press('Discard')
    // A new search replaces the finder while the install is still running.
    type('writing clearly', 'textarea.search')
    await press('Search')
    const note = await until(() => P.querySelector('main > .good'))
    document.querySelector('iframe').style.width = '240px'
    const page = P.documentElement
    return [note.innerText, P.querySelector('#live').textContent,
      note.scrollWidth <= note.clientWidth, page.scrollWidth <= page.clientWidth]
  `)
  assert.ok(note.includes(saved(name)), note)
  assert.ok(live.includes(saved(name)), live)
  assert.ok(noteFits, 'The note overflows at 240px')
  assert.ok(pageFits, 'The page overflows at 240px')
})
test('an expired offer shows no text-files notice before or after the failed install', { skip }, async () => {
  const [before, after] = await run(`
    const fetch = window.fetch
    window.fetch = (url, opts) => {
      if (url === '/call' && JSON.parse(opts.body).name === 'panel_get_skill') {
        const call = JSON.parse(opts.body)
        call.arguments.skill = 'expired'
        opts.body = JSON.stringify(call)
      }
      return fetch(url, opts)
    }
    type('help me write better', 'textarea.search')
    await press('Search')
    await press('Get skill')
    const messages = () => text() + P.querySelector('#live').textContent
    const before = messages()
    await press('Install for all projects')
    await until(() => text().includes('That offer expired.'))
    return [before, messages()]
  `)
  assert.doesNotMatch(before + after, /Only the text files|Fonts or images may be missing/)
})
test('the keyboard keeps its place when the panel redraws', { skip }, async () => {
  assert.equal(await run(`await press('Settings'); return P.activeElement.textContent`), 'Hide settings')
  assert.equal(await run(`await press('Settings'); (await until(() => P.querySelector('input'))).click(); P.querySelector('input').focus(); await new Promise(r => setTimeout(r, 400)); return P.activeElement.type`), 'checkbox')
})
test('settings in a second panel cannot post a private rewrite to this chat', { skip }, async () => {
  const [posts, by, target, textSent] = await run(`
    const save = by => fetch('/call', { method: 'POST', body: JSON.stringify({ name: 'panel_set', arguments: { by } }) })
    await save('chat')
    select(1, 'chatgpt')
    const original = '  summarize the attached budget, keep the amounts unchanged  '
    type(original)
    await press('Improve')
    await until(() => button('Send my original'))
    const posts = sent.length
    const args = calls.find(c => c.name === 'panel_rewrite').arguments
    await press('Send my original')
    await until(() => sent.length)
    await save('codex')
    return [posts, args.by, args.target, sent[0].content[0].text]
  `)
  assert.deepEqual([posts, by, target, textSent], [0, 'codex', 'chatgpt', '  summarize the attached budget, keep the amounts unchanged  '])
})
test('unavailable provider blocks Improve and its shortcut without switching providers', { skip }, async () => {
  const [disabled, callsMade, posts] = await run(`
    select(0, 'claude')
    type('private draft')
    P.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true}))
    await press('Improve')
    await new Promise(r => setTimeout(r, 100))
    return [button('Improve').disabled, calls.some(c => c.name === 'panel_rewrite'), sent.length]
  `)
  assert.deepEqual([disabled, callsMade, posts], [true, false, 0])
})
test('This chat asks for a rewrite, uses the returned draft, then waits for Send', { skip }, async () => {
  const [early, sent] = await run(`
    select(0, 'chat')
    select(1, 'chatgpt')
    type('summarize the attached budget and keep all amounts')
    await press('Improve')
    await until(() => sent.length)
    const id = sent[0].content[0].text.match(/[0-9a-f]{24}/)[0]
    const tool = async (name, args) => {
      const r = await (await fetch('/call', { method: 'POST', body: JSON.stringify({name, arguments:args}) })).json()
      if (r.isError) throw new Error(r.content[0].text)
      return r.content[0].text
    }
    const rules = await tool('rewrite_rules', { id })
    if (!rules.includes('What you know about ChatGPT')) throw new Error('wrong target')
    await tool('deliver_rewrite', { id, reply: 'Kind: task\\nGoal: Summarize the budget.\\n\\nSummarize the attached budget, retaining all amounts exactly as written.' })
    await until(() => button('Send to this chat'))
    const early = sent.length
    await press('Send to this chat')
    await until(() => sent.length === 2)
    return [early, sent[1].content[0].text]
  `)
  assert.deepEqual([early, sent], [1, 'Summarize the attached budget, retaining all amounts exactly as written.'])
})

test('a rewrite request the app does not confirm still brings the rewrite the chat leaves', {skip}, async () => {
  const [asked, answer] = await run(`
    select(0,'chat')
    type('summarize the attached budget')
    window.timeout = true
    await press('Improve')
    const id = (await until(() => sent[0])).content[0].text.match(/[0-9a-f]{24}/)[0]
    await fetch('/call', { method: 'POST', body: JSON.stringify({name:'deliver_rewrite', arguments:{ id, reply: 'Kind: task\\nGoal: Summarize the budget.\\n\\nSummarize the attached budget in five lines.' }}) })
    await until(() => button('Send to this chat'))
    return [sent.length, text()]
  `)
  assert.equal(asked, 1)
  assert.match(answer, /in five lines/)
  assert.doesNotMatch(answer, /did not confirm/)
})

test('focus on the skill finder stays there when a rewrite fails, and the failure is announced', {skip}, async () => {
  const [inFinder, spoken, asked] = await run(`
    type('broken', 'textarea.search')
    await press('Search')
    const again = await until(() => button('Try again'))
    type('Authorization: Bearer ${'q7'.repeat(17)}')
    again.focus()
    button('Improve').click()
    await until(() => text().includes('Remove the apparent key'))
    const result = [Boolean(P.activeElement.closest('.finder')), P.getElementById('live').textContent, calls.filter(c => c.name === 'panel_rewrite').length]
    type('react performance', 'textarea.search')
    await press('Search')
    await until(() => P.getElementById('live').textContent.startsWith('Skill found'))
    await press('Edit')
    await press('Improve')
    await until(() => P.getElementById('live').textContent.includes('Remove the apparent key'))
    return result
  `)
  assert.equal(inFinder, true)
  assert.match(spoken, /Remove the apparent key/)
  assert.equal(asked, 0)
})

test('narrow panel offers local models and keeps ChatGPT free of local skill controls', {skip}, async () => {
  const [model, fits, hasSkill] = await run(`
    document.querySelector('iframe').style.width = '320px'
    select(0,'ollama')
    select(1,'chatgpt')
    await press('Settings')
    const input = P.querySelector('[aria-label="Model"]')
    input.value = 'my-model:small'
    input.dispatchEvent(new Event('change'))
    const fits = P.documentElement.scrollWidth <= P.documentElement.clientWidth
    await until(() => calls.some(c => c.name === 'panel_set' && c.arguments.model))
    const model = calls.find(c => c.name === 'panel_set' && c.arguments.model).arguments.model
    select(0,'codex')
    await improve()
    return [model, fits, !!button('Get skill')]
  `)
  assert.deepEqual([model,fits,hasSkill],['my-model:small',true,false])
})

test('minimum-width finder searches without a rewrite, compares results, and leaves private text alone', {skip}, async () => {
  const result = await run(`
    const frame = document.querySelector('iframe')
    frame.style.height = '805px'
    frame.style.width = '319px'
    select(0,'codex')
    select(1,'chatgpt')
    type('private draft stays here')
    type('@vercel-labs react performance','textarea.search')
    P.querySelector('.search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))
    await until(()=>button('Next'))
    if(button('Get skill')) throw Error('Local installer in ChatGPT')
    await press('Next')
    if(!text().includes('react-speed') || !text().includes('Partial match')) throw Error('Bad match order')
    await press('Previous')
    P.querySelector('.links a').click()
    await until(()=>window.opened)
    select(1,'codex')
    await press('Get skill')
    await until(()=>button('Install for all projects'))
    await press('Back')
    const widths = [240,260,280,300,319,320,360,400,480,560,760]
    const fits = () => widths.filter(w=>{
      frame.style.width=w+'px'
      return P.documentElement.scrollWidth > w || P.querySelector('main').lastElementChild !== P.querySelector('.finder')
    })
    const overflow = fits()
    await press('Settings')
    overflow.push(...fits())
    await press('Hide settings')
    const rough = P.querySelector('textarea').value
    await improve()
    const below = P.querySelector('.finder').getBoundingClientRect().top > button('Send to this chat').getBoundingClientRect().bottom
    overflow.push(...fits())
    await press('Edit')
    overflow.push(...fits())
    return [rough,overflow,below,window.opened,sent.length,calls.filter(c=>c.name==='panel_get_skill').length,calls.find(c=>c.name==='panel_find_skill').arguments.prompt]
  `)
  assert.deepEqual(result,['private draft stays here',[],true,'https://skills.sh/vercel-labs/agent-skills/react-core',0,0,'@vercel-labs react performance'])
})

test('search validation, stop, empty results and retry work independently', {skip}, async()=>{
  const result=await run(`
    type('private@example.org','textarea.search')
    await press('Search')
    const blocked = !calls.some(c=>c.name==='panel_find_skill')
    type('react','textarea.search')
    await press('Search')
    await press('Stop search')
    type('missing','textarea.search')
    await press('Search')
    await until(()=>text().includes('No skill found'))
    type('broken','textarea.search')
    await press('Search')
    await until(()=>button('Try again'))
    type('react','textarea.search')
    await press('Search')
    await until(()=>button('Next'))
    return [blocked,!!button('Improve'),sent.length]
  `)
  assert.deepEqual(result,[true,true,0])
})

test('a stopped automatic search cannot replace the independent search', {skip}, async () => {
  const out = await run(`
    select(0,'codex')
    select(1,'codex')
    await press('Settings')
    const enabled = P.querySelector('input[type=checkbox]')
    if (!enabled.checked) enabled.click()
    await improve()
    await press('Stop search')
    type('find me a skill that helps write better','textarea.search')
    await press('Search')
    await until(()=>text().includes('writing-guide'))
    await press('Discard')
    return [text().includes('writing-guide'),!!button('Improve'),sent.length]
  `)
  assert.deepEqual(out,[true,true,0])
})

test('a model name being typed outlives a redraw, and is saved once on leaving', { skip }, async () => {
  const [kept, place, saved] = await run(`
    select(0, 'ollama'); await press('Settings')
    const input = () => P.querySelector('[aria-label="Model"]')
    await until(input); input().focus(); type('my-mod', '[aria-label="Model"]'); input().setSelectionRange(2, 4, 'backward')
    const old = input()
    select(1, 'chatgpt')
    await until(() => input() !== old, 'a redraw')
    const kept = input().value, place = [P.activeElement === input(), input().selectionStart, input().selectionEnd, input().selectionDirection]
    const models = () => calls.filter(c => c.name === 'panel_set' && c.arguments.model).map(c => c.arguments.by + ' ' + c.arguments.model)
    await new Promise(r => setTimeout(r, 200))
    const early = models().length
    input().blur(); await new Promise(r => setTimeout(r, 300))
    return [kept, place, [early, ...models()]]`)
  assert.equal(kept, 'my-mod')
  assert.deepEqual(place, [true, 2, 4, 'backward'])
  // Saved with its rewriter: another open panel can have saved a different one since.
  assert.deepEqual(saved, [0, 'ollama my-mod'])
})

test('two skills installed one after the other survive Push further, also with an edit between their lines', { skip }, async () => {
  const [plain, edited, own] = await run(`
    select(0, 'codex'); select(1, 'codex'); await improve()
    const get = async (words, name) => {
      type(words, 'textarea.search')
      P.querySelector('.search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      await until(() => P.querySelector('.match').innerText.includes(name) && button('Get skill'), name)
      await press('Get skill'); await press('Install for all projects')
      await until(() => text().includes('Use the $' + name + ' skill'), name + ' line')
    }
    const lines = () => ['react-core', 'fast-app'].map(n => text().split('Use the $' + n + ' skill').length - 1)
    const edit = async (from, to) => { await press('Edit'); type(P.querySelector('.said').value.replace(from, to), '.said'); await press('Done') }
    const push = async () => { calls.length = 0; await press('Push further'); await until(() => button('Back to previous'), 'the push'); return [lines(), calls.find(c => c.name === 'panel_rewrite').arguments.prompt] }
    await get('@vercel-labs react', 'react-core'); await get('@vercel-labs performance', 'fast-app')
    const [plain] = await push()
    await press('Back to previous')
    await edit('Use the $fast-app', 'Keep it short.' + String.fromCharCode(10) + 'Use the $fast-app')
    const edited = await push()
    await press('Back to previous')
    await edit('Use the $fast-app', 'Never use the $fast-app')
    return [plain, edited, (await push())[1]]`)
  assert.deepEqual(plain, [1, 1])
  assert.deepEqual(edited[0], [1, 1])
  assert.match(edited[1], /Keep it short\.$/)
  // A line the person changed is theirs: it goes to the rewriter as written.
  assert.match(own, /Never use the \$fast-app skill for this\.$/)
})

test('damaged settings warn the person and prevent automatic searches', { skip }, async () => {
  const dir = join(home, '.ape-pi-panel')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'panel.json'), '{')
  const result = await run(`
    await press('Settings')
    const warning = text().includes('Could not read your settings. Skill suggestions are off.')
    const checked = P.querySelector('input[type=checkbox]').checked
    await improve()
    return [warning, checked, calls.some(c => c.name === 'panel_find_skill')]
  `)
  assert.deepEqual(result, [true, false, false])
})
