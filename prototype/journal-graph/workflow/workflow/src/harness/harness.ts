/**
 * SPEC: harness.md. The harness of one session. What it has to know about its host is in `Host`.
 *
 * `fire()` is the only way a state, a scope or a mode changes, and `command()` the only way the
 * workflow goes off or on. Both answer with an Outcome, and the caller shows that Outcome to the human
 * and the agent.
 */

import { endIteration, startIteration } from "../artifacts/iteration-actions.ts";
import { scopePaths } from "../artifacts/paths.ts";
import { message, type OpenIteration, readStored } from "../artifacts/stored-iteration.ts";
import { SCOPES, type Scope } from "../workflow/scopes.ts";
import { type State, STATE_TABLE, stateLabel } from "../workflow/states.ts";
import {
	actorOf,
	failedCriterion,
	findRow,
	NO_BACKGROUND_WORK,
	NOT_BLOCKED,
	type Row,
	rowsFrom,
	TRANSITION_EVENTS,
	type TransitionEvent,
} from "../workflow/transitions.ts";
import { resetText } from "./context-reset.ts";
import { type FiredEvent, isPluginCommand, type PluginCommand, SESSION_EVENTS } from "./events.ts";
import { HARNESS_NAMES, type Host } from "./host.ts";
import type { Memory } from "./memory.ts";
import {
	arrivalMessage,
	endedMessage,
	offMessage,
	onMessage,
	repairMessage,
	type Triggers,
	transitionMessage,
} from "./messages.ts";
import type { Mode } from "./permissions.ts";
import { eachScope, isBlocked, misfit, type Place, sameState, type SessionState } from "./session.ts";
import { stateSection } from "./state-section.ts";

export type Outcome =
	/** The event took effect. `message` is the transition message, `note` what the human hears besides. */
	| {
			kind: "accepted";
			event: FiredEvent | PluginCommand;
			message: string;
			startsTurn: boolean;
			note?: string;
			/** The event resets the model context: the caller puts this text in the place of the conversation. */
			reset?: string;
	  }
	/** `human: go to owner` passed; the caller makes the switch and the owner session announces it. */
	| { kind: "travel"; event: FiredEvent; owner: OpenIteration; scope: Scope }
	/** Refused or ignored: nothing changed, on disk or in the state. */
	| { kind: "unchanged"; event: FiredEvent | PluginCommand; reason: string; next: string; tone: "warning" | "error" }
	/** The harness fired `harness: repair` instead of carrying the event out. */
	| { kind: "repair"; event: FiredEvent; cause: string; message: string };

export interface HarnessOptions {
	cwd: string;
	/** The folder of the stored open iterations. */
	storeDir: string;
	sessionId: string;
	/** Empty when the host keeps the session in memory only, or does not tell its file. */
	sessionPath: string;
	session: SessionState;
	memory: Memory;
	triggers: Triggers;
	host: Host;
	/** Stores the session's current scope and its place in each scope for the next restart. */
	save(session: SessionState): void;
	/** What is stored for this session now; null when nothing is yet. Another process may have it open too. */
	stored(): SessionState | null;
	/** Whether the owner's session can still be opened. */
	canOpen(owner: OpenIteration): boolean;
	turnRuns(): boolean;
	/** Whether a command or a subagent runs for the agent beside the turn. */
	backgroundWork(): boolean;
	/** Set when the stored state of the session cannot be interpreted. */
	problem?: string | null;
	now?(): Date;
}

const IN_REPAIR = "The session is in repair mode, which refuses every event but `human: repair`.";

/** The states whose work is the agent's next step, so a human event that leads there starts a turn. */
const AGENT_STARTS: readonly State[] = ["S2", "S3", "S4Q"];

export class Harness {
	readonly options: HarnessOptions;
	private session: SessionState;

	constructor(options: HarnessOptions) {
		this.options = options;
		this.session = options.session;
	}

	get current(): SessionState {
		return this.session;
	}

	get scope(): Scope {
		return this.session.current;
	}

	get place(): Place {
		return this.session.places[this.scope];
	}

	get off(): boolean {
		return this.options.memory.off;
	}

	/** The cause when the session is in repair mode, null otherwise. */
	get repair(): string | null {
		return this.options.memory.repair.get(this.options.sessionId) ?? null;
	}

	get mode(): Mode {
		return this.repair === null ? this.place.state : "repair";
	}

	get chat(): boolean {
		return this.repair !== null || STATE_TABLE[this.place.state].chat;
	}

	paths(scope: Scope = this.scope) {
		return scopePaths(this.options.cwd, this.options.storeDir, scope);
	}

	/** Whether another session's open iteration blocks this one in its current scope. */
	get blocked(): boolean {
		try {
			return isBlocked(this.place, readStored(this.paths().stored).open, this.options.sessionId);
		} catch {
			return false;
		}
	}

	/** The state section, which `workflow_state` returns as well. */
	section(): string {
		return stateSection({
			session: this.session,
			sessionId: this.options.sessionId,
			open: eachScope((scope) => {
				try {
					return readStored(this.paths(scope).stored).open;
				} catch {
					return "unreadable";
				}
			}),
			unknown: Boolean(this.options.problem),
			repair: this.repair,
			triggers: this.options.triggers,
			host: this.options.host,
		});
	}

	/**
	 * Looks for a condition the harness cannot interpret and fires `harness: repair` on one. Returns
	 * the transition message when that happened.
	 */
	check(): string | null {
		if (this.off || this.repair !== null) return null;
		const cause = this.findProblem();
		return cause === null ? null : this.enterRepair(cause);
	}

	/** The transition message of `human: go to owner`, once the human is in the owning session. */
	arrive(): string | null {
		const { arrival } = this.options.memory;
		if (arrival?.sessionId !== this.options.sessionId) return null;
		this.options.memory.arrival = null;
		return arrivalMessage(arrival.scope, arrival.id, this.scope, this.place, this.repair, this.options.triggers);
	}

	/** Turns the workflow off or on, in every state and in repair mode. Neither state nor mode changes. */
	command(command: PluginCommand): Exclude<Outcome, { kind: "travel" }> {
		const { memory, triggers, host, turnRuns } = this.options;
		if (this.off && command === "workflow off") return this.isOff(command);
		// The spec leaves a running turn open.
		if (turnRuns()) return this.duringTurn(command);
		if (command === "workflow off") {
			memory.off = true;
			return this.accepted(command, offMessage(triggers, host));
		}
		if (!this.off) return this.unchanged(command, "The workflow is already on.", "", "warning");
		memory.off = false;
		return this.accepted(command, onMessage(this.scope, this.place, this.repair));
	}

	fire(event: FiredEvent): Outcome {
		if (this.off) return this.isOff(event);
		if (actorOf(event) === "human" && event !== "human: repair" && this.options.turnRuns()) return this.duringTurn(event);
		if (event === "human: repair") {
			const known = this.repair;
			const accepted = this.accepted(event, this.enterRepair(known ?? ""));
			return known === null ? accepted : { ...accepted, note: "The session already is in repair mode." };
		}
		if (this.repair !== null) {
			const { name, reload } = this.options.host;
			return this.unchanged(event, IN_REPAIR, `Finish the repair; a restart of ${name} or ${reload} ends repair mode.`);
		}

		const cause = this.findProblem();
		if (cause !== null) return this.failed(event, cause);

		if (isTransition(event)) return this.transition(event);
		if (event === "human: go to owner") return this.goToOwner(event);
		return this.switchScope(event, SESSION_EVENTS[event]);
	}

	private transition(event: TransitionEvent): Outcome {
		const scope = this.scope;
		const { state, iteration } = this.place;
		const row = findRow(state, event);
		if (!row) {
			return this.unchanged(event, `The transition table has no row for \`${event}\` from ${stateLabel(state)}.`, this.exits());
		}
		const { open } = readStored(this.paths().stored);
		const criterion = failedCriterion(row.gate, {
			blocked: isBlocked(this.place, open, this.options.sessionId),
			backgroundWork: this.options.backgroundWork(),
		});
		if (criterion) return this.refusedByGate(event, row, criterion, open);

		const enter = (owned: number | null) =>
			this.store({ ...this.session, places: { ...this.session.places, [scope]: { state: row.to, iteration: owned } } });
		let ended: string | null = null;
		let reset: string | null = null;
		if (row.action === "start iteration") {
			const { host, sessionId, sessionPath } = this.options;
			const started = startIteration(this.paths(), { harness: host.id, sessionId, sessionPath }, this.now(), enter);
			if (started.kind === "failed") return this.failed(event, started.cause);
			if (started.kind === "blocked") {
				return this.refusedByGate(event, row, NOT_BLOCKED, started.owner);
			}
		} else if ((row.action === "complete iteration" || row.action === "abandon iteration") && iteration !== null) {
			const status = row.action === "complete iteration" ? "completed" : "abandoned";
			const result = endIteration(this.paths(), iteration, status, this.now(), () => enter(null));
			if (result.kind === "failed") return this.failed(event, result.cause);
			ended = endedMessage(iteration, status, scope);
		} else {
			const problem = causeOf(() => {
				if (row.action === "reset context") reset = resetText(this.paths(), open);
				enter(iteration);
			});
			if (problem) return this.failed(event, problem);
		}
		const startsTurn = actorOf(event) === "human" && AGENT_STARTS.includes(row.to);
		const accepted = this.accepted(event, transitionMessage(event, scope, this.place, ended), startsTurn);
		return reset === null ? accepted : { ...accepted, reset };
	}

	private switchScope(event: FiredEvent, scope: Scope): Outcome {
		if (scope === this.scope) {
			return this.unchanged(event, `The ${scope} scope is already the current scope.`, "", "warning");
		}
		const problem = causeOf(() => this.store({ ...this.session, current: scope }));
		if (problem) return this.failed(event, problem);
		return this.accepted(event, transitionMessage(event, scope, this.place, null));
	}

	private goToOwner(event: FiredEvent): Outcome {
		const scope = this.scope;
		const { open } = readStored(this.paths().stored);
		if (!open) return this.unchanged(event, `The ${scope} scope holds no open iteration.`, "");
		if (open.sessionId === this.options.sessionId) {
			return this.unchanged(event, `This session itself owns the open iteration ${open.id} of the ${scope} scope.`, "", "warning");
		}
		const { host } = this.options;
		if (open.harness !== host.id) {
			return this.unchanged(
				event,
				`A ${HARNESS_NAMES[open.harness]} session, ${open.sessionId}, owns the open iteration ${open.id} of the ${scope} scope, and ${host.name} cannot open it.`,
				resumeElsewhere(open),
			);
		}
		if (!this.options.canOpen(open)) {
			return this.failed(
				event,
				`session ${open.sessionId} owns the open iteration ${open.id} of the ${scope} scope, but ${open.sessionPath || "a session kept in memory only"} does not hold that session; it is lost, or ${host.name} has not written it yet because the session holds no message`,
			);
		}
		return { kind: "travel", event, owner: open, scope };
	}

	private isOff(input: FiredEvent | PluginCommand) {
		return this.unchanged(input, `The workflow is off in this ${this.options.host.name} instance.`, this.hint("workflow on"));
	}

	private duringTurn(input: FiredEvent | PluginCommand) {
		return this.unchanged(input, `A turn runs, or ${this.options.host.name} compacts the conversation, and the harness ignores this until that ends.`, "Wait for the end, or interrupt it.", "warning");
	}

	/** Replaces the session's state, on disk first. Returns the step that takes it back. */
	private store(session: SessionState): () => void {
		const before = this.session;
		try {
			this.options.save(session);
		} catch (error) {
			throw new Error(`the session's state could not be stored: ${message(error)}`);
		}
		this.session = session;
		return () => void this.store(before);
	}

	private findProblem(): string | null {
		if (this.options.problem) return this.options.problem;
		const stored = this.options.stored();
		if (stored && !sameState(stored, this.session)) {
			const { name } = this.options.host;
			return `another ${name} process has this session open too and has moved it on; close the session here, or restart ${name} to go on from where the other process is`;
		}
		for (const scope of SCOPES) {
			try {
				const { open } = readStored(this.paths(scope).stored);
				const problem = misfit(scope, this.session.places[scope], open, this.options.sessionId);
				if (problem) return problem;
			} catch (error) {
				return message(error);
			}
		}
		return null;
	}

	private enterRepair(cause: string): string {
		this.options.memory.repair.set(this.options.sessionId, cause);
		return repairMessage(cause);
	}

	private accepted(event: FiredEvent | PluginCommand, text: string, startsTurn = false): Outcome & { kind: "accepted" } {
		return { kind: "accepted", event, message: text, startsTurn };
	}

	private failed(event: FiredEvent, cause: string): Outcome {
		return { kind: "repair", event, cause, message: this.enterRepair(cause) };
	}

	private unchanged(
		event: FiredEvent | PluginCommand,
		reason: string,
		next: string,
		tone: "warning" | "error" = "error",
	): Outcome & { kind: "unchanged" } {
		return { kind: "unchanged", event, reason, next, tone };
	}

	private refusedByGate(event: FiredEvent, row: Row, criterion: string, open: OpenIteration | null): Outcome {
		if (criterion === NO_BACKGROUND_WORK) {
			return this.unchanged(
				event,
				`The ${row.gate} gate refuses: ${criterion}`,
				`Wait for the background work to end, or stop it. Then fire \`${event}\` again: \`${this.options.triggers[event]}\`.`,
			);
		}
		const elsewhere = open !== null && open.harness !== this.options.host.id;
		const owner = open ? ` ${elsewhere ? `The ${HARNESS_NAMES[open.harness]} session` : "Session"} ${open.sessionId} works on iteration ${open.id} in the ${this.scope} scope.` : "";
		return this.unchanged(
			event,
			`The ${row.gate} gate refuses: ${criterion}${owner}`,
			`${elsewhere ? resumeElsewhere(open) : this.hint("human: go to owner")} ${this.hint("human: quick pass")}`,
		);
	}

	private hint(input: FiredEvent | PluginCommand): string {
		const effect = isPluginCommand(input) ? "turns it back on" : `fires \`${input}\``;
		return `\`${this.options.triggers[input]}\` ${effect}.`;
	}

	/** What does work from here. */
	exits(): string {
		if (this.repair !== null) return IN_REPAIR;
		return `From here: ${rowsFrom(this.place.state)
			.map((row) => `\`${this.options.triggers[row.event]}\` (\`${row.event}\`, to ${row.to})`)
			.join(", ")}.`;
	}

	private now(): Date {
		return this.options.now?.() ?? new Date();
	}
}

function causeOf(step: () => unknown): string | null {
	try {
		step();
		return null;
	} catch (error) {
		return message(error);
	}
}

function isTransition(event: FiredEvent): event is TransitionEvent {
	return (TRANSITION_EVENTS as readonly string[]).includes(event);
}

/** The way to an owner that only another harness can open. */
function resumeElsewhere({ harness }: OpenIteration): string {
	return `Resume that session in ${HARNESS_NAMES[harness]}.`;
}
