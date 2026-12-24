// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
// The live check's own hooks module. It is not part of the plugin: hooks/hooks.json never names it, so an installed
// Ape-PI never loads it. check/live.py copies the plugin to a folder of its own, names this file as that copy's only
// module, and starts Claude Code in one of the example projects it built, once per example. The prompt it gets is "<example id> <draw>", or "<example id> <draw> <kind>" to have the one learned sentence on for that kind.
// It runs that example through the plugin's real improve(), on this machine's Claude, and writes down what came back
// together with what the criteria said about it. Nothing reaches the session's model: the prompt is always dropped.
import type { Register, SessionMessage } from 'claude-code'
import { improve } from '../hooks/register'
import { EXAMPLES } from './examples'

const CHATS: Record<string, readonly { role: string; text: string; toolUses: never[] }[]> = EXAMPLES.chats

export const register: Register = on => {
  on('prompt.submit', async ($, e) => {
    const [id = '', draw = '', kind = ''] = e.text.trim().split(' ')
    const example = EXAMPLES.prompts.find(p => p.id === id)
    // The result is written to the "out" folder check/live.py made beside its example projects, and nowhere else: the prompt names no place.
    const work = /^(.*\/ape-pi-check-[^/]+)\/projects\/[^/]+$/.exec(await $.session.root().catch(() => ''))?.[1]
    if (!example || !/^\d+$/.test(draw) || !work) return { drop: 'Ape-PI check: this session only runs check/live.py examples.' }
    const from = await $.clock.now()
    // The kinds the learned sentence is on for are always said here, none or one, so the record saved on this machine is never read.
    const learned = ['follow-up', 'task', 'open', 'question'].filter(name => name === kind)
    // The options are fixed, so a setting saved on this machine does not change what is measured.
    const got = await improve($, { style: 'sharpen', autoSend: false }, 'claude', example.prompt, false, (CHATS[example.chat] ?? []) as never as readonly SessionMessage[], learned).then(
      r => ({ ...r, error: '' }),
      (x: unknown) => ({ error: x instanceof Error ? x.message : String(x) }),
    )
    const result = { id, draw: Number(draw), learned: learned[0] ?? '', prompt: example.prompt, ms: (await $.clock.now()) - from, ...got }
    await $.process.run(['sh', '-c', 'cat > "$0"', `${work}/out/${id}.${draw}${learned[0] ? `.${learned[0]}` : ''}.json`], { stdin: JSON.stringify(result), timeoutMs: 10_000 })

    return { drop: 'Ape-PI check: done.' }
  })
}
