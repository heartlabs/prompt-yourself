/**
 * SPEC: interface.md, The key for `/proceed`; claude-plugin.md, The key. Sends the prompts that follow a
 * command, and sees to it that no text of the human gets lost on the way.
 */

import type { EngineInterface } from 'claude-code'
import { reasonOf } from './helper'
import { live } from './live'
import { notify, sendSection } from './show'

/** Long enough for a command of the mod to end. */
const AFTER_COMMAND_MS = 300

/**
 * Sends a prompt of the mod. Until Claude Code answers, the prompt counts as a running turn, because a second
 * key press would skip a state. Claude Code answers when the turn of the prompt has started, or when none starts.
 *
 * Claude Code takes no prompt from a running command, so `afterCommand` sends it right after the command. With
 * `consent` it would take one, but answer before the turn, and never for a key.
 */
export async function submitAs($: EngineInterface, afterCommand: boolean, prompt: { text: string; asUser?: true }, failed: (reason: string) => unknown): Promise<void> {
	live.sending = true
	// The mod does not hear its own prompt at `prompt.submit`, and a section sent later misses the first request.
	await sendSection($).catch(() => undefined)
	const submit = async () => {
		const dropped = await $.prompt.submit(prompt).then(({ drop }) => drop, reasonOf)
		live.sending = false
		if (dropped !== undefined) await failed(dropped)
	}
	if (!afterCommand) return submit()
	$.clock.after(AFTER_COMMAND_MS, () => void submit().catch(() => undefined))
}

/** Takes the text the key found out of the prompt box and sends it. What the human typed since then stays. */
export async function sendDraft($: EngineInterface, draft: string): Promise<void> {
	const { text } = await $.prompt.read()
	if (!text.startsWith(draft)) return notSent($, 'it changed in the meantime')
	const { isFilled } = await $.prompt.fill({ text: text.slice(draft.length) })
	if (!isFilled) return giveBack($, draft, 'Claude Code did not let go of it')
	await submitAs($, true, { text: draft, asUser: true }, (reason) => giveBack($, draft, reason))
}

/** Puts the text back in front of whatever the prompt box holds by now. */
async function giveBack($: EngineInterface, draft: string, reason: string): Promise<void> {
	const { text } = await $.prompt.read()
	if (!text.startsWith(draft)) await $.prompt.fill({ text: text.trim() === '' ? draft : `${draft}\n${text}` })
	notSent($, reason)
}

function notSent($: EngineInterface, reason: string): void {
	notify($, `Your text was not sent, so press Enter: ${reason}`)
}
