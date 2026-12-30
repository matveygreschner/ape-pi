// Loaded into the server under test: stands in for skills.sh and GitHub, and refuses everything else.
import { readFileSync } from 'node:fs'

if (process.env.FAKE_CLOCK) Date.now = () => Number(readFileSync(process.env.FAKE_CLOCK, 'utf8'))

const SKILL = '---\nname: stripe-payments\ndescription: Take card payments with Stripe.\n---\nDo it well.'
// The search reads the skill first. SWAP changes it from the second read on.
let downloads = 0
const pages = {
  '/stripe/ai/stripe-payments': ['a', 'b'].map(a => `<a href="/stripe/ai/stripe-payments/security/${a}"><span class="uppercase">${a === 'b' && process.env.AUDIT === 'warn' ? 'Warn' : process.env.AUDIT === 'fail' ? 'Fail' : 'Pass'}</span></a>`).join(''),
}
globalThis.fetch = async url => {
  const u = new URL(url)
  const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  if (u.host === 'api.github.com') return reply({ stargazers_count: 5000 })
  if (!/^(www\.)?skills\.sh$/.test(u.host)) throw new Error(`unexpected address ${url}`)
  if (u.pathname === '/api/search' && u.searchParams.get('q') === 'writing clearly')
    return reply({skills:[{source:'vercel-labs/agent-skills',skillId:'writing-guide',installs:8000}]})
  if (u.pathname === '/api/search' && /react|speed|performance|missing|broken/.test(u.search)) {
    const q = u.searchParams.get('q')
    if (q === 'broken') return reply('',503)
    const hits = q === 'react performance' ? ['react-core'] :
      q === 'react' ? ['react-core','react-speed','react-hooks'] :
      q === 'performance' ? ['fast-app','react-speed'] : []
    const skills = hits.map(skillId => ({source:'vercel-labs/agent-skills',skillId,installs:2000}))
    if (hits.length) skills.push({source:'other/repo',skillId:'other',installs:50000})
    return reply({skills})
  }
  if (u.pathname.includes('/vercel-labs/agent-skills/')) {
    const name = u.pathname.split('/').pop()
    if (u.pathname.startsWith('/api/download/')) return reply({files:[{path:'SKILL.md',contents:SKILL.replace('stripe-payments',name)}]})
    return reply(pages['/stripe/ai/stripe-payments'].replaceAll('stripe/ai/stripe-payments','vercel-labs/agent-skills/'+name))
  }
  if (u.pathname === '/api/search') return reply({ skills: [{ source: 'stripe/ai', skillId: 'stripe-payments', installs: 9000 }] })
  if (u.pathname.startsWith('/api/download/')) return reply({ files: [{ path: 'SKILL.md', contents: process.env.SWAP && downloads++ ? SKILL.replace(...JSON.parse(process.env.SWAP)) : SKILL }, { path: process.env.BAD_PATH ?? 'scripts/a.sh', contents: 'echo hi' }] })
  return pages[u.pathname] ? reply(pages[u.pathname]) : reply('', 404)
}

// Provider contract fixtures. No outbound network, even if a credential exists in the parent.
if (process.env.MOCK_API) {
  const hosts = {
    claude:'api.anthropic.com', openrouter:'openrouter.ai', gemini:'generativelanguage.googleapis.com',
    chatgpt:'api.openai.com', grok:'api.x.ai', mistral:'api.mistral.ai', deepseek:'api.deepseek.com',
    groq:'api.groq.com', cerebras:'api.cerebras.ai', together:'api.together.ai', fireworks:'api.fireworks.ai',
    huggingface:'router.huggingface.co', kimi:'api.moonshot.ai', cohere:'api.cohere.ai',
    sambanova:'api.sambanova.ai', zai:'api.z.ai', kilo:'ai-gateway.kilo.ai', ollama:'127.0.0.1:11434', lmstudio:'127.0.0.1:1234',
  }
  for (const id in hosts) process.env['APE_PI_' + id.toUpperCase() + '_API_KEY'] = 'fixture-' + id
  process.env.APE_PI_ENABLE_KILO = '1'
  globalThis.fetch = async (url, init) => {
    const u = new URL(url)
    const id = Object.keys(hosts).find(k => hosts[k] === u.host)
    if (!id || init.redirect !== 'error') throw Error('route')
    if (u.pathname === '/v1/models') return Response.json({ data:[{id:'fixture-local'}] })
    const body = JSON.parse(init.body)
    const local = id === 'ollama' || id === 'lmstudio'
    const native = id === 'claude'
    if ((local ? 'http:' : 'https:') !== u.protocol || !u.pathname.endsWith(native ? '/messages' : '/chat/completions')) throw Error('url')
    const auth = init.headers.authorization ?? init.headers['x-api-key']
    if (auth !== (local || id === 'kilo' ? undefined : (native ? '' : 'Bearer ') + 'fixture-' + id)) throw Error('credentials')
    if (native && !init.headers['anthropic-version']) throw Error('version')
    if (!(body.system ?? body.messages[0].content).includes('What you know about ChatGPT')) throw Error('wrong target')
    const prompt = body.messages.at(-1).content
    if (prompt === 'error') return new Response('private provider details', {status:429})
    const text = (prompt.startsWith('think') ? '<think>A</think>\n<think>\nCheck the totals.' + (prompt === 'thinking on' ? '' : '\n</think>\n') : '') + 'Kind: task\nGoal: Review a draft.\n\n' + prompt + ' via ' + id + ' using ' + body.model
    return Response.json(native ? {content:[{type:'text',text}],stop_reason:'end_turn'} :
      {choices:[{message:{content:text},finish_reason:prompt === 'missing' ? undefined : prompt === 'partial' ? 'length' : 'stop'}]})
  }
}
