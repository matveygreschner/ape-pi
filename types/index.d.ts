// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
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
  /** How the rewriter read the prompt: follow-up, task, open or question, and what the person is after. */
  kind?: string
  goal?: string
  /** What the rewrite names that nobody showed it, left out, or forbids unasked: read before sending. */
  doubt?: string
  /** What the check found in a rewrite that was then mended. Such a rewrite waits to be read. */
  mended?: string
  /** Why the rewrite is not sent with nobody reading it, when "Send without asking" is on: what the stricter entries of the criteria list found. */
  hold?: string
  /** Whether the one learned sentence was in the instructions for this rewrite's kind. */
  adjusted?: boolean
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
  problem: string
  /** The box for typing a model ID is open. */
  isNaming: boolean
  /** The models the picked AI offers, for the row's second dropdown. */
  models: readonly string[]
  /** The chat is long enough that an AI which cannot see it misses something. */
  isDeep?: boolean
  /** The person hid the notice that says so, for this session. */
  isTipHidden?: boolean
  /** The row shows the record's counts and its Forget button. */
  isCounting?: boolean
}

/** A search for a skill that has not offered one: under way, or how it ended. */
export type Hunt = { draft: number; status: 'looking' | 'none' | 'failed' }

/** A skill from skills.sh that may help with the held prompt. */
export type Skill = {
  /** The draft it was found for. */
  draft: number
  source: string
  name: string
  about: string
  installs: number
  /** The auditor that gave its one warning, as skills.sh spells it in links. Empty when every audit passed. */
  warning?: string
  /** What was typed into skills.sh to find it. */
  words: string
  status: 'offered' | 'getting' | 'had'
  /** Set once the row has said the skill's line is not in the prompt. */
  isTold?: boolean
  /** Why the download failed. */
  error?: string
  /** The line that tells Claude to use it, once it is installed. */
  use?: string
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
    'ape-pi': { provider: string; draft: Draft | null; skill: Skill | null; hunt: Hunt | null; setup: Setup; view: View; aside: readonly string[] }
  }
}
