/**
 * SPEC: harness.md, A focused model context. The reset of the model context. Claude Code changes a
 * conversation only between two turns, so the agent's turn ends, `/compact` runs, and a new turn starts.
 *
 * `$.session.compact()` would not do: a mod's own hook does not hear the mod's own call, and Claude Code
 * would write a summary. A compaction that the command makes reaches the hook.
 */

import type { EngineInterface } from 'claude-code'
import { reasonOf } from './helper'
import { isOn, live } from './live'
import { submitAs } from './send'
import { announceToBoth, notify, redraw, tell } from './show'

/** Claude Code runs no command from inside a hook that the turn waits on. */
const AFTER_TURN_MS = 50

export const END_TURN = 'The harness now takes the conversation out of your context and puts the plan there. End your turn at once, without another tool call: the harness starts the next turn.'

/**
 * The conversation after a compaction, when the session is due for a reset; null otherwise. Claude Code
 * takes no empty list, and no request carries an empty message of the agent. The text that belongs here
 * would become a message of the human, so `sendPlan` sends it as a row of the mod's own.
 */
export function takeReset(session: string): { role: 'assistant'; text: ''; toolUses: [] }[] | null {
	const text = live.resets.get(session)
	if (text === undefined) return null
	live.resets.delete(session)
	live.plans.set(session, text)
	return [{ role: 'assistant', text: '', toolUses: [] }]
}

/** Puts the text in the place of the conversation that a reset has taken away. Returns why that failed, or null. */
export async function sendPlan($: EngineInterface, session: string): Promise<string | null> {
	const text = live.plans.get(session)
	if (text === undefined) return null
	try {
		if (!(await tell($, text))) return 'the plan could not be put into the model context: Claude Code refused it'
	} catch (error) {
		return `the plan could not be put into the model context: ${reasonOf(error)}`
	}
	live.plans.delete(session)
	return null
}

/** The end of a second turn finds the reset of the first at work. */
let working = false

/** After every turn of the agent. The human's interrupt keeps the next turn from starting, not the reset. */
export function afterTurn($: EngineInterface, interrupted: boolean): void {
	if (live.restarts.size > 0) $.clock.after(AFTER_TURN_MS, () => void reset($, interrupted).catch((error) => notify($, `The workflow does not work: ${reasonOf(error)}`)))
}

async function reset($: EngineInterface, interrupted: boolean): Promise<void> {
	const session = await $.session.id()
	const message = live.restarts.get(session)
	if (message === undefined || working) return
	if (!isOn()) return forget(session)
	working = true
	const failure = (live.resets.has(session) ? await compact($, session) : null) ?? (await sendPlan($, session))
	working = false
	forget(session)
	if (failure !== null) {
		live.repair.set(session, failure)
		await announceToBoth($, `Workflow: now in REPAIR mode, both scopes stand still. Cause: ${failure}. Agree with the human on the repair before modifying anything; do not work on the project. A restart ends repair mode.`)
		return redraw($)
	}
	// In repair mode the workflow stands still, so nothing sends the agent on.
	if (interrupted || live.repair.has(session)) return
	await submitAs($, false, { text: `${message}\n\nGo on as the plan says.` }, (reason) => notify($, `The agent's turn did not start, so type a message: ${reason}`))
}

function forget(session: string): void {
	for (const due of [live.restarts, live.resets, live.plans]) due.delete(session)
}

/** Why the reset failed; null when the text has taken the place of the conversation. */
async function compact($: EngineInterface, session: string): Promise<string | null> {
	live.compacting = true
	try {
		await $.command.run({ command: 'compact' })
	} catch (error) {
		return `the model context could not be reset: ${reasonOf(error)}`
	} finally {
		live.compacting = false
	}
	return live.resets.has(session) ? 'the model context could not be reset: Claude Code compacted without asking the workflow' : null
}
