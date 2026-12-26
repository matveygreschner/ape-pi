// SPDX-License-Identifier: AGPL-3.0-only
// Catalog adapted from Claude Ape-PI. No secrets or runtime configuration in the UI bundle.
export const catalog = {
  claude: { name: 'Claude', url: 'https://api.anthropic.com/v1/messages', model: 'claude-sonnet-4-6' },
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/auto' },
  gemini: { name: 'Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-flash-latest' },
  chatgpt: { name: 'OpenAI API', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-6-luna' },
  grok: { name: 'Grok', url: 'https://api.x.ai/v1/chat/completions', model: 'grok-4.7' },
  mistral: { name: 'Mistral', url: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
  deepseek: { name: 'DeepSeek', url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-flash' },
  groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-20b' },
  cerebras: { name: 'Cerebras', url: 'https://api.cerebras.ai/v1/chat/completions', model: 'gpt-oss-120b' },
  together: { name: 'Together', url: 'https://api.together.ai/v1/chat/completions', model: 'zai-org/GLM-5.3-Flash' },
  fireworks: { name: 'Fireworks', url: 'https://api.fireworks.ai/inference/v1/chat/completions', model: 'accounts/fireworks/models/glm-5p3-flash' },
  huggingface: { name: 'Hugging Face', url: 'https://router.huggingface.co/v1/chat/completions', model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017:baseten' },
  kimi: { name: 'Kimi', url: 'https://api.moonshot.ai/v1/chat/completions', model: 'kimi-k3.1-pro' },
  cohere: { name: 'Cohere', url: 'https://api.cohere.ai/compatibility/v1/chat/completions', model: 'command-a-plus-05-2026' },
  sambanova: { name: 'SambaNova', url: 'https://api.sambanova.ai/v1/chat/completions', model: 'gpt-oss-120b' },
  zai: { name: 'Z.ai', url: 'https://api.z.ai/api/paas/v4/chat/completions', model: 'glm-4.7-flash' },
  kilo: { name: 'Kilo (public prompts only)', url: 'https://ai-gateway.kilo.ai/api/v1/chat/completions', model: 'kilo-auto/free' },
  ollama: { name: 'Ollama', url: 'http://127.0.0.1:11434/v1/chat/completions', model: '' },
  lmstudio: { name: 'LM Studio', url: 'http://127.0.0.1:1234/v1/chat/completions', model: '' },
} as const
export type Api = keyof typeof catalog
export type Provider = Api | 'chat' | 'codex'
export const APIs = Object.keys(catalog) as Api[]
export const PROVIDERS = { codex: 'Codex', chat: 'This chat', ...Object.fromEntries(APIs.map(k => [k, catalog[k].name])) } as Record<Provider, string>
export const DEFAULTS = { codex: '', chat: '', ...Object.fromEntries(APIs.map(k => [k, catalog[k].model])) } as Record<Provider, string>
