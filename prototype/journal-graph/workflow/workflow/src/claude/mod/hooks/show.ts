/**
 * SPEC: interface.md; harness.md, What the agent sees and The transition message. How an answer of the
 * harness reaches the human and the agent.
 */

import type { EngineInterface } from 'claude-code'
import { ask } from './helper'
import { isOn, live, takesNoChat } from './live'
import type { Notice, Reply } from './protocol'

export const SELECTOR = 'workflow-selector'
export const REPORT = 'workflow-report'
export const NOTICE = 'workflow-notice'

/** For a subagent, which reads in its section how the agent moves on. */
export const NO_EVENTS = 'Only the agent the human talks to fires events. Report to it instead.'

/** Long enough to read a refusal with its reason. */
const NOTICE_MS = 20_000

/** A short hint for the human alone. Claude Code cuts a toast after about 100 characters. */
export function notify($: EngineInterface, text: string): void {
	$.ui.toast(text, { timeoutMs: NOTICE_MS })
}

/**
 * What the harness tells the human alone: neither the transcript nor the model gets it. It names a reason
 * and a next step, which is too long for a toast. The `S7` selector shows it itself.
 */
export async function showNotices($: EngineInterface, notices: readonly Notice[]): Promise<void> {
	live.notices = notices
	if (notices.length === 0 || takesNoChat()) return $.ui.close({ id: NOTICE })
	await $.ui.open({ id: NOTICE, title: 'Workflow', closeOnEscape: true, rows: 5, columns: 50 })
	$.clock.after(NOTICE_MS, () => {
		if (live.notices === notices) void showNotices($, [])
	})
}

/** Puts the transition message into the transcript. The agent reads it where the event was fired. */
export async function announce($: EngineInterface, message: string): Promise<void> {
	await $.session.append({ message: { type: 'system', name: 'workflow.event', content: [{ type: 'text', text: message }] } })
}

/** A row for the agent alone, which Claude Code marks as the mod's. It goes out with the next request. */
export async function tell($: EngineInterface, text: string, agentId?: string): Promise<boolean> {
	const { deny } = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] }, ...(agentId === undefined ? {} : { agentId }) })
	return deny === undefined
}

/** The same for an event that no command and no tool call of the agent answers: the agent reads a row of its own. */
export async function announceToBoth($: EngineInterface, message: string): Promise<void> {
	await announce($, message)
	await tell($, message)
}

/**
 * Sends the state section when the conversation does not hold the present one yet. It stays in the
 * conversation, so every later request carries it. The system prompt stays as it is, because a change
 * there makes the model read everything again. A subagent has a conversation of its own.
 */
export async function sendSection($: EngineInterface, agentId?: string): Promise<void> {
	const { view } = live
	if (!isOn() || !view) return
	const conversation = conversationOf(agentId)
	const before = live.sent.get(conversation)
	if (before === view.section) return
	// Two tool calls at once ask for the same section.
	live.sent.set(conversation, view.section)
	const text = `This workflow section replaces every earlier one.\n\n${view.section}${agentId === undefined ? '' : `\n\n${NO_EVENTS}`}`
	if (await tell($, text, agentId).catch(() => false)) return
	if (before === undefined) live.sent.delete(conversation)
	else live.sent.set(conversation, before)
}

/** Call this when a conversation may have lost its section, so that the section follows again. */
export function forgetSection(agentId?: string): void {
	live.sent.delete(conversationOf(agentId))
}

function conversationOf(agentId?: string): string {
	return agentId === undefined ? live.session : `${live.session}/${agentId}`
}

/** Brings badge and selector in line with the last answer. */
export async function redraw($: EngineInterface): Promise<void> {
	$.ui.invalidate('ui.render')
	if (takesNoChat()) return openSelector($)
	await $.ui.close({ id: SELECTOR })
	await giveInputBack($)
}

/** Asks how things stand, and says so when the harness found something it cannot interpret. */
export async function look($: EngineInterface): Promise<void> {
	const reply = await ask($, { kind: 'look' })
	if (reply.message !== null) await announceToBoth($, reply.message)
	await redraw($)
}

export async function openSelector($: EngineInterface): Promise<void> {
	await $.ui.open({ id: SELECTOR, title: 'Workflow', focus: true, closeOnEscape: true, rows: 6 })
}

/**
 * Clears the prompt box, because Claude Code gives a pane the keyboard only over an empty one. A command is
 * swallowed. Any other text comes back after `S7`: the key had left it there.
 */
export async function swallowInput($: EngineInterface): Promise<void> {
	const { shellMode } = live
	const { text } = await $.prompt.read()
	if (text !== '' && !shellMode && !text.startsWith('/')) live.kept = text
	live.draft = ''
	await $.prompt.fill({ text: '' })
	await openSelector($)
}

async function giveInputBack($: EngineInterface): Promise<void> {
	const { kept } = live
	if (kept === '' || (await $.prompt.read()).text !== '') return
	live.kept = ''
	const { isFilled } = await $.prompt.fill({ text: kept })
	if (!isFilled) live.kept = kept
}

/**
 * For somebody who types where only a choice counts. The selector comes back without the keyboard: with it,
 * the selector would take the Enter that ends their text for a choice.
 */
export async function pointToSelector($: EngineInterface): Promise<void> {
	$.ui.toast('S7 takes a choice, not text. Enter moves to the selector.', { place: 'bar', key: 'selector' })
	await $.ui.open({ id: SELECTOR, title: 'Workflow', closeOnEscape: true, rows: 6 })
}

/** What a human event leaves to show, beside its transition message. */
export async function showRest($: EngineInterface, reply: Reply): Promise<void> {
	await showNotices($, reply.notices)
	await redraw($)
	if (reply.travel !== null) travel($, reply.travel)
	if (reply.report !== null) await $.ui.open({ id: REPORT, title: 'Workflow', focus: true, closeOnEscape: true, rows: 30 })
}

/** Claude Code refuses to switch the session while a command of the mod still runs, so this waits for its end. */
function travel($: EngineInterface, id: string): void {
	$.clock.after(300, () => {
		void (async () => {
			let trouble: string | undefined
			try {
				trouble = (await $.session.load({ id })).skip
			} catch (error) {
				trouble = String(error)
			}
			if (trouble === undefined) {
				// What the mod knows is about the session before, and it does not hear its own switch.
				live.view = null
				return look($).catch(() => undefined)
			}
			live.arrival = null
			notify($, `The session did not change: ${trouble}`)
		})()
	})
}
