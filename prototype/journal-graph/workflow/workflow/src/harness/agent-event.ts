/**
 * SPEC: harness.md, Event input. The answer to a call of `workflow_advance`: the agent names a state,
 * and the harness finds the event.
 */

import { isState } from "../workflow/states.ts";
import type { Harness } from "./harness.ts";
import { ADVANCE } from "./triggers.ts";

const OTHERWISE = "If none of this fits, stop and report to the human.";

export interface Advanced {
	/** What the agent reads as the tool's answer. */
	text: string;
	isError: boolean;
	/** The transition message to announce; null when nothing changed. Set as well when the event led to repair mode. */
	message: string | null;
	/** What takes the place of the conversation, when the event resets the model context. */
	reset: string | null;
}

/** Fires the agent event a destination stands for. `harness` is null while the workflow is off. */
export function advance(harness: Harness | null, state: string): Advanced {
	const failed = (text: string, message: string | null = null): Advanced => ({ text, isError: true, message, reset: null });
	if (!harness) return failed("The workflow is off. Nothing changed.");
	const event = isState(state) ? ADVANCE[state] : undefined;
	if (!event) {
		const known = Object.entries(ADVANCE).map(([to, name]) => `${to} (\`${name}\`)`);
		return failed(
			`Nothing changed: no agent event leads to "${state}". The agent can go to ${known.join(", ")}, each from its own state. ${harness.exits()} ${OTHERWISE}`,
		);
	}
	const outcome = harness.fire(event);
	if (outcome.kind === "travel") return failed("Nothing changed.");
	if (outcome.kind === "unchanged") {
		return failed(`Nothing changed: \`${event}\` was refused. ${outcome.reason} ${outcome.next} ${OTHERWISE}`);
	}
	if (outcome.kind === "accepted") return { text: outcome.message, isError: false, message: outcome.message, reset: outcome.reset ?? null };
	return failed(
		`Nothing changed: \`${event}\` failed because ${outcome.cause}. The session is in repair mode now. Tell the human what happened and agree on the repair.`,
		outcome.message,
	);
}
