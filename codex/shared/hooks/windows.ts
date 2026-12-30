// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
import type { EngineInterface } from 'claude-code'

/** An engine that does not say is not Windows: the answer is newer than the row. */
export async function onWindows($: EngineInterface) {
  try {
    return (await $.session.info()).platform === 'windows'
  } catch {
    return false
  }
}

// Windows gives these names to devices, whatever comes after the dot, and drops a dot at the end of a name.
export const badOnWindows = (part: string) => part.length > 255 || /[. ]$|[<>:"|?*]|^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³]) *(?:\.|$)/i.test(part)

// C:tools is not a full path: Windows reads it from whatever folder drive C is in.
const isFull = (dir = '') => /^(?:[a-z]:[\\/]|\\\\)/i.test(dir)

export type Places = { path?: string; local?: string; roaming?: string; installed?: string }
export const appBuilds = (local: string) => `${local}\\OpenAI\\Codex\\bin`
/** One build of the app is one folder, named by a hash. Anything else there is being unpacked or is not the app's. */
export const isBuild = (name: string) => /^[0-9a-f]{8,64}$/i.test(name)
/**
 * Where codex.exe can be, best first: the ChatGPT app's own builds as given, OpenAI's installer, then npm and PATH. Full paths only, so nothing in the current folder is started.
 * Never the `codex` npm makes: it is a .cmd file, which needs a shell. The three places under a package are the ones its bin/codex.js looks in.
 */
// shortcut: Codex from pnpm, bun or Volta is not looked for, add their folders when someone has it that way.
export function codexOnWindows({ path = '', local, roaming, installed }: Places, builds: readonly string[]) {
  const dirs = path.split(';').map(d => d.trim().replace(/^"|"$/g, '')).filter(isFull).map(d => d.replace(/[\\/]+$/, ''))
  const npm = [...(isFull(roaming) ? [`${roaming}\\npm`] : []), ...dirs].flatMap(d =>
    [['x64', 'x86_64'], ['arm64', 'aarch64']].flatMap(([arch, cpu]) =>
      [`codex\\node_modules\\@openai\\codex-win32-${arch}`, `codex-win32-${arch}`, 'codex'].map(pkg => `${d}\\node_modules\\@openai\\${pkg}\\vendor\\${cpu}-pc-windows-msvc\\bin\\codex.exe`)))

  return [...new Set([
    ...(local && isFull(local) ? builds.filter(isBuild).map(b => `${appBuilds(local)}\\${b}\\codex.exe`) : []),
    ...(installed && isFull(installed) ? [`${installed.replace(/[\\/]+$/, '')}\\codex.exe`] : []),
    ...(isFull(local) ? [`${local}\\Programs\\OpenAI\\Codex\\bin\\codex.exe`] : []),
    ...dirs.map(d => `${d}\\codex.exe`),
    ...npm,
  ])]
}
