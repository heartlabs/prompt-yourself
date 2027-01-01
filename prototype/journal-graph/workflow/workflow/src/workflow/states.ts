/**
 * SPEC: workflow.md, States. One row per state: everything the harness enforces there.
 *
 * What the agent reads about a state is not here: the rule texts are copied from the spec into
 * `harness/spec-text.generated.ts`.
 */

export const STATES = ["S1", "S2", "S3", "S4", "S5", "S4Q", "S6", "S7"] as const;
export type State = (typeof STATES)[number];

/** A new session starts here in both scopes. */
export const FIRST_STATE: State = "S1";

/** The superstate a row of the transition table may start from. */
export const ACTIVE: readonly State[] = ["S2", "S3", "S4", "S5", "S4Q", "S6"];

export interface StateDefinition {
	name: string;
	/** The files the agent may modify: none, the specs, the plan, or any. */
	files: "none" | "specs" | "plan" | "any";
	/** Whether a typed message reaches the agent. */
	chat: boolean;
	/** Whether the agent may act at all. */
	agentActs: boolean;
	/** Whether the session owns an open iteration here: always, never, or either. */
	iteration: "always" | "never" | "either";
}

export const STATE_TABLE: Record<State, StateDefinition> = {
	S1: { name: "ALIGN", files: "none", chat: true, agentActs: true, iteration: "never" },
	S2: { name: "SPEC", files: "specs", chat: true, agentActs: true, iteration: "always" },
	S3: { name: "PLAN", files: "plan", chat: true, agentActs: true, iteration: "always" },
	S4: { name: "IMPLEMENT", files: "any", chat: true, agentActs: true, iteration: "always" },
	S5: { name: "QUICK", files: "none", chat: true, agentActs: true, iteration: "either" },
	S4Q: { name: "QUICK BUILD", files: "any", chat: true, agentActs: true, iteration: "either" },
	S6: { name: "TEST", files: "none", chat: true, agentActs: true, iteration: "either" },
	S7: { name: "NOTES", files: "none", chat: false, agentActs: false, iteration: "never" },
};

export function isState(value: unknown): value is State {
	return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

/** `S1 (ALIGN)` */
export function stateLabel(state: State): string {
	return `${state} (${STATE_TABLE[state].name})`;
}
