export type Draft = {
  /** When the rewrite started: tells one attempt from the next. */
  id: number
  status: 'working' | 'ready' | 'failed' | 'sending'
  by: string
  original: string
  improved: string
  error?: string
  /** How long the other AI took. */
  ms?: number
  /** What Claude was shown besides the prompt: the chat, and the projects by name. */
  saw?: string
}

/** What is connected. Keys themselves are never kept in session state. */
export type Setup = {
  codex: '' | 'ok' | 'missing' | 'signedOut'
  /** The AIs a key is saved for. */
  keyed: readonly string[]
  /** The AI whose Connect steps are open. */
  connecting: string
  /** The sign-in page for an AI that connects in the browser. */
  link: string
  /** Why the last try to connect failed. */
  problem: string; isNaming: boolean; models: readonly string[]
  /** The chat is long enough that an AI which cannot see it misses something. */
  isDeep?: boolean
  /** The person hid the notice that says so, for this session. */
  isTipHidden?: boolean
}

/** How much room the row takes. Kept in $.store, so the next session starts the same way. */
export type View = {
  /** One short line. A prompt waiting for approval still shows in full. */
  isMini: boolean
  /** Other plugins' rows above the prompt are hidden. */
  isSolo: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'ape-pi': { provider: string; draft: Draft | null; passNext: boolean; setup: Setup; view: View }
  }
}
