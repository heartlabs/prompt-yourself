/**
 * SPEC: harness.md, What the agent sees. The state section: the current state, what it allows, when
 * to move on, and both scopes. The rules in it are the spec's own words (`spec-text.generated.ts`).
 */

import { ARCHIVE, BRIEF_SUFFIX, PLAN, SCRATCH, SPEC_OF_SPECS, SPIKE_SPEC } from "../artifacts/paths.ts";
import type { OpenIteration } from "../artifacts/stored-iteration.ts";
import { otherScope, SCOPE_ROOTS, type Scope, SPEC_SETS } from "../workflow/scopes.ts";
import { type State, STATE_TABLE, stateLabel } from "../workflow/states.ts";
import { actorOf, type Gate, rowsFrom } from "../workflow/transitions.ts";
import { HARNESS_NAMES, type Host } from "./host.ts";
import type { Triggers } from "./messages.ts";
import { hasFreeShell } from "./permissions.ts";
import { isBlocked, type SessionState } from "./session.ts";
import { FIRING_TEXT, GATE_TEXT, KEYWORD_TEXT, REPAIR_TEXT, SCOPE_TEXT, SPIKE_TEXT, STATE_TEXT } from "./spec-text.generated.ts";

export interface SectionView {
	session: SessionState;
	sessionId: string;
	open: Record<Scope, OpenIteration | null | "unreadable">;
	/** The session's stored state cannot be read, so nobody knows where it stands. */
	unknown?: boolean;
	/** The cause when the session is in repair mode; an empty one when the human entered it. */
	repair: string | null;
	triggers: Triggers;
	host: Host;
}

const KEYWORDS = ["The rules below address you as \"the agent\". In them:", ...list(KEYWORD_TEXT)];

/** Repair mode takes over these rules of `S4`, and the agent does not see `S4` there. */
const PRIVATE_DETAIL_RULES = STATE_TEXT.S4.rules.filter((rule) => rule.includes("private detail"));

export function stateSection(view: SectionView): string {
	return (view.repair === null ? inState(view) : inRepair(view, view.repair)).join("\n");
}

function inRepair(view: SectionView, cause: string): string[] {
	return [
		"# Workflow: REPAIR mode",
		"",
		"This section is current; an earlier message may name an older state or mode.",
		"The workflow of both scopes stands still. Every event except " +
			`\`human: repair\` is refused. A restart of ${view.host.name} or ${view.host.reload} ends repair mode.`,
		cause ? `Cause: ${cause}.` : "The human entered repair mode.",
		"",
		...scopeLines(view),
		"",
		...KEYWORDS,
		"",
		"Rules:",
		...list([...REPAIR_TEXT, ...PRIVATE_DETAIL_RULES]),
	];
}

function inState(view: SectionView): string[] {
	const scope = view.session.current;
	const { state } = view.session.places[scope];
	return [
		`# Workflow: ${stateLabel(state)}, ${scope} scope`,
		"",
		"This section is current; an earlier message may name an older state or mode.",
		...scopeLines(view),
		...pathLines(view),
		"",
		`Purpose: ${STATE_TEXT[state].purpose}`,
		"",
		...KEYWORDS,
		"",
		`Rules of ${state}:`,
		...list([...rulesOf(state), ...(view.host.stateRules?.[state] ?? [])]),
		...toolLines(view, state),
		"",
		"Moving on:",
		...exitLines(view, state),
		...spikeLines(scope, state),
	];
}

function scopeLines(view: SectionView): string[] {
	const { current } = view.session;
	const describe = (scope: Scope) => {
		const place = view.session.places[scope];
		const blocked = blockedIn(view, scope) ? ", this session is blocked" : "";
		const state = view.unknown ? "state unknown" : stateLabel(place.state);
		return `${scope}, root \`${SCOPE_ROOTS[scope]}\`: ${state}, ${iterationOf(view, scope)}${blocked}`;
	};
	return [`Current scope: ${describe(current)}.`, `Other scope: ${describe(otherScope(current))}.`, ...SCOPE_TEXT];
}

function blockedIn(view: SectionView, scope: Scope): boolean {
	const open = view.open[scope];
	return open !== "unreadable" && isBlocked(view.session.places[scope], open, view.sessionId);
}

function iterationOf(view: SectionView, scope: Scope): string {
	const open = view.open[scope];
	if (!open) return "no open iteration";
	if (open === "unreadable") return "open iteration unreadable";
	const owner = open.sessionId === view.sessionId ? "this session" : `another session (${open.sessionId})`;
	return `open iteration ${open.id}, owned by ${owner}`;
}

/** A path of the scope, given from the project root like every path the agent uses. */
function inScope(scope: Scope, path: string): string {
	return `\`${scope === "project" ? "" : SCOPE_ROOTS[scope]}${path}\``;
}

function specSets(scope: Scope): string {
	const folders = SPEC_SETS[scope].map((folder) => inScope(scope, folder));
	return `spec set${folders.length > 1 ? "s" : ""} ${folders.join(" and ")}`;
}

function pathLines(view: SectionView): string[] {
	const scope = view.session.current;
	const { state, iteration } = view.session.places[scope];
	// Without an iteration of its own, a plan that lies there is another session's.
	const plan = iteration === null ? "" : ` plan ${inScope(scope, PLAN)},`;
	const lines = [
		`Paths of this scope, from the project root: ${specSets(scope)},${plan} archive ${inScope(scope, `${ARCHIVE}/`)}.`,
	];
	if (state === "S2") lines.push(`The spec of specs is ${SPEC_OF_SPECS.map((path) => `\`${path}\``).join(" and ")}: read both before the first edit of a spec.`);
	return lines;
}

/** The rules of a state in the spec's words. `S4Q` takes over those of `S4`, less the one it names. */
export function rulesOf(state: State): readonly string[] {
	if (state !== "S4Q") return STATE_TEXT[state].rules;
	return [...STATE_TEXT.S4Q.rules, ...STATE_TEXT.S4.rules.filter((rule) => !rule.includes("`agent: plan wrong`"))];
}

/** The criteria of a gate in the spec's words. The quick build gate takes over those of the build gate. */
export function criteriaOf(gate: Gate): readonly string[] {
	return gate === "quick build" ? [...GATE_TEXT.build, ...GATE_TEXT["quick build"]] : GATE_TEXT[gate];
}

function toolLines(view: SectionView, state: State): string[] {
	if (!STATE_TABLE[state].agentActs || hasFreeShell(state)) return [];
	return ["", ...view.host.shellLines];
}

function exitLines(view: SectionView, state: State): string[] {
	const rows = rowsFrom(state);
	const lines = rows.flatMap((row) => {
		const who = actorOf(row.event) === "agent" ? "you call" : "the human uses";
		const exit = `- \`${row.event}\` leads to ${stateLabel(row.to)}: ${who} \`${view.triggers[row.event]}\`.`;
		if (!row.gate) return [exit];
		return [`${exit} The ${row.gate} gate:`, ...criteriaOf(row.gate).map((criterion) => `  - ${criterion}`)];
	});
	if (rows.some((row) => actorOf(row.event) === "agent")) lines.push(...list(FIRING_TEXT));
	else lines.push("- You cannot move on from here yourself. A message moves nothing.");
	if (blockedIn(view, view.session.current)) lines.push(blockedLine(view));
	return lines;
}

function blockedLine({ open, session, host, triggers }: SectionView): string {
	const owner = open[session.current] as OpenIteration;
	if (owner.harness !== host.id) {
		const other = HARNESS_NAMES[owner.harness];
		return `- This session is blocked: a ${other} session owns the open iteration, and the human resumes it in ${other}.`;
	}
	return `- This session is blocked: \`${triggers["human: go to owner"]}\` takes the human to the session that owns the open iteration.`;
}

/** Nothing detects a spike iteration, so the states that work on one always carry its rules. */
function spikeLines(scope: Scope, state: State): string[] {
	const texts: Partial<Record<State, readonly string[]>> = {
		S2: [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.brief, ...SPIKE_TEXT.banner.map((text) => `> ${text}`)],
		S3: [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.plan],
		S4: [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.plan, ...SPIKE_TEXT.scratch],
		S4Q: [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.scratch],
	};
	const text = texts[state];
	if (!text) return [];
	return [
		"",
		`Only in a spike iteration, one whose purpose is to gain information for a decision (\`${SPIKE_SPEC}\`; brief ${SPEC_SETS[scope].map((folder) => inScope(scope, `${folder}<topic>${BRIEF_SUFFIX}`)).join(" or ")}, scratch folder ${inScope(scope, `${SCRATCH}/`)}):`,
		...list(text),
	];
}

function list(items: readonly string[]): string[] {
	return items.map((item) => `- ${item}`);
}
