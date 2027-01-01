/** SPEC: workflow.md, Transitions and Gates. The transition table, row for row. */

import { ACTIVE, type State } from "./states.ts";

export const TRANSITION_EVENTS = [
	"human: proceed",
	"human: quick pass",
	"human: done reflecting",
	"human: abandon",
	"agent: plan ready",
	"agent: plan stuck",
	"agent: plan wrong",
	"agent: work done",
] as const;
export type TransitionEvent = (typeof TRANSITION_EVENTS)[number];

export type Gate = "alignment" | "plan" | "build" | "quick start" | "quick build";
export type Action = "start iteration" | "reset context" | "complete iteration" | "abandon iteration";

export interface Row {
	from: State | "Active";
	event: TransitionEvent;
	gate: Gate | null;
	to: State;
	action: Action | null;
}

function row(
	from: Row["from"],
	event: TransitionEvent,
	gate: Gate | null,
	to: State,
	action: Action | null,
): Row {
	return { from, event, gate, to, action };
}

export const TRANSITION_TABLE: readonly Row[] = [
	row("S1", "human: proceed", "alignment", "S2", "start iteration"),
	row("S1", "human: quick pass", null, "S5", null),
	row("S2", "human: proceed", null, "S3", null),
	row("S3", "agent: plan ready", "plan", "S4", "reset context"),
	row("S3", "agent: plan stuck", null, "S2", null),
	row("S4", "agent: work done", "build", "S6", null),
	row("S4", "agent: plan wrong", null, "S3", null),
	row("S5", "human: proceed", "quick start", "S4Q", null),
	row("S4Q", "agent: work done", "quick build", "S6", null),
	row("S6", "human: proceed", null, "S7", "complete iteration"),
	row("S6", "human: quick pass", null, "S5", null),
	row("S7", "human: done reflecting", null, "S1", null),
	row("Active", "human: abandon", null, "S1", "abandon iteration"),
];

/** The rows that apply in a state, those of the superstate included. */
export function rowsFrom(state: State): Row[] {
	return TRANSITION_TABLE.filter(
		(candidate) => candidate.from === state || (candidate.from === "Active" && ACTIVE.includes(state)),
	);
}

export function findRow(state: State, event: TransitionEvent): Row | null {
	return rowsFrom(state).find((candidate) => candidate.event === event) ?? null;
}

export const NOT_BLOCKED = "The session MUST NOT be a blocked session.";
export const NO_BACKGROUND_WORK = "The session MUST NOT have running background work.";

/** What a guard can look at. */
export interface GuardView {
	blocked: boolean;
	/** Whether a command or a subagent runs for the agent beside the turn. */
	backgroundWork: boolean;
}

/**
 * The `MUST` criteria of each gate. A gate without one here has only criteria the agent checks.
 * Returns the criterion that fails. The quick build gate takes over the criteria of the build gate.
 */
const GUARDS: Partial<Record<Gate, (view: GuardView) => string | null>> = {
	alignment: (view) => (view.blocked ? NOT_BLOCKED : null),
	build: (view) => (view.backgroundWork ? NO_BACKGROUND_WORK : null),
	"quick build": (view) => (view.backgroundWork ? NO_BACKGROUND_WORK : null),
};

export function failedCriterion(gate: Gate | null, view: GuardView): string | null {
	return gate ? (GUARDS[gate]?.(view) ?? null) : null;
}

/** Who fires an event: the word before the colon. */
export function actorOf(event: string): "human" | "agent" | "harness" {
	return event.split(":")[0] as "human" | "agent" | "harness";
}
