/** SPEC: workflow.md, Iterations and Scopes; harness.md, Persistence. What one session holds. */

import type { OpenIteration } from "../artifacts/stored-iteration.ts";
import { FIRST_SCOPE, SCOPES, type Scope } from "../workflow/scopes.ts";
import { FIRST_STATE, STATE_TABLE, type State } from "../workflow/states.ts";

/** The session's place in one scope: always exactly one state, and the iteration it owns there. */
export interface Place {
	state: State;
	iteration: number | null;
}

export interface SessionState {
	current: Scope;
	places: Record<Scope, Place>;
}

export function newSession(): SessionState {
	return {
		current: FIRST_SCOPE,
		places: {
			project: { state: FIRST_STATE, iteration: null },
			workflow: { state: FIRST_STATE, iteration: null },
		},
	};
}

/** While another session owns the scope's open iteration, a session in `S1` is a blocked session. */
export function isBlocked(place: Place, open: OpenIteration | null, sessionId: string): boolean {
	return place.state === "S1" && open !== null && open.sessionId !== sessionId;
}

/**
 * Whether the session's place and the scope's open iteration fit together. Returns what does not
 * fit: a condition the harness cannot interpret, so a case for repair mode.
 */
export function misfit(scope: Scope, place: Place, open: OpenIteration | null, sessionId: string): string | null {
	const rule = STATE_TABLE[place.state].iteration;
	if (place.iteration === null && rule === "always") {
		return `this session is in ${place.state} of the ${scope} scope without an iteration`;
	}
	if (place.iteration !== null && rule === "never") {
		return `this session is in ${place.state} of the ${scope} scope but holds iteration ${place.iteration}`;
	}
	const own = open?.sessionId === sessionId ? open : null;
	if (place.iteration !== null && own?.id !== place.iteration) {
		const found = open
			? `the open iteration is ${open.id}, owned by ${own ? "this session" : `session ${open.sessionId}`}`
			: "no iteration is open";
		return `this session works on iteration ${place.iteration} of the ${scope} scope, but ${found}`;
	}
	if (place.iteration === null && own) {
		return `this session owns the open iteration ${own.id} of the ${scope} scope but is in ${place.state} without it`;
	}
	return null;
}

export function eachScope<T>(value: (scope: Scope) => T): Record<Scope, T> {
	return Object.fromEntries(SCOPES.map((scope) => [scope, value(scope)])) as Record<Scope, T>;
}

/** Whether two records describe the same scope, states and iterations. */
export function sameState(one: SessionState, other: SessionState): boolean {
	return (
		one.current === other.current &&
		SCOPES.every(
			(scope) =>
				one.places[scope].state === other.places[scope].state &&
				one.places[scope].iteration === other.places[scope].iteration,
		)
	);
}
