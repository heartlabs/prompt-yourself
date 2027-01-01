/**
 * SPEC: harness.md, The transition message and Event input. Every line the harness says about an
 * event: one line that names the new state or mode and what to do, or not to do, there.
 */

import { ARCHIVE, PLAN } from "../artifacts/paths.ts";
import { SCOPE_ROOTS, type Scope, SPEC_SETS } from "../workflow/scopes.ts";
import { type State, stateLabel } from "../workflow/states.ts";
import { ADVANCE_TOOL } from "./permissions.ts";
import type { FiredEvent, PluginCommand } from "./events.ts";
import type { Host } from "./host.ts";
import type { Place } from "./session.ts";
import { STATE_TEXT } from "./spec-text.generated.ts";

/** How each event is fired and each plugin command given, for the hints the agent and the human read. */
export type Triggers = Record<FiredEvent | PluginCommand, string>;

function inScope(scope: Scope, path: string): string {
	return scope === "project" ? path : `${SCOPE_ROOTS[scope]}${path}`;
}

/** What to do in a state, then what not to do in the spec's own words. `event` is null when none led here. */
export function duty(state: State, scope: Scope, event: FiredEvent | null): string {
	const forbidden = STATE_TEXT[state].rules.filter((rule) => rule.includes("MUST NOT"));
	return [toDo(state, scope, event), ...forbidden].join(" ");
}

function toDo(state: State, scope: Scope, event: FiredEvent | null): string {
	const plan = inScope(scope, PLAN);
	const folders = SPEC_SETS[scope].map((folder) => inScope(scope, folder));
	switch (state) {
		case "S1":
			return "Agree with the human on the intent.";
		case "S2":
			if (event === "agent: plan stuck") {
				return `Explain why the plan is stuck, then ask the human for help, before modifying any spec in ${folders.join(" or ")}.`;
			}
			return event === "human: proceed"
				? `Write the agreed change into the specs in ${folders.join(" and ")}; in a spike iteration, write only the spike brief there.`
				: `Work on the specs in ${folders.join(" and ")}, and write only what the human agreed to; in a spike iteration, only the spike brief.`;
		case "S3":
			return `Write the plan into ${plan}, then call ${ADVANCE_TOOL}.`;
		case "S4":
			return `Do the work ${plan} describes and nothing beyond it, report, then call ${ADVANCE_TOOL}.`;
		case "S5":
			return "Agree with the human on the small change.";
		case "S4Q":
			return `Do the agreed change and nothing beyond it, report, then call ${ADVANCE_TOOL}.`;
		case "S6":
			return "The human tests the result; answer questions and point at where to look.";
		case "S7":
			return "The human reflects on the iteration.";
	}
}

function where(scope: Scope, place: Place): string {
	// A quick pass holds no id, also when it runs inside an open iteration.
	const quick = place.state === "S5" || place.state === "S4Q";
	const iteration = place.iteration === null || quick ? "" : `, iteration ${place.iteration}`;
	return `${stateLabel(place.state)} in the ${scope} scope${iteration}`;
}

export function transitionMessage(event: FiredEvent, scope: Scope, place: Place, ended: string | null): string {
	const result = ended ? ` ${ended}` : "";
	return line(`Workflow: now ${where(scope, place)}.${result} ${duty(place.state, scope, event)}`);
}

export function endedMessage(id: number, status: "completed" | "abandoned", scope: Scope): string {
	return `Iteration ${id} is ${status}, its plan is in ${inScope(scope, `${ARCHIVE}/`)}.`;
}

export function arrivalMessage(
	scope: Scope,
	id: number,
	current: Scope,
	place: Place,
	repair: string | null,
	triggers: Triggers,
): string {
	const start = `Workflow: this session owns iteration ${id} of the ${scope} scope.`;
	if (repair !== null) return line(`${start} Now ${inRepair(repair)}`);
	if (current === scope) {
		return line(`${start} Now ${where(scope, place)}. ${duty(place.state, scope, "human: go to owner")}`);
	}
	const event = scope === "workflow" ? "human: work on the workflow" : "human: work on the project";
	return line(`${start} Its current scope is ${current}, ${where(current, place)}; ${triggers[event]} goes to the ${scope} scope.`);
}

function inRepair(cause: string): string {
	return (
		`in REPAIR mode, both scopes stand still.${cause && ` Cause: ${cause}.`} ` +
		"Agree with the human on the repair before modifying anything; do not work on the project. A restart ends repair mode."
	);
}

/** `cause` is empty when the human entered repair mode. */
export function repairMessage(cause: string): string {
	return line(`Workflow: now ${inRepair(cause)}`);
}

export function offMessage(triggers: Triggers, host: Host): string {
	return line(
		`Workflow: now off in this ${host.name} instance. No state, gate or tool limit applies; ${triggers["workflow on"]} or ${host.reload} turns it back on.`,
	);
}

export function onMessage(scope: Scope, place: Place, repair: string | null): string {
	if (repair !== null) return line(`Workflow: on again, ${inRepair(repair)}`);
	return line(`Workflow: on again, ${where(scope, place)}. ${duty(place.state, scope, null)}`);
}

function line(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}
