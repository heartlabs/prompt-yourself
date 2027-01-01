/**
 * What the mod remembers while Claude Code runs. A restart starts it anew, which is what ends repair mode
 * and `/workflow disable`. Nothing here is stored.
 */

import type { Memory, Notice, View } from './protocol'

export const live = {
	/** The session runs in a terminal, so the workflow governs it. */
	governs: false,
	/** The human turned the workflow off. */
	off: false,
	/** Sessions in repair mode, with the cause. */
	repair: new Map<string, string>(),
	arrival: null as Memory['arrival'],

	/** The session the last answer was about, and how it stood. */
	session: '',
	view: null as View | null,
	/** What the harness tells the human alone, for as long as it shows. */
	notices: [] as readonly Notice[],
	/** The state section each conversation has been sent last, by session, and by session and agent for a subagent. */
	sent: new Map<string, string>(),
	/** When the stored open iterations last changed, as far as the mod has seen. */
	stamps: '',

	turnRuns: false,
	/** A prompt of the mod is on its way and still waits for its turn. */
	sending: false,
	/** The `/proceed` commands, one after the other: a second key press finds what the first has left. */
	proceeding: Promise.resolve() as Promise<unknown>,
	compacting: false,
	/** The sessions whose model context is due for a reset, with the text that takes its place. */
	resets: new Map<string, string>(),
	/** The same text once the conversation is gone, until the agent has been sent it. */
	plans: new Map<string, string>(),
	/** The transition message of each session whose next turn the mod starts, because the last one ended for a reset. */
	restarts: new Map<string, string>(),
	/** Commands and monitors that run beside the turn, by task id. */
	tasks: new Set<string>(),

	/** What the prompt box holds, for the `S7` rule on typed input. */
	draft: '',
	/** The text `S7` has taken out of the prompt box, until chat is possible again. */
	kept: '',
	shellMode: false,

	/** The questions to the helper, one after the other. */
	queue: Promise.resolve() as Promise<unknown>,
}

/** Whether the workflow has a say at all. Reads memory alone, so it also answers when the helper cannot run. */
export function isOn(): boolean {
	return live.governs && !live.off
}

/** Whether the plugin itself refuses nothing: while off, and in repair mode. */
export function standsBack(): boolean {
	return !isOn() || live.repair.has(live.session)
}

/** `S7` takes a decision, not a message. */
export function takesNoChat(): boolean {
	return isOn() && !live.repair.has(live.session) && live.view?.chat === false
}
