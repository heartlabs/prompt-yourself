/**
 * The workflow state machine — pure data and decisions, no pi imports.
 *
 * SPEC: ../../README.md (the README wins over this file)
 * This module must stay testable without a terminal: everything here is
 * `(state, input) -> outcome`.
 *
 * Every per-state fact lives in one table, `STATE_TABLE`. The functions below
 * (`resolve`, `resolveAdvance`, `policy`, `canOwnIteration`, `endsIteration`,
 * `chatEffect`, `handoverFor`, `label`, `validCommands`, `advanceTargets`, …)
 * read it, so a state's behaviour is one row, never a set of parallel switches
 * that can drift apart.
 */

import { type Scope, DEFAULT_SCOPE, scopeMarker } from "./scope.ts";

export const STATES = ["IDLE", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"] as const;
export type State = (typeof STATES)[number];

export function isState(value: unknown): value is State {
	return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

export type EditScope = "none" | "specs" | "plan" | "workflow" | "any";
export type ShellAccess = "free" | "gated";

export interface Policy {
	edit: EditScope;
	shell: ShellAccess;
	/** Whether the agent may call `workflow_advance`. */
	advance: boolean;
}

export type ChatEffect =
	/** The message starts the next round: `IDLE` → `S1`. */
	| "start"
	/** The message takes the artifact back: `S2`–`S4` → `S1`. */
	| "takeover"
	/** The message must never reach the agent (`S7`). */
	| "swallow"
	/** The message is ordinary conversation. */
	| "chat";

export type LabelColor = "muted" | "accent" | "success" | "warning" | "error";

/** One edge the agent may take on its own, and the reason it would take it. */
export interface AdvanceEdge {
	to: State;
	when: string;
}

/** What `/proceed` with no argument does in a state. */
type Proceed =
	| { kind: "move" | "start-iteration"; to: State; handover?: string }
	| { kind: "selector" };

/**
 * One row per state. Everything the machine knows about a state is here:
 *
 * - `iteration` — what the state means for an open iteration:
 *     * `"none"`: can never own one, and entering the state ends it (`IDLE`, `S7`).
 *     * `"optional"`: may own one, but the state alone proves nothing.
 *     * `"proven"`: the state alone proves an iteration, so a missing record is re-created.
 * - `quickPass` — a pass without an iteration may be live here (`S4`–`S6`).
 * - `blockable` — a session here can be blocked waiting to start an iteration (`S1`).
 * - `proceed` / `quick` / `abort` — what `/proceed`, `/proceed q`, `/proceed n` do.
 * - `advance` — agent-owned exits (`workflow_advance`).
 * - `handover` on a `proceed` edge — the one-line notice that starts a turn for the agent.
 */
interface StateDef {
	/** Badge word; absent for `IDLE`. */
	word?: string;
	color: LabelColor;
	iteration: "none" | "optional" | "proven";
	quickPass: boolean;
	blockable: boolean;
	policy: Policy;
	chat: ChatEffect;
	proceed?: Proceed;
	/** `/proceed q` target, where the short-circuit applies. */
	quick?: State;
	/** Whether `/proceed n` (abandon the current pass) is valid here. */
	abort: boolean;
	advance?: { forward: State; edges: readonly AdvanceEdge[] };
}

export const ADVANCE_TOOL = "workflow_advance";

const HANDOVER_SWITCH_TO_S1 = (scope: Scope): string =>
	`Switched to the ${scope} scope and started S1 (ALIGNING). Ask what should change there; nothing is written until the human approves a spec.`;

const STATE_TABLE: Record<State, StateDef> = {
	IDLE: {
		iteration: "none",
		color: "muted",
		quickPass: false,
		blockable: false,
		policy: { edit: "none", shell: "gated", advance: false },
		chat: "start",
		proceed: { kind: "move", to: "S1" },
		quick: "S5",
		abort: false,
	},
	S1: {
		word: "ALIGN",
		color: "accent",
		iteration: "optional",
		quickPass: false,
		blockable: true,
		policy: { edit: "none", shell: "gated", advance: false },
		chat: "chat",
		proceed: {
			kind: "start-iteration",
			to: "S2",
			handover: "Workflow moved to S2 (SPEC). Write the spec from what was agreed in S1, then stop.",
		},
		abort: true,
	},
	S2: {
		word: "SPEC",
		color: "accent",
		iteration: "proven",
		quickPass: false,
		blockable: false,
		policy: { edit: "specs", shell: "gated", advance: false },
		chat: "takeover",
		proceed: {
			kind: "move",
			to: "S3",
			handover: `Workflow moved to S3 (PLAN). Write the plan, verify it, then call ${ADVANCE_TOOL}({ state: "S4" }).`,
		},
		abort: true,
	},
	S3: {
		word: "PLAN",
		color: "accent",
		iteration: "proven",
		quickPass: false,
		blockable: false,
		policy: { edit: "plan", shell: "gated", advance: true },
		chat: "takeover",
		abort: true,
		advance: {
			forward: "S4",
			edges: [
				{ to: "S1", when: "something is unclear or out of spec" },
				{ to: "S4", when: "the plan is unambiguous" },
			],
		},
	},
	S4: {
		word: "IMPLEMENT",
		color: "success",
		iteration: "optional",
		quickPass: true,
		blockable: false,
		policy: { edit: "any", shell: "free", advance: true },
		chat: "takeover",
		abort: true,
		advance: {
			forward: "S6",
			edges: [
				{ to: "S3", when: "you cannot follow the plan" },
				{ to: "S6", when: "the work is done and the tests pass" },
			],
		},
	},
	S5: {
		word: "QUICK",
		color: "accent",
		iteration: "optional",
		quickPass: true,
		blockable: false,
		policy: { edit: "none", shell: "gated", advance: false },
		chat: "chat",
		proceed: {
			kind: "move",
			to: "S4",
			handover: "Workflow moved to S4 (IMPLEMENT). Implement the change agreed in S5.",
		},
		abort: true,
	},
	S6: {
		word: "TEST",
		color: "warning",
		iteration: "optional",
		quickPass: true,
		blockable: false,
		policy: { edit: "none", shell: "gated", advance: false },
		chat: "chat",
		proceed: { kind: "move", to: "S7" },
		quick: "S5",
		abort: true,
	},
	S7: {
		word: "NOTES",
		color: "muted",
		iteration: "none",
		quickPass: false,
		blockable: false,
		policy: { edit: "none", shell: "gated", advance: false },
		chat: "swallow",
		proceed: { kind: "selector" },
		abort: false,
	},
	S8: {
		word: "REPAIR",
		// S8 is repair mode only: no `proceed`, no `advance`, and it can hold no iteration —
		// repair leaves the recorded state untouched, so a record naming S8 is impossible.
		iteration: "none",
		color: "error",
		quickPass: false,
		blockable: false,
		policy: { edit: "workflow", shell: "free", advance: false },
		chat: "chat",
		abort: false,
	},
};

function statesWhere(pred: (def: StateDef) => boolean): State[] {
	return STATES.filter((state) => pred(STATE_TABLE[state]));
}

/**
 * States in which the state alone proves an iteration: `S3` is only reachable with
 * one (a pass without an iteration may not take `S4` → `S3`), and `S2` only from
 * `S1`. A missing iteration record here is re-created.
 */
export const ITERATION_STATES: readonly State[] = statesWhere((def) => def.iteration === "proven");

/**
 * States a quick pass can be in: a session here with no iteration record is one, so
 * an absent record is not a bug. `S2`/`S3` prove the opposite; `S1` and `S8` can own
 * an iteration but prove nothing either way.
 */
export const QUICK_PASS_STATES: readonly State[] = statesWhere((def) => def.quickPass);

/** States where a blocked session waits: it can never start an iteration while another session owns one. */
export const BLOCKABLE_STATES: readonly State[] = statesWhere((def) => def.blockable);

/** The only state a session may be in while the plugin is in repair mode. */
export const REPAIR_STATE: State = "S8";

/** Whether a session may still own an open iteration while in `state`. */
export function canOwnIteration(state: State): boolean {
	return STATE_TABLE[state].iteration !== "none";
}

/** The two states that end an open iteration. Everything else keeps the iteration open. */
export function endsIteration(state: State): boolean {
	return STATE_TABLE[state].iteration === "none";
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export const COMMAND_ARGS = ["", "q", "n", "s"] as const;
export type CommandArg = (typeof COMMAND_ARGS)[number];

export type Outcome =
	/** Plain state change. */
	| { kind: "move"; to: State }
	/** Starting an iteration: the iteration record is written (`S1` → `S2`). */
	| { kind: "start-iteration"; to: State }
	/** `/proceed n`: abandon the current pass and go back to `S1`. */
	| { kind: "abort"; to: State }
	/** `/proceed s`: the caller resolves switch / warning / error against the iteration record. */
	| { kind: "switch" }
	/** Open the `S7` selector. */
	| { kind: "selector" }
	/** Rejected. Never changes the state. */
	| { kind: "error"; message: string };

export function parseCommandArg(raw: string): CommandArg | null {
	const arg = raw.trim();
	if (arg === "" || arg === "q" || arg === "n" || arg === "s") return arg;
	return null;
}

/** Whether this state is left by the agent's own gate, not by a human `/proceed`. */
export function agentOwnsExit(state: State): boolean {
	return STATE_TABLE[state].advance !== undefined;
}

export function resolve(state: State, arg: CommandArg): Outcome {
	const def = STATE_TABLE[state];
	switch (arg) {
		case "": {
			if (!def.proceed) {
				return {
					kind: "error",
					message: `${state} has no forward step — ${agentOwnsExit(state) ? "only the agent leaves this state" : "there is no human gate here"}.`,
				};
			}
			if (def.proceed.kind === "selector") return { kind: "selector" };
			return { kind: def.proceed.kind, to: def.proceed.to };
		}
		case "q": {
			if (def.quick) return { kind: "move", to: def.quick };
			return {
				kind: "error",
				message:
					state === "S5"
						? "Already in a quick pass."
						: "/proceed q is only valid in IDLE (short circuit) and S6 (bug or cosmetic issue).",
			};
		}
		case "n": {
			if (def.abort) return { kind: "abort", to: "S1" };
			return {
				kind: "error",
				message:
					state === "IDLE"
						? "There is nothing to abandon — /proceed is already the way out."
						: "/proceed n (abandon the current pass) is only valid in S1–S6.",
			};
		}
		case "s":
			return { kind: "switch" };
	}
}

/** Human-readable summary of the commands valid in `state`, for errors and prompts. */
export function validCommands(state: State, opts: { iterationOpen: boolean }): string {
	const parts: string[] = [];
	for (const arg of COMMAND_ARGS) {
		if (arg === "s") {
			parts.push("/proceed s (switch to the session that owns the iteration)");
			continue;
		}
		const outcome = resolve(state, arg);
		if (outcome.kind === "error") continue;
		// Abandoning needs a pass to abandon: `S1` only offers it while an iteration is open.
		if (outcome.kind === "abort" && state === "S1" && !opts.iterationOpen) continue;
		const label = arg === "" ? "/proceed" : `/proceed ${arg}`;
		let target: string;
		if (outcome.kind === "selector") target = "reopen the selector";
		else if (outcome.kind === "switch") target = "switch session";
		else if (outcome.kind === "abort") target = "abandon the current pass";
		else target = outcome.to;
		parts.push(`${label} → ${target}`);
	}
	return parts.length > 0 ? parts.join(", ") : "no commands";
}

// ---------------------------------------------------------------------------
// Chat input
// ---------------------------------------------------------------------------

export function chatEffect(state: State): ChatEffect {
	return STATE_TABLE[state].chat;
}

// ---------------------------------------------------------------------------
// Handover
// ---------------------------------------------------------------------------

/**
 * A command never reaches the model, so a human gate that hands the baton to the
 * agent would leave it idle in the new state — and in `S2`–`S4` the only way to
 * give it a turn is a message, which is a takeover back to `S1`. These
 * transitions therefore start a turn with a one-line notice.
 *
 * Agent-owned moves (`S3` → `S4`, `S4` → `S6`) return `null`: they already happen
 * inside a turn, and a second one would duplicate the work.
 */
export function handoverFor(from: State, to: State): string | null {
	const def = STATE_TABLE[from];
	if (def.proceed && def.proceed.kind !== "selector" && def.proceed.to === to) {
		return def.proceed.handover ?? null;
	}
	return null;
}

/**
 * A scope switch never moves the state machine, so it has no edge to hand over: the
 * agent was simply not in this scope, and in `S2`–`S4` nothing is running in it. One
 * message gives it the turn back and says the work on disk is unchanged. States
 * where the agent does not act get nothing.
 */
export function switchHandover(scope: Scope, state: State): string | null {
	switch (state) {
		case "S1":
			return HANDOVER_SWITCH_TO_S1(scope);
		case "S2":
			return `Switched to the ${scope} scope, still in S2 (SPEC). The spec on disk is unchanged; continue it, or report where you stopped.`;
		case "S3":
			return `Switched to the ${scope} scope, still in S3 (PLAN). The plan on disk is unchanged; continue it, or report where you stopped.`;
		case "S4":
			return `Switched to the ${scope} scope, still in S4 (IMPLEMENT). The work on disk is unchanged; continue it, or report where you stopped.`;
		default:
			return null;
	}
}

// ---------------------------------------------------------------------------
// Agent-owned gates
// ---------------------------------------------------------------------------

/** What the runtime knows about the iteration, for edges that depend on it. */
export interface AdvanceContext {
	/** False when this session holds no iteration: no plan, no spec, a quick pass. */
	iterationOpen: boolean;
}

function advanceStates(): State[] {
	return statesWhere((def) => def.advance !== undefined);
}

export function advanceEdges(state: State, opts: AdvanceContext): readonly AdvanceEdge[] {
	const edges = STATE_TABLE[state].advance?.edges ?? [];
	// `S4` → `S3` revises a plan. A session without an iteration has none, and a plan
	// without an approved spec is exactly what this workflow forbids, so the edge is
	// refused there.
	if (state === "S4" && !opts.iterationOpen) return edges.filter((edge) => edge.to !== "S3");
	return edges;
}

/** Human-readable list of the targets available from `state`, for prompts and errors. */
export function advanceTargets(state: State, opts: AdvanceContext): string {
	return advanceEdges(state, opts)
		.map((edge) => `${edge.to} (${edge.when})`)
		.join(", ");
}

export type AdvanceOutcome = { kind: "move"; to: State } | { kind: "error"; message: string };

/**
 * Which move `workflow_advance` makes. No target means the forward edge, so the
 * tool still works without arguments; an unknown target is an error, never a jump
 * through a gate that does not exist in this state.
 */
export function resolveAdvance(
	state: State,
	requested: unknown,
	opts: AdvanceContext,
): AdvanceOutcome {
	const edges = advanceEdges(state, opts);
	if (edges.length === 0) {
		return {
			kind: "error",
			message: `${ADVANCE_TOOL} is not available in ${state}: only ${advanceStates().join(" and ")} have agent-owned exits.`,
		};
	}

	const target = typeof requested === "string" ? requested.trim().toUpperCase() : undefined;
	if (state === "S4" && target === "S3" && !opts.iterationOpen) {
		return {
			kind: "error",
			message: `This session holds no iteration, so there is no plan to revise and no approved spec: ${ADVANCE_TOOL}({ state: "S3" }) is not available. Say the change needs a full iteration and stop; the human decides with /proceed n.`,
		};
	}
	if (target === undefined || target === "") {
		const forward = STATE_TABLE[state].advance?.forward;
		if (forward) return { kind: "move", to: forward };
	}

	const edge = edges.find((candidate) => candidate.to === target);
	if (edge) return { kind: "move", to: edge.to };

	return {
		kind: "error",
		message:
			requested === undefined
				? `${ADVANCE_TOOL} from ${state} needs a target. Allowed: ${advanceTargets(state, opts)}.`
				: `${ADVANCE_TOOL} cannot move ${state} to "${String(requested)}". Allowed: ${advanceTargets(state, opts)}. Nothing changed.`,
	};
}

/**
 * The `workflow_advance` tool's description and parameter docs, generated from the
 * advance edges so they can never drift from the table.
 */
export function advanceToolDocs(): { description: string; parameterDescription: string; promptSnippet: string } {
	const states = advanceStates();
	const rows = states.map((state) => {
		const def = STATE_TABLE[state];
		const edges = def.advance!.edges
			.map((edge) => `${edge.to} (${STATE_TABLE[edge.to].word ?? edge.to}) when ${edge.when}`)
			.join(", or ");
		return `From ${state} (${def.word ?? state}): ${edges}; the forward step is ${def.advance!.forward}.`;
	});
	return {
		description: [
			`Leave the current workflow state through an agent-owned gate, naming the target state. ` +
				`Only available in ${states.join(" and ")}; omitting the target takes the forward step.`,
			...rows,
			"Without an iteration of this session there is no plan and no approved spec, so S4 → S3 is refused there.",
		].join(" "),
		parameterDescription: `${states
			.map((state) => {
				const def = STATE_TABLE[state];
				return `From ${state}: ${def.advance!.edges.map((edge) => edge.to).join(" or ")}`;
			})
			.join("; ")}. Omit for the forward step.`,
		promptSnippet: `Leave ${states.join(" or ")} when its exit condition is met, naming the target state.`,
	};
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export function policy(state: State): Policy {
	return STATE_TABLE[state].policy;
}

export const EDIT_TOOLS: readonly string[] = ["edit", "write"];
export const SHELL_TOOLS: readonly string[] = ["bash"];
/**
 * pi's read-only discovery tools. They cannot write, so they are never a permission: a
 * state that may read may also look around. They stand in for the shell exactly where it
 * is gated away — with `bash` present they are redundant, which is why pi leaves them off.
 */
export const READ_TOOLS: readonly string[] = ["grep", "find", "ls"];
export const GATED_SHELL_TOOL = "bash_approved";
export const STATE_TOOL = "workflow_state";

// ---------------------------------------------------------------------------
// Label
// ---------------------------------------------------------------------------

/**
 * One word next to the state number, so the badge is readable without knowing the
 * numbering. `S8` is always `(REPAIR)`: it has no other meaning. The workflow scope
 * adds its own word, because the marker's job is to stop you editing the wrong tree;
 * the project scope is unmarked.
 *
 * `quickPass` marks a session that holds no iteration record: a pass with no plan and
 * no approved spec behind it. Only the states where such a pass can be live
 * (`S4`–`S6`) show the marker — elsewhere having no iteration is the normal state of
 * affairs and the marker would be noise.
 */
export function label(
	state: State,
	opts: { repair: boolean; quickPass?: boolean; scope?: Scope },
): string {
	if (opts.repair) return `${REPAIR_STATE} (REPAIR)`;
	const parts: string[] = [];
	const word = STATE_TABLE[state].word;
	if (word) parts.push(word);
	const marker = scopeMarker(opts.scope ?? DEFAULT_SCOPE);
	if (marker) parts.push(marker);
	if (opts.quickPass === true && STATE_TABLE[state].quickPass) parts.push("NO ITERATION");
	return parts.length > 0 ? `${state} (${parts.join(" · ")})` : state;
}

export function labelColor(state: State, opts: { blocked: boolean; repair: boolean }): LabelColor {
	if (opts.repair || opts.blocked) return "error";
	return STATE_TABLE[state].color;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

export interface PromptContext {
	/** Set when another session owns the open iteration and `state` is blockable. */
	blockedBy: { state: State; sessionId: string } | null;
	repair: boolean;
	/** The scope this prompt is about; `null` only in repair mode, which has none. */
	scope: Scope | null;
	/** The scope's root directory, for the copy. */
	scopeRoot: string;
	/** Directory holding the specs, with a trailing slash. */
	specsDir: string;
	planFile: string;
	/** Where the plugin itself lives — repair and `S8` are always about it. */
	workflowDir: string;
	/** The other scope, so the agent knows a second track exists and is frozen. */
	otherScope: { scope: Scope; state: State; iteration: number | null } | null;
	/** Id of the open iteration, or null during a quick pass and outside iterations. */
	iteration: number | null;
}

interface StateCopy {
	purpose: string;
	may: string;
	mustNot: string;
	guidelines: string[];
}

function copy(state: State, ctx: PromptContext): StateCopy {
	switch (state) {
		case "IDLE":
			return {
				purpose: "No iteration is running.",
				may: "Answer questions and read the repository.",
				mustNot: "Edit any file, run commands, or start work on your own.",
				guidelines: ["Wait for the human. The first message they send starts the next round."],
			};
		case "S1":
			return {
				purpose: "Reach a shared understanding of the intent before anything is written.",
				may: "Ask questions, read the repository, propose options, report status.",
				mustNot: "Edit any file, including the spec. No implementation sketches.",
				guidelines: [
					"Ask, do not guess. Reflect the intent back and name your assumptions out loud.",
					"When you believe the requirement is clear, say so and stop. The human agrees by running /proceed; until then it is not clear.",
				],
			};
		case "S2":
			return {
				purpose: "Write the spec: what should be true, as agreed in S1.",
				may: `Edit .md files directly under ${ctx.specsDir} only. Creating one is fine, deleting is not. Read anything.`,
				mustNot: "Touch any other file. No code, no plan, no implementation details.",
				guidelines: [
					"Write only what was agreed in S1. No new scope, no solution design.",
					"When the spec is written, report and stop. The human approves with /proceed.",
					"Any message from the human here returns to S1; what you wrote stays on disk.",
				],
			};
		case "S3":
			return {
				purpose: "Turn the approved spec into unambiguous, verifiable technical steps.",
				may: `Edit ${ctx.planFile} only. Read anything.`,
				mustNot: "Modify code or the spec.",
				guidelines: [
					"Plan one iteration only; every step concrete and verifiable.",
					`When the plan is unambiguous, call ${ADVANCE_TOOL}({ state: "S4" }): it is not a permission request, it is your own gate.`,
					`If the plan needs more than the spec allows, call ${ADVANCE_TOOL}({ state: "S1" }): that takes the work back to the human yourself and leaves the unfinished plan on disk. The iteration stays open, held by this session.`,
					"Any message from the human here returns to S1; what you wrote stays on disk.",
				],
			};
		case "S4":
			return {
				purpose: "Do exactly the planned work and prove it.",
				may: `Edit the files the plan names under ${ctx.scopeRoot}, run commands and tests freely.`,
				mustNot: "Change the spec, add anything the plan does not contain, skip verification.",
				guidelines: [
					`Follow the plan. If you cannot, call ${ADVANCE_TOOL}({ state: "S3" }) instead of improvising: you go back to planning yourself and the iteration stays with this session. Without an iteration — a pass started at S5 from IDLE — there is no plan and no approved spec, so that target is refused there: say the change needs a full iteration and stop.`,
					`When the work is done and the tests pass, call ${ADVANCE_TOOL}({ state: "S6" }).`,
					"Report what changed, how it was verified, and what was not run.",
					"Without an iteration the change agreed in S5 stands in for the plan and nothing else is in scope; inside one the plan is yours, including a small fix that came back through S6 → S5.",
					"Any message from the human here returns to S1; what you wrote stays on disk.",
				],
			};
		case "S5":
			return {
				purpose: "A short circuit for a small fix that does not change the spec. No spec, no plan.",
				may: "Chat and read the repository.",
				mustNot: "Edit any file, or run a command without approval.",
				guidelines: [
					"Confirm the change is small and agreed before anything is implemented.",
					"If it needs a spec or plan change, say so and hand the decision back.",
					"A quick pass owns no iteration, so another session may be running an iteration while you are here.",
					"Entered from IDLE it is a pass of its own; entered from S6 it keeps the record it came with: inside an iteration it is a small fix, in a quick pass it stays one.",
				],
			};
		case "S6":
			return {
				purpose: "The human tests the result by hand.",
				may: "Answer questions, explain the change, point at where to look, read code.",
				mustNot: "Edit files, fix things proactively, or start new work.",
				guidelines: ["Wait. Do not argue with the verdict."],
			};
		case "S7":
			return {
				purpose: "The human reflects on the iteration.",
				may: "Nothing.",
				mustNot: "Act, edit, or speak unless asked.",
				guidelines: ["Stay out of the way."],
			};
		case "S8":
			return {
				purpose: "Repair the workflow itself — repair mode only.",
				may: `Edit anything under ${ctx.workflowDir}, run any command.`,
				mustNot: "Touch anything else, or expect a normal workflow here.",
				guidelines: [
					"Find the bug, fix it, and say what you changed; the human restarts pi for the fix to take effect.",
					"Nothing moves the state from here: every command and workflow_advance is rejected.",
				],
			};
	}
}

export function statePrompt(state: State, ctx: PromptContext): string {
	if (ctx.repair) {
		return [
			"## Workflow: REPAIR MODE",
			"",
			"The workflow is in repair mode: an inconsistency the plugin cannot explain, or a manual repair request.",
			"This session is locked to S8 and every state command is rejected.",
			"",
			"Do only this: find and fix the bug in the workflow plugin.",
			"The human must restart pi for the fix to take effect.",
			"",
			`- May: edit anything under ${ctx.workflowDir}, run any command.`,
			"- Must not: anything else.",
			"- If it cannot be fixed, the human can run /workflow disable.",
		].join("\n");
	}

	const c = copy(state, ctx);
	const scopeName = ctx.scope === null ? "" : ` · scope ${ctx.scope}`;
	const lines = [
		`## Workflow state: ${state}${ctx.iteration !== null ? ` · iteration ${ctx.iteration}` : ""}${scopeName}${ctx.blockedBy ? " (blocked)" : ""}`,
		"",
	];

	if (ctx.scope !== null) {
		const other = ctx.otherScope;
		lines.push(
			`- Scope: ${ctx.scope} (root ${ctx.scopeRoot}). ` +
				(other
					? `The other scope is ${other.scope}, in ${other.state}${other.iteration !== null ? ` · iteration ${other.iteration}` : ""}; it is frozen until you switch back.`
					: ""),
			"",
		);
	}

	lines.push(c.purpose, "", `- May: ${c.may}`, `- Must not: ${c.mustNot}`);

	if (ctx.blockedBy) {
		lines.push(
			`- Blocked: session ${shortId(ctx.blockedBy.sessionId)} owns the iteration in ${ctx.blockedBy.state}. You cannot start an iteration until that session ends its own (or the human closes it from S6).`,
			"- Say so if the human expects progress. The human can run /proceed s to switch to that session.",
		);
	}

	const shell = policy(state).shell;
	lines.push(
		shell === "free"
			? "- Shell: available."
			: `- Shell: not directly available. Propose a command with ${GATED_SHELL_TOOL}(command, purpose, why_safe); the human approves or denies it.`,
	);

	if (policy(state).advance) {
		lines.push(
			`- ${ADVANCE_TOOL}({ state }) leaves this state when its exit condition is met. Allowed targets: ${advanceTargets(state, { iterationOpen: ctx.iteration !== null })}.`,
		);
	}

	const valid = validCommands(state, { iterationOpen: ctx.iteration !== null });
	if (valid !== "no commands") lines.push(`- Commands the human may use: ${valid}.`);
	lines.push(
		"- If the workflow blocks legitimate work, say so and name the way out: /workflow improve (the workflow scope) or /workflow disable.",
	);
	lines.push(`- ${STATE_TOOL} reports this state fresh; call it if anything looks inconsistent.`);

	lines.push("", "Guidelines:");
	for (const g of c.guidelines) lines.push(`- ${g}`);

	return lines.join("\n");
}

export function shortId(sessionId: string): string {
	return sessionId.slice(0, 8);
}
