// SPDX-License-Identifier: AGPL-3.0-only
// Public search behavior based on vercel-labs/skills (see research/sidebar.md).
// The existing Ape-PI verifier still decides which entries may be shown.
import { holdsKey } from '@hooks/criteria'

type Hit = { source: string; skillId: string; installs: number }
export type Lookup = { words: string; owner?: string }
export function parseLookup(input: string): Lookup | undefined {
  const terms = input.trim().toLowerCase().split(/\s+/)
  const owner = terms[0]?.startsWith('@') ? terms.shift()!.slice(1) : undefined
  if (owner !== undefined && !/^[a-z0-9][a-z0-9-]{0,38}$/.test(owner)) return
  if (holdsKey(input) || /\d{4}/.test(input) || !terms.length || terms.length > 4 ||
      terms.some(t => !/^[a-z0-9][a-z0-9.+#-]{0,23}$/.test(t)) ||
      terms.filter(t => !/[a-z]/.test(t)).join('').replace(/\D/g,'').length > 4) return
  return { words: terms.join(' '), owner }
}

const key = (hit: Hit) => hit.source + '/' + hit.skillId
export async function discover({ words, owner }: Lookup, signal: AbortSignal) {
  async function search(q: string) {
    const params = new URLSearchParams({ q, limit: '25' })
    if (owner) params.set('owner', owner)
    const res = await fetch('https://skills.sh/api/search?' + params, {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    })
    if (!res.ok) throw Error('Skill search unavailable.')
    const { skills } = await res.json()
    if (!Array.isArray(skills)) throw Error('Invalid catalog response.')
    const found = new Map<string,Hit>()
    for (const row of skills.slice(0,25)) {
      const source = row?.source || row?.id?.split?.('/').slice(0,2).join('/')
      const skillId = row?.skillId ?? row?.id?.split?.('/')[2]
      if (typeof source !== 'string' || typeof skillId !== 'string' || !Number.isSafeInteger(row.installs)) continue
      if (owner && source.split('/')[0]?.toLowerCase() !== owner) continue
      const hit = { source, skillId, installs: row.installs }
      found.set(key(hit),hit)
    }
    return [...found.values()]
  }
  const full = await search(words)
  const exact = new Set(full.map(key))
  const terms = [...new Set(words.split(' '))]
  const more = new Map<string,{hit: Hit; count: number; rank: number}>()
  if (full.length < 10 && terms.length > 1) {
    const lists = await Promise.all(terms.map((_,i) => search(terms.filter((_,j) => i !== j).join(' ')).catch(() => [])))
    signal.throwIfAborted()
    for (const list of lists) list.forEach((hit,rank) => {
      const id = key(hit)
      if (exact.has(id)) return
      const prev = more.get(id)
      more.set(id, { hit, count: (prev?.count ?? 0)+1, rank: Math.min(rank,prev?.rank ?? rank) })
    })
  }
  const fallback = [...more.values()].sort((a,b) => b.count-a.count || a.rank-b.rank || b.hit.installs-a.hit.installs)
  return { exact, skills: [...full, ...fallback.map(r => r.hit)].slice(0,25) }
}

// Public task terms only for unattended lookups. Never forward a draft or
// unrecognized model output as a catalog query.
const domains = new Set(('react react-native nextjs next.js vue svelte angular typescript javascript python rust java swift swiftui kotlin android ios flutter html css tailwind frontend backend node nodejs vercel supabase stripe shopify wordpress github git docker kubernetes aws azure sql postgres database prisma redis api graphql mcp codex claude agent ai llm automation workflow selenium playwright vitest jest e2e testing debugging refactor code review pr performance optimization accessibility security audit seo analytics data analysis visualization dashboard finance financial accounting model modeling marketing sales research academic paper citation resume cv email newsletter writing copywriting editing proofreading storytelling fiction creative technical documentation docs blog social linkedin twitter branding logo illustration design product website web ui ux figma mobile app photo image video animation motion remotion audio podcast music presentation slides powerpoint pdf excel spreadsheet sheets word docx xlsx csv pptx forms billing payments deployment deploy translation language legal contract planning productivity notion slack').split(' '))
const subjects: [RegExp, string][] = [
  [/\b(?:cover letters?|job applications?)\b/, 'cover letter'],
  [/\b(?:curriculum vitae|resumes?|résumés?)\b/, 'resume'],
  [/\b(?:presentations?|slide decks?|slides|powerpoints?)\b/, 'presentation'],
  [/\b(?:spreadsheets?|workbooks?|excel)\b/, 'excel'],
  [/\b(?:e-?mails?|inbox)\b/, 'email'],
  [/\b(?:proofread\w*|grammar|typos?)\b/, 'proofreading'],
  [/\b(?:copywriting|ad copy|landing page copy)\b/, 'copywriting'],
  [/\b(?:writing|prose|sentences?|essays?|wording|rewrite|writ(?:e|ing) (?:much |a little )?(?:better|well|clearly)|better writer)\b/, 'writing clearly'],
  [/\b(?:tests?|testing)\b/, 'testing'],
  [/\b(?:faster|speed|slow|optimi[sz]\w*)\b/, 'performance'],
  [/\b(?:pull requests?|pr reviews?)\b/, 'code review'],
  [/\b(?:sites?|websites?|landing pages?)\b/, 'web design'],
  [/\b(?:charts?|graphs?)\b/, 'data visualization'],
  [/\b(?:videos?|movies?)\b/, 'video'],
  [/\b(?:animations?|animate)\b/, 'animation'],
]
export function topic(input: string) {
  const text = input.toLowerCase()
  const known = (text.match(/[a-z0-9]+(?:[.-][a-z0-9]+)*/g) ?? []).filter(t => domains.has(t))
  const subject = subjects.find(([pattern]) => pattern.test(text))?.[1]
  if (subject === 'writing clearly' && !known.some(t => !['writing','editing'].includes(t))) return subject
  return [...new Set([...known,...(subject && subject !== 'writing clearly' ? subject.split(' ') : [])])].slice(0,3).join(' ')
}

export function publicQuery(input: string) {
  if (holdsKey(input) || input.length > 500) return ''
  const raw = input.trim().toLowerCase().replace(/\s+/g,' ')
  const owner = raw.match(/^@[a-z0-9-]+ /)?.[0] ?? ''
  const request = raw.slice(owner.length)
  if (/[@/\\]|\d{4}/.test(request)) return ''
  if (!/\b(?:skill[s]?|help[s]?|find|need|want|better|please|how|looking|can|could)\b/.test(request) && parseLookup(raw)) return raw
  const intent = topic(request)
  if (intent) return owner + intent
  // Preserve unfamiliar search terms when the person explicitly requests them.
  const filler = new Set('i we you me my us our that which for to a the an any in of with and or on how is are there do can could would should want like need looking please find get give show recommend suggest skill skills helps help helping better improve using make write'.split(' '))
  const terms = (request.match(/[a-z0-9][a-z0-9.+#-]*/g) ?? []).filter(t => !filler.has(t))
  const query = owner + terms.slice(0,4).join(' ')
  return parseLookup(query) ? query : ''
}
