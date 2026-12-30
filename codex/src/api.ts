// SPDX-License-Identifier: AGPL-3.0-only
import { APIs, catalog, type Api, type Provider } from './providers'

const local = (id: Api) => id === 'ollama' || id === 'lmstudio'
const key = (id: Api) => process.env['APE_PI_' + id.toUpperCase() + '_API_KEY']?.trim()
export const available = (): Provider[] => ['codex', 'chat', ...APIs.filter(id =>
  local(id) || (id === 'kilo' ? process.env.APE_PI_ENABLE_KILO === '1' : Boolean(key(id))))]

// Never forward credentials on a redirect or echo a provider error body into the panel.
export async function askApi(id: Api, model: string, system: string, prompt: string, stop: AbortSignal) {
  const api = catalog[id]
  if (!available().includes(id)) throw new Error(api.name + ' is not configured. See the private setup guide.')
  const signal = AbortSignal.any([stop, AbortSignal.timeout(90_000)])
  const request = async (url: string, init: RequestInit) => {
    const res = await fetch(url, { ...init, signal, redirect: 'error' }).catch(() => {
      throw new Error(api.name + ' could not be reached. Check the service and try again.')
    })
    if (!res.ok) throw new Error(api.name + ' returned HTTP ' + res.status + '. Check access, model and usage limits.')
    return res.json().catch(() => { throw new Error(api.name + ' returned invalid JSON.') })
  }
  model ||= api.model
  if (!model && local(id)) {
    const list = await request(new URL('/v1/models', api.url).href, {})
    model = list?.data?.[0]?.id
  }
  if (!model || typeof model !== 'string') throw new Error('Load a model in ' + api.name + ' or specify one in Settings.')
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  const user = { role: 'user', content: prompt }
  const claude = id === 'claude'
  if (claude) Object.assign(headers, { 'x-api-key': key(id), 'anthropic-version': '2023-06-01' })
  else if (!local(id) && id !== 'kilo') headers.authorization = 'Bearer ' + key(id)
  const body = claude ? { model, system, max_tokens: 4096, messages: [user] }
    : { model, messages: [{ role: 'system', content: system }, user], stream: false }
  const data = await request(api.url, { method: 'POST', headers, body: JSON.stringify(body) })
  const choice = data?.choices?.[0]
  const reason = claude ? data?.stop_reason : choice?.finish_reason
  const whole = claude ? (Array.isArray(data?.content) ? data.content.filter((p: any) => p?.type === 'text').map((p: any) => p.text).join('\n') : '') : choice?.message?.content
  // Some local models put their reasoning in front of the answer. One that never closes it has no answer yet.
  const answer = typeof whole === 'string' ? whole.replace(/^(?:\s*<(think(?:ing)?)>[\s\S]*?(?:<\/\1>|$))+/i, '') : ''
  if (!['stop', 'end_turn', 'stop_sequence'].includes(reason) || !answer.trim() || answer.length > 60000)
    throw new Error(api.name + ' did not return a complete rewrite. Try a different model.')
  return answer
}
