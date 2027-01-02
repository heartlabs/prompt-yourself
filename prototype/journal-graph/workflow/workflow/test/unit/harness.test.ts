/** Every event in every state and condition, against the harness without pi. */

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { readSpecs } from "../../src/artifacts/spec-changes.ts";
import { readStored, writeStored } from "../../src/artifacts/stored-iteration.ts";
import { advance } from "../../src/harness/agent-event.ts";
import { resetText } from "../../src/harness/context-reset.ts";
import { type FiredEvent, SESSION_EVENTS } from "../../src/harness/events.ts";
import { Harness, type Outcome } from "../../src/harness/harness.ts";
import type { Host } from "../../src/harness/host.ts";
import { newMemory } from "../../src/harness/memory.ts";
import { newSession, type SessionState } from "../../src/harness/session.ts";
import { TRIGGERS } from "../../src/harness/triggers.ts";
import { PI_HOST } from "../../src/pi/host.ts";
import { SCOPES, type Scope } from "../../src/workflow/scopes.ts";
import { ACTIVE, STATE_TABLE, STATES, type State, stateLabel } from "../../src/workflow/states.ts";
import { actorOf, findRow, TRANSITION_EVENTS } from "../../src/workflow/transitions.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(() => project.remove());

const EVENTS: FiredEvent[] = [
	...TRANSITION_EVENTS,
	...(Object.keys(SESSION_EVENTS).filter((event) => event !== "harness: repair") as FiredEvent[]),
];

/** A second harness on the same project, with texts that can be told from pi's. */
const CLAUDE: Host = {
	id: "claude",
	name: "Claude Code",
	reload: "/reload-plugins",
	shellLines: ["Shell: ask the human."],
	stateRules: { S1: ["A rule of the host's own."] },
};

/** One session with a harness, as one process of its host would have it. */
class Session {
	readonly id: string;
	readonly memory = newMemory();
	readonly saved: SessionState[] = [];
	running = false;
	background = false;
	broken = false;
	/** What another process stored for the same session. */
	stored: SessionState | null = null;
	harness: Harness;

	constructor(id: string, host: Host = PI_HOST) {
		this.id = id;
		mkdirSync(join(project.base, "sessions"), { recursive: true });
		writeFileSync(this.path, "session");
		this.harness = new Harness({
			cwd: project.dir,
			storeDir: project.storeDir,
			sessionId: id,
			sessionPath: this.path,
			session: newSession(),
			memory: this.memory,
			triggers: TRIGGERS,
			host,
			save: (state) => {
				if (this.broken) throw new Error("disk full");
				this.saved.push(state);
			},
			stored: () => this.stored,
			canOpen: (owner) => existsSync(owner.sessionPath),
			turnRuns: () => this.running,
			backgroundWork: () => this.background,
		});
	}

	get path(): string {
		return join(project.base, "sessions", `${this.id}.jsonl`);
	}

	fire(...events: FiredEvent[]): Outcome {
		return events.map((event) => this.harness.fire(event)).at(-1)!;
	}

	get state(): State {
		return this.harness.place.state;
	}

	/** Everything a refused event must leave alone. */
	facts() {
		return {
			disk: project.snapshot(),
			saved: this.saved.length,
			scope: this.harness.scope,
			section: this.harness.section(),
			mode: this.harness.mode,
			off: this.memory.off,
		};
	}
}

const ROUTES: Record<State, FiredEvent[]> = {
	S1: [],
	S2: ["human: proceed"],
	S3: ["human: proceed", "human: proceed"],
	S4: ["human: proceed", "human: proceed", "agent: plan ready"],
	S5: ["human: quick pass"],
	S4Q: ["human: quick pass", "human: proceed"],
	S6: ["human: proceed", "human: proceed", "agent: plan ready", "agent: work done"],
	S7: ["human: proceed", "human: proceed", "agent: plan ready", "agent: work done", "human: proceed"],
};

function sessionIn(state: State, id = "me", host = PI_HOST): Session {
	const session = new Session(id, host);
	session.fire(...ROUTES[state]);
	assert.equal(session.state, state);
	return session;
}

function fresh(): void {
	project.remove();
	project = new Project();
}

specTest(
	"a new session starts in S1 in both scopes, with the project scope current",
	[covers("workflow.md", "A new session starts in `S1` in both scopes, with the project scope current."), covers("workflow.md", "A session is always in exactly one state per scope.")],
	() => {
		assert.deepEqual(newSession(), {
			current: "project",
			places: { project: { state: "S1", iteration: null }, workflow: { state: "S1", iteration: null } },
		});
	},
);

specTest(
	"in every state, a transition event moves along its row or is refused and changes nothing",
	[
		covers("workflow.md", "a session MUST change a scope's state only along a row of the transition table."),
		covers("workflow.md", "When no row from the current state carries the event, the harness refuses the event."),
		covers("workflow.md", "A row from `Active` applies in each of those states."),
		covers("workflow.md", "a refused event MUST change nothing, on disk or in the state."),
		covers("harness.md", "For every refused event, the harness gives a reason that names the failed criterion of the gate, or the missing row or condition."),
		covers("workflow.md", "an actor fires an event when the actor hands the event to the harness."),
	],
	() => {
		for (const state of STATES) {
			for (const event of TRANSITION_EVENTS) {
				fresh();
				const session = sessionIn(state);
				const before = session.facts();
				const outcome = session.fire(event);
				const row = findRow(state, event);
				if (row) {
					assert.equal(outcome.kind, "accepted", `${state} ${event}`);
					assert.equal(session.state, row.to);
					assert.deepEqual(session.saved.at(-1)!.places.project, session.harness.place);
				} else {
					assert.equal(outcome.kind, "unchanged", `${state} ${event}`);
					assert.match(outcome.kind === "unchanged" ? outcome.reason : "", /has no row for/);
					assert.ok(outcome.kind === "unchanged" && outcome.next.startsWith("From here: "));
					assert.deepEqual(session.facts(), before, `${state} ${event}`);
				}
			}
			if (ACTIVE.includes(state)) assert.equal(findRow(state, "human: abandon")?.to, "S1");
		}
	},
);

specTest(
	"while a turn runs, every human event but repair is ignored; agent events pass",
	[covers("harness.md", "While a turn runs, the harness ignores every human event except `human: repair`.")],
	() => {
		for (const state of STATES) {
			for (const event of EVENTS) {
				fresh();
				const session = sessionIn(state);
				session.running = true;
				const before = session.facts();
				const outcome = session.fire(event);
				if (actorOf(event) === "human" && event !== "human: repair") {
					assert.equal(outcome.kind, "unchanged", `${state} ${event}`);
					assert.match(outcome.kind === "unchanged" ? outcome.reason : "", /A turn runs/);
					assert.deepEqual(session.facts(), before);
				}
				if (event === "human: repair") assert.equal(session.harness.mode, "repair");
				if (actorOf(event) === "agent" && findRow(state, event as never)) assert.equal(outcome.kind, "accepted");
			}
		}
	},
);

specTest(
	"in repair mode every event but `human: repair` is refused, and neither state nor iteration moves",
	[
		covers("harness.md", "In repair mode, the harness refuses every event but `human: repair`."),
		covers("harness.md", "Entering repair mode changes neither scope's state nor any open iteration."),
		covers("harness.md", "While the session is in repair mode, the workflow of both scopes stands still."),
		covers("harness.md", "The human MAY fire `human: repair` in any state at any time."),
		covers("harness.md", "Repair mode is a mode of the session, not a state."),
		covers("interface.md", "`/workflow disable` and `/workflow enable` work in every state and in repair mode."),
	],
	() => {
		for (const state of STATES) {
			fresh();
			const session = sessionIn(state);
			session.fire("human: work on the workflow", "human: proceed", "human: work on the project");
			const scopes = () => session.harness.section().split("\n").filter((line) => /^(Current|Other) scope: /.test(line));
			const { disk, saved } = session.facts();
			const before = scopes();
			assert.ok(before.length === 2 && before[1]!.includes("S2 (SPEC), open iteration 1"));
			assert.equal(session.fire("human: repair").kind, "accepted");
			assert.equal(session.harness.mode, "repair");
			assert.equal(session.state, state);
			for (const event of EVENTS) {
				const outcome = session.fire(event);
				if (event === "human: repair") {
					assert.ok(outcome.kind === "accepted" && outcome.note, "says that nothing changed");
				} else {
					assert.equal(outcome.kind, "unchanged", event);
					assert.match(outcome.kind === "unchanged" ? outcome.reason : "", /repair mode/);
				}
			}
			assert.equal(session.state, state);
			assert.deepEqual([session.facts().disk, session.saved.length, scopes()], [disk, saved, before]);

			assert.equal(session.harness.command("workflow off").kind, "accepted");
			const on = session.harness.command("workflow on");
			assert.ok(on.kind === "accepted" && /on again, in REPAIR mode/.test(on.message));
			assert.equal(session.harness.mode, "repair", "turning it off repairs nothing");
			assert.deepEqual([session.facts().disk, session.saved.length, scopes()], [disk, saved, before]);
		}
	},
);

specTest(
	"while the workflow is off, only turning it on acts, and off and on leave every state as it is",
	[
		covers("interface.md", "While the workflow is off, `/workflow enable` is the only workflow command that acts."),
		covers("interface.md", "`/workflow disable` and `/workflow enable` leave both plans, both open iterations and the sessions' states exactly as they are."),
		covers("interface.md", "`/workflow enable` turns the workflow back on."),
		covers("interface.md", "`/workflow disable` and `/workflow enable` work in every state and in repair mode."),
	],
	() => {
		for (const state of STATES) {
			fresh();
			const session = sessionIn(state);
			const before = session.facts();
			const off = session.harness.command("workflow off");
			assert.ok(off.kind === "accepted" && /now off/.test(off.message) && !off.message.includes("\n"));
			for (const event of [...EVENTS, "workflow off"] as const) {
				const outcome = event === "workflow off" ? session.harness.command(event) : session.fire(event);
				assert.ok(outcome.kind === "unchanged" && outcome.tone === "error" && /is off/.test(outcome.reason), event);
			}
			session.running = true;
			assert.equal(session.harness.command("workflow on").kind, "unchanged", "ignored during a turn");
			session.running = false;
			const on = session.harness.command("workflow on");
			assert.ok(on.kind === "accepted" && on.message.includes(stateLabel(state)) && !on.message.includes("\n"));
			assert.deepEqual(session.facts(), before);
			assert.equal(session.harness.command("workflow on").kind, "unchanged", "already on");
		}
	},
);

specTest(
	"an iteration opens on the way to S2 and closes on the way to S7 or by abandon",
	[
		covers("workflow.md", "Only the actions `start iteration`, `complete iteration` and `abandon iteration` start or end an iteration."),
	],
	() => {
		const session = new Session("me");
		const open = () => readStored(project.paths().stored).open?.id ?? null;
		const seen: [State, number | null][] = [];
		for (const event of [
			"human: proceed", "human: proceed", "agent: plan stuck", "human: proceed", "agent: plan ready", "agent: plan wrong",
			"agent: plan ready", "agent: work done", "human: quick pass", "human: proceed", "agent: work done", "human: proceed",
			"human: done reflecting", "human: proceed", "human: abandon",
		] as FiredEvent[]) {
			assert.equal(session.fire(event).kind, "accepted", event);
			seen.push([session.state, open()]);
		}
		assert.deepEqual(seen, [
			["S2", 1], ["S3", 1], ["S2", 1], ["S3", 1], ["S4", 1], ["S3", 1],
			["S4", 1], ["S6", 1], ["S5", 1], ["S4Q", 1], ["S6", 1], ["S7", null],
			["S1", null], ["S2", 2], ["S1", null],
		]);
		assert.match(project.read("archive/PLAN-1.md"), /^> completed \d{4}-\d\d-\d\d$/m);
		assert.match(project.read("archive/PLAN-2.md"), /^> abandoned \d{4}-\d\d-\d\d$/m);
	},
);

specTest(
	"a quick pass from S1 is no iteration: no id, no plan, no archive, and it blocks nobody",
	[
		covers("workflow.md", "A quick pass is the run from `human: quick pass` to the next `agent: work done`, through `S5` and `S4Q`."),
		covers("workflow.md", "A quick pass is no iteration.", "A quick pass holds no id and no plan.", "A quick pass blocks no session."),
		covers("workflow.md", "Otherwise the action does nothing."),
	],
	() => {
		for (const last of ["human: proceed", "human: abandon"] as const) {
			fresh();
			project.write("spike-scratch/probe.ts", "somebody else's");
			const before = project.snapshot();
			const session = new Session("me");
			session.fire("human: quick pass", "human: proceed", "agent: work done", last);
			assert.equal(session.state, last === "human: proceed" ? "S7" : "S1");
			assert.deepEqual(project.snapshot(), before);
			assert.equal(new Session("other").fire("human: proceed").kind, "accepted");
		}
	},
);

specTest(
	"a quick pass runs beside another session's iteration and does not touch it",
	[
		covers("workflow.md", "While another session owns the scope's open iteration, a session in `S1` is a blocked session."),
		covers("workflow.md", "The session MUST NOT be a blocked session."),
		covers("workflow.md", "When the gate of the row refuses the event, the harness refuses the event."),
		covers("workflow.md", "While a criterion of the guard fails, the harness refuses the event."),
		covers("workflow.md", "An open iteration in one scope blocks no session in the other scope."),
	],
	() => {
		sessionIn("S3", "owner");
		const session = new Session("me");
		assert.ok(session.harness.blocked);
		const before = session.facts();
		const outcome = session.fire("human: proceed");
		assert.ok(outcome.kind === "unchanged" && outcome.reason.includes("The session MUST NOT be a blocked session.") && outcome.reason.includes("Session owner works on iteration 1"));
		assert.deepEqual(session.facts(), before);

		const disk = project.snapshot();
		for (const event of ["human: quick pass", "human: proceed", "agent: work done", "human: proceed", "human: done reflecting"] as const) {
			assert.equal(session.fire(event).kind, "accepted", event);
			assert.equal(session.harness.blocked, session.state === "S1", "blocked only in S1");
		}
		assert.deepEqual(project.snapshot(), disk);

		session.fire("human: work on the workflow");
		assert.ok(!session.harness.blocked, "not blocked in the other scope");
		assert.equal(session.fire("human: proceed").kind, "accepted");
	},
);

specTest(
	"each scope runs its own workflow and stands still in the background",
	[
		covers("workflow.md", "A session MAY own an open iteration in each scope at the same time.", "*Example:* `S4` in the project scope beside `S3` in the workflow scope."),
		covers("harness.md", "The other scope stays as it stands in the background."),
		covers("harness.md", "A scope switch resumes the new current scope in the state the session holds there."),
		covers("workflow.md", "The session events of `harness.md` make a scope current."),
		covers("harness.md", "leave the open iteration open."),
		covers("workflow.md", "Nothing else is shared between the two scopes except the harness and the session."),
	],
	() => {
		const session = sessionIn("S4");
		project.write("spike-scratch/probe.ts", "keep");
		assert.equal(session.fire("human: work on the workflow").kind, "accepted");
		assert.deepEqual([session.harness.scope, session.state], ["workflow", "S1"]);
		session.fire("human: proceed", "human: proceed");
		assert.equal(session.state, "S3");
		assert.ok(project.has("PLAN.md") && project.has("workflow/PLAN.md"));
		session.fire("human: work on the project");
		assert.equal(session.state, "S4");
		session.fire("human: abandon");
		assert.ok(!project.has("PLAN.md") && project.has("workflow/PLAN.md"));
		session.fire("human: work on the workflow");
		assert.deepEqual(session.harness.place, { state: "S3", iteration: 1 });
	},
);

specTest(
	"a scope switch keeps the scratch folder",
	[covers("spike-iterations.md", "A scope switch keeps the scratch folder, because the resume has to find the folder.")],
	() => {
		const session = sessionIn("S4");
		project.write("spike-scratch/probe.ts", "keep");
		session.fire("human: work on the workflow", "human: work on the project");
		assert.ok(project.has("spike-scratch/probe.ts"));
	},
);

specTest(
	"a switch to the current scope is refused",
	[covers("harness.md", "The harness refuses a scope switch to the current scope.")],
	() => {
		const session = new Session("me");
		assert.equal(session.fire("human: work on the project").kind, "unchanged");
		session.fire("human: work on the workflow");
		assert.equal(session.fire("human: work on the workflow").kind, "unchanged");
	},
);

specTest(
	"go to owner is refused without an open iteration and for the owner, and leads to the owner otherwise",
	[
		covers("harness.md", "When the current scope holds no open iteration, the harness refuses `human: go to owner`."),
		covers("harness.md", "When the current session owns the open iteration, the harness refuses `human: go to owner`."),
		covers("interface.md", "When the current session owns the open iteration, the refusal of `human: go to owner` is a warning notification."),
		covers("interface.md", "When the current scope holds no open iteration, the refusal of `human: go to owner` is an error notification."),
	],
	() => {
		const session = new Session("me");
		const none = session.fire("human: go to owner");
		assert.ok(none.kind === "unchanged" && none.tone === "error");
		const owner = sessionIn("S2", "owner");
		const own = owner.fire("human: go to owner");
		assert.ok(own.kind === "unchanged" && own.tone === "warning");
		const travel = session.fire("human: go to owner");
		assert.ok(travel.kind === "travel" && travel.owner.sessionPath === owner.path && travel.scope === "project");
	},
);

specTest(
	"two harnesses share the open iteration, and neither takes the human into the other's session",
	[
		covers("harness.md", "All harnesses that govern the same project share the open iteration of each scope."),
		covers("harness.md", "When a session of another harness owns the open iteration, the harness refuses `human: go to owner`.", "The refusal names the other harness."),
	],
	() => {
		for (const [own, other] of [[PI_HOST, CLAUDE], [CLAUDE, PI_HOST]] as const) {
			fresh();
			const owner = sessionIn("S2", "owner", other);
			const session = new Session("me", own);
			assert.ok(session.harness.blocked);
			const gate = session.fire("human: proceed");
			assert.ok(gate.kind === "unchanged" && gate.next.startsWith(`Resume that session in ${other.name}.`));
			assert.match(session.harness.section(), new RegExp(`blocked: a ${other.name} session owns`));
			for (const text of [gate.next, session.harness.section()]) assert.ok(!text.includes(TRIGGERS["human: go to owner"]), text);

			const before = session.facts();
			// A lost owner makes no difference: this harness could not tell.
			for (const lose of [() => {}, () => rmSync(owner.path)]) {
				lose();
				const refused = session.fire("human: go to owner");
				assert.ok(refused.kind === "unchanged" && refused.tone === "error");
				assert.ok(refused.reason.includes(`A ${other.name} session, owner, owns the open iteration 1`), refused.reason);
				assert.equal(refused.next, `Resume that session in ${other.name}.`);
				assert.deepEqual(session.facts(), before);
				assert.equal(session.harness.repair, null);
			}

			owner.fire("human: abandon");
			assert.equal(session.fire("human: proceed").kind, "accepted");
			assert.deepEqual(session.harness.place, { state: "S2", iteration: 2 });
			assert.equal(readStored(project.paths().stored).open?.harness, own.id);
			assert.ok(owner.harness.blocked);
		}
	},
);

specTest(
	"with background work running, the agent cannot hand the result over; every other event passes",
	[
		covers("workflow.md", "The session MUST NOT have running background work. Background work is a command or a subagent that the harness runs for the agent beside the turn."),
		covers("workflow.md", "While a criterion of the guard fails, the harness refuses the event."),
	],
	() => {
		for (const state of STATES) {
			for (const event of TRANSITION_EVENTS.filter((each) => findRow(state, each))) {
				fresh();
				const session = sessionIn(state);
				session.background = true;
				const before = session.facts();
				if (event !== "agent: work done") {
					assert.equal(session.fire(event).kind, "accepted", `${state} ${event}`);
					continue;
				}
				const { text, isError, message } = advance(session.harness, "S6");
				assert.ok(isError && message === null);
				const gate = state === "S4" ? "build" : "quick build";
				assert.ok(text.includes(`The ${gate} gate refuses: The session MUST NOT have running background work. Wait for the background work to end, or stop it.`), text);
				assert.ok(text.includes(TRIGGERS[event]) && !/quick pass|go to owner|works on iteration/.test(text), text);
				assert.deepEqual(session.facts(), before);
				session.background = false;
				assert.equal(session.fire(event).kind, "accepted", "the work has ended");
				assert.equal(session.state, "S6");
			}
		}
	},
);

plainTest("what an agent event comes to: its answer, and the line to announce", () => {
	assert.deepEqual(advance(null, "S4"), { text: "The workflow is off. Nothing changed.", isError: true, message: null, reset: null });
	const session = sessionIn("S3");
	const unknown = advance(session.harness, "S7");
	assert.ok(unknown.isError && unknown.message === null && /no agent event leads to "S7".*From here: /.test(unknown.text));
	const moved = advance(session.harness, "S4");
	assert.ok(!moved.isError && moved.message === moved.text && moved.text.includes("S4 (IMPLEMENT)"));
	writeFileSync(project.paths().stored, "{ broken");
	const broken = advance(session.harness, "S6");
	assert.ok(broken.isError && /failed because .*not valid JSON/.test(broken.text));
	assert.match(broken.message ?? "", /REPAIR mode/, "announced although the event changed nothing");
});

plainTest("no text of a harness names another host than its own", () => {
	const names = (host: Host) => {
		const texts: string[] = [];
		const show = (outcome: Outcome) => texts.push(JSON.stringify(outcome));
		for (const state of STATES) {
			fresh();
			const session = sessionIn(state, "me", host);
			texts.push(session.harness.section());
			session.running = true;
			show(session.fire("human: proceed"));
			session.running = false;
			show(session.harness.command("workflow off"));
			show(session.fire("human: proceed"));
			show(session.harness.command("workflow on"));
			show(session.fire("human: repair"));
			show(session.fire("human: proceed"));
			texts.push(session.harness.section());
		}
		const lost = sessionIn("S2", "owner", host);
		rmSync(lost.path);
		show(new Session("me", host).fire("human: go to owner"));
		lost.stored = newSession();
		texts.push(lost.harness.check() ?? "");
		// The folder of a test has "pi" in its name.
		return texts.join("\n").replaceAll(project.base, "");
	};
	const [pi, claude] = [names(PI_HOST), names(CLAUDE)];
	assert.ok(/\bpi\b/.test(pi) && pi.includes("/reload ends") && pi.includes("`bash_approved`"));
	assert.ok(!/Claude|reload-plugins|host's own/.test(pi));
	assert.ok(claude.includes("Claude Code") && claude.includes("/reload-plugins ends") && claude.includes("- A rule of the host's own."));
	assert.ok(claude.includes("Shell: ask the human.") && !/\bpi\b|\/reload\b(?!-plugins)|bash_approved/.test(claude));
});

/** Situations the harness cannot interpret, each with what makes it. */
const TROUBLE: Record<string, () => Session> = {
	"an open iteration the harness cannot read": () => {
		const session = new Session("me");
		mkdirSync(dirname(project.paths().stored), { recursive: true });
		writeFileSync(project.paths().stored, "{ broken");
		return session;
	},
	"the same in the scope that is not current": () => {
		const session = new Session("me");
		mkdirSync(dirname(project.paths("workflow").stored), { recursive: true });
		writeFileSync(project.paths("workflow").stored, "{ broken");
		return session;
	},
	"a session in S3 while another session owns the open iteration": () => {
		const session = sessionIn("S3");
		writeStored(project.paths().stored, { open: { id: 1, harness: "pi", sessionId: "other", sessionPath: "", startedAt: "" }, lastId: 1 });
		return session;
	},
	"a session in S2 whose iteration is gone": () => {
		const session = sessionIn("S2");
		writeStored(project.paths().stored, { open: null, lastId: 1 });
		return session;
	},
	"a session in S6 whose iteration is gone": () => {
		const session = sessionIn("S6");
		writeStored(project.paths().stored, { open: null, lastId: 1 });
		return session;
	},
	"a session in S1 that owns an iteration": () => {
		const session = new Session("me");
		writeStored(project.paths().stored, { open: { id: 4, harness: "pi", sessionId: "me", sessionPath: "", startedAt: "" }, lastId: 4 });
		return session;
	},
};

specTest(
	"a condition the harness cannot interpret leads to repair mode at the next look and at the next event",
	[covers("harness.md", "When the harness finds a session or a scope's open iteration in a condition the harness cannot interpret, the harness fires `harness: repair` immediately.")],
	() => {
		for (const [name, make] of Object.entries(TROUBLE)) {
			fresh();
			const looked = make();
			const state = looked.state;
			assert.match(looked.harness.check() ?? "", /REPAIR mode.*Cause: /, name);
			assert.equal(looked.harness.mode, "repair");
			assert.equal(looked.harness.check(), null, "says it once");
			assert.ok(looked.harness.section().includes("REPAIR mode"));

			fresh();
			const fired = make();
			const disk = project.snapshot();
			const outcome = fired.fire("human: abandon");
			assert.equal(outcome.kind, "repair", name);
			assert.equal(fired.state, state);
			assert.deepEqual(project.snapshot(), disk);
		}
	},
);

specTest(
	"a plan or an archived file that git tracks leads to repair mode instead of an iteration",
	[covers("workflow.md", "When git tracks the scope's `PLAN.md` or a file in the scope's archive, the harness fires `harness: repair` instead of starting the iteration.")],
	() => {
		for (const scope of SCOPES) {
			const root = scope === "project" ? "" : "workflow/";
			for (const file of ["PLAN.md", "archive/PLAN-1.md"]) {
				fresh();
				project.initGit();
				project.write(root + file, "old");
				project.git("add", root + file);
				// Git still tracks a plan that is gone from the disk.
				if (file === "PLAN.md") rmSync(project.paths(scope).plan);
				const open = (id: string) => {
					const session = new Session(id);
					if (scope === "workflow") session.fire("human: work on the workflow");
					return session;
				};
				const session = open("me");
				const { disk, saved } = session.facts();
				const outcome = session.fire("human: proceed");
				assert.ok(outcome.kind === "repair" && outcome.cause.includes(file) && outcome.cause.includes("git rm --cached"), `${scope} ${file}`);
				assert.equal(session.harness.mode, "repair");
				assert.equal(session.state, "S1");
				assert.deepEqual([session.facts().disk, session.facts().saved], [disk, saved]);

				project.git("rm", "-q", "--cached", root + file);
				assert.equal(open("next").fire("human: proceed").kind, "accepted");
			}
		}
	},
);

plainTest("a failing step hands the situation to repair mode and moves no state", () => {
	const taken = sessionIn("S6");
	project.write("archive/PLAN-1.md", "taken");
	const outcome = taken.fire("human: proceed");
	assert.ok(outcome.kind === "repair" && outcome.cause.includes("archive/PLAN-1.md"));
	assert.equal(taken.state, "S6");

	fresh();
	const leftover = new Session("me");
	project.write("PLAN.md", "left over");
	assert.equal(leftover.fire("human: proceed").kind, "repair");
	assert.equal(leftover.state, "S1");

	fresh();
	const lost = sessionIn("S2", "owner");
	rmSync(lost.path);
	const blocked = new Session("me");
	const gone = blocked.fire("human: go to owner");
	assert.ok(gone.kind === "repair" && gone.cause.includes("owner"));

	// The session's state cannot be stored: the iteration does not start or end either.
	for (const [state, event] of [["S1", "human: proceed"], ["S2", "human: proceed"], ["S6", "human: proceed"], ["S4", "human: abandon"], ["S1", "human: work on the workflow"]] as const) {
		fresh();
		const unsaved = sessionIn(state);
		project.write("specs/edge-spike.md", "brief");
		project.write("spike-scratch/probe.ts", "probe");
		if (state === "S1") writeStored(project.paths().stored, { open: null, lastId: 0 });
		const before = unsaved.facts();
		unsaved.broken = true;
		const failed = unsaved.fire(event);
		assert.ok(failed.kind === "repair" && failed.cause.includes("disk full"), `${state} ${event}`);
		assert.equal(unsaved.state, state);
		const { disk, saved, scope } = unsaved.facts();
		assert.deepEqual([disk, saved, scope], [before.disk, before.saved, before.scope], `${state} ${event}`);
	}
});

plainTest("an end that fails after the state was stored puts the state back", () => {
	const session = sessionIn("S6");
	project.write("spike-scratch/locked/file", "x");
	chmodSync(join(project.paths().scratch, "locked"), 0o555);
	const outcome = session.fire("human: proceed");
	chmodSync(join(project.paths().scratch, "locked"), 0o755);
	assert.equal(outcome.kind, "repair");
	assert.deepEqual(session.harness.place, { state: "S6", iteration: 1 });
	assert.deepEqual(session.saved.at(-1)!.places.project, { state: "S6", iteration: 1 });
	assert.equal(readStored(project.paths().stored).open?.id, 1);
	assert.ok(project.has("PLAN.md") && !project.has("archive/PLAN-1.md"));
});

specTest(
	"a session that another process has moved on does not go on from its old state",
	[
		covers("workflow.md", "A session is always in exactly one state per scope."),
		covers("harness.md", "Only one scope is current per session."),
	],
	() => {
		const same: SessionState = { current: "project", places: { project: { state: "S2", iteration: 1 }, workflow: { state: "S1", iteration: null } } };
		const otherState: SessionState = { ...same, places: { ...same.places, project: { state: "S4", iteration: 1 } } };
		const otherCurrentScope: SessionState = { ...same, current: "workflow" };
		for (const moved of [otherState, otherCurrentScope]) {
			fresh();
			const session = sessionIn("S2");
			session.stored = same;
			assert.equal(session.harness.check(), null);
			session.stored = moved;
			const disk = project.snapshot();
			const outcome = session.fire("human: proceed");
			assert.ok(outcome.kind === "repair" && outcome.cause.includes("another pi process"));
			assert.deepEqual(project.snapshot(), disk);
		}
	},
);

specTest(
	"every accepted event yields one line that names the new state or mode and the duty there",
	[
		covers("harness.md", "For every accepted event of any event table, the harness announces the outcome to the human and to the agent."),
		covers("harness.md", "The announcement is the transition message: one line, naming the new state or mode and what to do, or not to do, there."),
	],
	() => {
		for (const state of STATES) {
			for (const event of EVENTS) {
				fresh();
				const session = sessionIn(state);
				const outcome = session.fire(event);
				if (outcome.kind !== "accepted") continue;
				assert.ok(!outcome.message.includes("\n"), outcome.message);
				const named = event === "human: repair" ? "REPAIR mode" : stateLabel(session.state);
				assert.ok(outcome.message.includes(named), outcome.message);
				assert.ok(outcome.message.split(". ").length >= 2, "says what to do");
				assert.equal(outcome.startsTurn, actorOf(event) === "human" && findRow(state, event as never) !== null && ["S2", "S3", "S4Q"].includes(session.state), `${state} ${event}`);
			}
		}
	},
);

plainTest("a stuck plan arrives in S2 with the duty the spec gives it", () => {
	const session = sessionIn("S3");
	const outcome = session.fire("agent: plan stuck");
	assert.ok(outcome.kind === "accepted" && /Explain why the plan is stuck, then ask the human/.test(outcome.message));
});

plainTest("the paths in a message belong to the current scope", () => {
	const session = new Session("me");
	session.fire("human: work on the workflow");
	const outcome = session.fire("human: proceed");
	assert.ok(outcome.kind === "accepted" && outcome.message.includes("workflow/workflow/specs/ and workflow/spec-of-specs/specs/"));
});

plainTest("the owner session announces the arrival, also when its other scope is current", () => {
	const owner = sessionIn("S2", "owner");
	owner.memory.arrival = { sessionId: "owner", scope: "project", id: 1 };
	assert.match(owner.harness.arrive() ?? "", /owns iteration 1 of the project scope\. Now S2 \(SPEC\)/);
	assert.equal(owner.harness.arrive(), null);
	owner.fire("human: work on the workflow");
	owner.memory.arrival = { sessionId: "owner", scope: "project", id: 1 };
	assert.match(owner.harness.arrive() ?? "", /current scope is workflow, S1 \(ALIGN\).*`?\/workflow project`? goes to the project scope/);
	owner.memory.arrival = { sessionId: "somebody", scope: "project", id: 1 };
	assert.equal(owner.harness.arrive(), null);
});

plainTest("the state table and the consistency rule agree on where an iteration can be open", () => {
	for (const state of STATES) {
		fresh();
		const session = sessionIn(state);
		const { iteration } = session.harness.place;
		const rule = STATE_TABLE[state].iteration;
		assert.ok(rule === "either" || (rule === "always") === (iteration !== null), state);
	}
	const scopes: Scope[] = [...SCOPES];
	assert.equal(scopes.length, 2);
});

plainTest("only the way from S3 to S4 resets the model context; an iteration without stored specs says so", () => {
	for (const state of STATES) {
		for (const event of TRANSITION_EVENTS) {
			fresh();
			const outcome = sessionIn(state).fire(event);
			if (outcome.kind === "accepted") assert.equal(outcome.reset !== undefined, state === "S3" && event === "agent: plan ready", `${state} ${event}`);
		}
	}
	fresh();
	const session = sessionIn("S3");
	const { stored } = project.paths();
	const { open, lastId } = readStored(stored);
	const { specs, ...older } = open!;
	assert.ok(specs);
	writeStored(stored, { open: older, lastId });
	const { reset } = advance(session.harness, "S4");
	assert.match(reset!, /# Plan — iteration 1[\s\S]*holds no copy of the specs/);
});

plainTest("the reset names both spec sets of the workflow scope and shows a change in either, also for an older iteration", () => {
	const paths = project.paths("workflow");
	const open = { id: 1, harness: "pi", sessionId: "me", sessionPath: "", startedAt: "" } as const;
	project.write("workflow/PLAN.md", "# Plan");
	project.write("PLAN.md", "# Plan");
	const specs = readSpecs(paths);
	const same = resetText(paths, { ...open, specs });
	assert.ok(same.includes(`The specs in ${project.dir}/workflow/workflow/specs and ${project.dir}/workflow/spec-of-specs/specs have not changed`), same);
	assert.ok(resetText(paths, open).includes(`in ${project.dir}/workflow/workflow/specs and ${project.dir}/workflow/spec-of-specs/specs.`));
	project.write("workflow/workflow/specs/harness.md", "# Harness\nfirst\n");
	project.write("workflow/spec-of-specs/specs/spec.md", "# How to write a spec\nsecond\n");
	const changed = resetText(paths, { ...open, specs });
	for (const words of ['spec-sets="workflow/specs/, spec-of-specs/specs/"', "+first", "+second"]) assert.ok(changed.includes(words), changed);
	const older = resetText(project.paths(), { ...open, specs: { "feature.md": "# Old feature\n" } });
	assert.ok(older.includes("-# Old feature") && older.includes("+# Feature") && !older.includes("deleted file"), older);
});

plainTest("a plan nobody can read keeps the session in S3, in repair mode", () => {
	const session = sessionIn("S3");
	rmSync(project.paths().plan);
	const { isError, reset } = advance(session.harness, "S4");
	assert.ok(isError && reset === null);
	assert.equal(session.state, "S3");
	assert.equal(session.harness.mode, "repair");
});
