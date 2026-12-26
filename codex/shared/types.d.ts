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
