/**
 * SPEC: spec.md rule 22 says which requirements a test of the prompt text covers. The quotes come from
 * the specs by way of the generated file.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eachScope, newSession, type Place } from "../../src/harness/session.ts";
import { duty } from "../../src/harness/messages.ts";
import { FIRING_TEXT, GATE_TEXT, KEYWORD_TEXT, REPAIR_TEXT, SCOPE_TEXT, SPIKE_TEXT, STATE_TEXT } from "../../src/harness/spec-text.generated.ts";
import { type SectionView, stateSection } from "../../src/harness/state-section.ts";
import type { OpenIteration } from "../../src/artifacts/stored-iteration.ts";
import type { FiredEvent } from "../../src/harness/events.ts";
import { TRIGGERS } from "../../src/harness/triggers.ts";
import { PI_HOST } from "../../src/pi/host.ts";
import { SCOPES, type Scope } from "../../src/workflow/scopes.ts";
import { STATES, STATE_TABLE, type State, stateLabel } from "../../src/workflow/states.ts";
import { actorOf, rowsFrom } from "../../src/workflow/transitions.ts";
import { covers, plainTest, prompts, type Quote, specTest } from "../support/spec-test.ts";
import { PLUGIN_ROOT } from "../support/project.ts";

const ME = "session-me";

function view(state: State, options: { scope?: Scope; repair?: string; foreign?: boolean } = {}): SectionView {
	const scope = options.scope ?? "project";
	const owns = STATE_TABLE[state].iteration === "always";
	const place: Place = { state, iteration: owns ? 7 : null };
	const session = { ...newSession(), current: scope };
	session.places[scope] = place;
	const mine: OpenIteration = { id: 7, harness: "pi", sessionId: owns ? ME : "session-other", sessionPath: "/x", startedAt: "" };
	return {
		session,
		sessionId: ME,
		open: eachScope((each) => (each === scope && (owns || options.foreign) ? mine : null)),
		repair: options.repair ?? null,
		triggers: TRIGGERS,
		host: PI_HOST,
	};
}

/** The heading of a state in workflow.md. */
const heading = (state: State) => `workflow.md#${state} ${STATE_TABLE[state].name}` as const;

/** The quotes in a generated text: the rule, and the example that follows it. */
const quotes = (texts: readonly string[]) => texts.flatMap((text) => text.split(/ (?=\*Example:\*)/));

const section = (...args: Parameters<typeof view>) => stateSection(view(...args));

for (const state of STATES.filter((each) => each !== "S4Q")) {
	specTest(`the state section carries every rule of ${state}`, [prompts(heading(state), ...quotes(STATE_TEXT[state].rules))], () => {
		for (const scope of SCOPES) {
			for (const rule of STATE_TEXT[state].rules) assert.ok(section(state, { scope }).includes(`- ${rule}`), rule);
		}
	});
}

specTest(
	"S4Q carries its own rules and those of S4, less the one about plan wrong",
	[prompts(heading("S4Q"), ...quotes(STATE_TEXT.S4Q.rules))],
	() => {
		const text = section("S4Q");
		const [left, kept] = [STATE_TEXT.S4.rules.filter((rule) => rule.includes("plan wrong")), STATE_TEXT.S4.rules.filter((rule) => !rule.includes("plan wrong"))];
		assert.equal(left.length, 1);
		for (const rule of [...STATE_TEXT.S4Q.rules, ...kept]) assert.ok(text.includes(`- ${rule}`), rule);
		assert.ok(!text.includes(left[0]!));
		assert.ok(text.indexOf(STATE_TEXT.S4Q.rules[0]) < text.indexOf(kept[0]!), "what stands in for the plan comes first");
	},
);

specTest(
	"the state section carries the criteria of each gate where the event can be fired",
	[
		prompts("workflow.md#Alignment", ...GATE_TEXT.alignment),
		prompts("workflow.md#Plan", ...GATE_TEXT.plan),
		prompts("workflow.md#Build", ...GATE_TEXT.build),
		prompts("workflow.md#Quick start", ...GATE_TEXT["quick start"]),
		prompts("workflow.md#Quick build", ...GATE_TEXT["quick build"]),
		prompts("workflow.md#Gates", ...FIRING_TEXT),
		covers("workflow.md", "A gate is the set of criteria that a row's event meets before the event passes.", "Every criterion of a gate carries a keyword."),
	],
	() => {
		const gates = { S1: ["alignment"], S3: ["plan"], S4: ["build"], S5: ["quick start"], S4Q: ["build", "quick build"] } as const;
		for (const [state, names] of Object.entries(gates)) {
			for (const criterion of names.flatMap((name) => [...GATE_TEXT[name]])) {
				assert.ok(section(state as State).includes(`  - ${criterion}`), `${state}: ${criterion}`);
				assert.match(criterion, /\b(MUST|SHOULD)( NOT)?\b|criteria of the build gate/);
			}
		}
		for (const state of ["S3", "S4", "S4Q"] as const) assert.ok(section(state).includes(FIRING_TEXT[0]));
	},
);

specTest(
	"the section tells the state, what it allows and how to move on",
	[
		covers("harness.md", "The section tells the agent the current state, what that state allows and when to move to the next state."),
		covers("harness.md", "The section names the current scope, its root and its spec sets, and the other scope with its state and iteration."),
		prompts("workflow.md#The two scopes", ...quotes(SCOPE_TEXT)),
	],
	() => {
		for (const scope of SCOPES) {
			for (const state of STATES) {
				const text = section(state, { scope });
				assert.ok(text.startsWith(`# Workflow: ${stateLabel(state)}, ${scope} scope`));
				assert.ok(text.includes(`Current scope: ${scope}, root \`${scope === "project" ? "." : "workflow/"}\`: ${stateLabel(state)}`));
				for (const line of SCOPE_TEXT) assert.ok(text.includes(line));
				assert.match(text, new RegExp(`Other scope: ${scope === "project" ? "workflow" : "project"}, root .*: S1 \\(ALIGN\\), no open iteration`));
				for (const row of rowsFrom(state)) {
					const who = actorOf(row.event) === "agent" ? "you call" : "the human uses";
					const line = `- \`${row.event}\` leads to ${stateLabel(row.to)}: ${who} \`${TRIGGERS[row.event]}\`.`;
					assert.ok(text.includes(line), `${state}: ${line}`);
				}
				const own = rowsFrom(state).some((row) => actorOf(row.event) === "agent");
				assert.equal(text.includes("- You cannot move on from here yourself. A message moves nothing."), !own, state);
				const root = scope === "project" ? "" : "workflow/";
				const plan = STATE_TABLE[state].iteration === "always" ? ` plan \`${root}PLAN.md\`,` : "";
				const sets = scope === "project" ? "spec set `specs/`" : "spec sets `workflow/workflow/specs/` and `workflow/spec-of-specs/specs/`";
				assert.ok(text.includes(`Paths of this scope, from the project root: ${sets},${plan} archive \`${root}archive/\`.`), state);
			}
		}
		const both = view("S1");
		both.session.places.workflow = { state: "S3", iteration: 4 };
		both.open.workflow = { id: 4, harness: "pi", sessionId: ME, sessionPath: "/x", startedAt: "" };
		assert.ok(stateSection(both).includes("Other scope: workflow, root `workflow/`: S3 (PLAN), open iteration 4, owned by this session."));
		assert.ok(stateSection({ ...both, repair: "x", unknown: true }).includes("Other scope: workflow, root `workflow/`: state unknown,"));
		assert.ok(section("S3").includes("open iteration 7, owned by this session"));
		assert.ok(section("S1", { foreign: true }).includes("open iteration 7, owned by another session (session-other), this session is blocked"));
	},
);

specTest(
	"in repair mode the section carries the rules of repair mode instead of a state's",
	[prompts("harness.md#Repair mode", ...REPAIR_TEXT)],
	() => {
		const text = section("S3", { repair: "the file is broken" });
		for (const rule of REPAIR_TEXT) assert.ok(text.includes(`- ${rule}`), rule);
		const details = STATE_TEXT.S4.rules.filter((rule) => rule.includes("private detail"));
		assert.equal(details.length, 2);
		for (const rule of details) assert.ok(text.includes(`- ${rule}`), rule);
		assert.ok(text.includes("Cause: the file is broken."));
		assert.ok(!text.includes("Rules of S3"));
	},
);

specTest(
	"the states that work on a spike iteration carry its rules",
	[
		prompts("spike-iterations.md", ...SPIKE_TEXT.pattern, SPIKE_TEXT.brief[1], ...SPIKE_TEXT.banner, ...SPIKE_TEXT.plan, ...SPIKE_TEXT.scratch),
		prompts("artifacts.md", SPIKE_TEXT.brief[0]),
		covers(
			"spike-iterations.md",
			"A spike iteration's workflow is the normal workflow.",
			"A spike iteration adds no state, no gate, no event and no word to the rules of any state.",
			"The scope holds one scratch folder for throwaway code, named in `artifacts.md`.",
		),
	],
	() => {
		const carried = (state: State, rules: readonly string[]) => {
			for (const rule of rules) assert.ok(section(state).includes(rule), `${state}: ${rule}`);
		};
		carried("S2", [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.brief, ...SPIKE_TEXT.banner]);
		carried("S3", [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.plan]);
		carried("S4", [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.plan, ...SPIKE_TEXT.scratch]);
		carried("S4Q", [...SPIKE_TEXT.pattern, ...SPIKE_TEXT.scratch]);
		// Its own paragraph, below the rules of the state.
		for (const state of ["S2", "S3", "S4", "S4Q"] as const) {
			assert.ok(section(state).indexOf("Only in a spike iteration") > section(state).indexOf("Moving on:"));
			assert.ok(section(state).includes("brief `specs/<topic>-spike.md`, scratch folder `spike-scratch/`"));
			assert.ok(section(state, { scope: "workflow" }).includes("brief `workflow/workflow/specs/<topic>-spike.md` or `workflow/spec-of-specs/specs/<topic>-spike.md`, scratch folder `workflow/spike-scratch/`"));
		}
	},
);

plainTest("the agent reads where the spec of specs is before it edits a spec, in both scopes", () => {
	for (const scope of SCOPES) {
		assert.ok(section("S2", { scope }).includes("The spec of specs is `workflow/spec-of-specs/specs/spec.md` and `workflow/spec-of-specs/specs/spec-review.md`: read both before"));
	}
});

plainTest("the section explains the keywords in the words of the spec of specs", () => {
	for (const state of STATES) for (const line of KEYWORD_TEXT) assert.ok(section(state).includes(`- ${line}`));
	assert.equal(KEYWORD_TEXT.length, 6);
	for (const line of KEYWORD_TEXT) assert.ok(section("S1", { repair: "" }).includes(`- ${line}`));
});

const SPIKE_RULE = prompts("spike-iterations.md", "In a spike iteration, the agent SHOULD NOT modify any spec.");
/**
 * The part of a transition message that is written by hand. Each line rests on the quoted sentences:
 * when one of them changes, read the line again.
 */
const DUTIES: { state: State; event?: FiredEvent; says: string; rests: Quote[] }[] = [
	{ state: "S1", says: "Agree with the human on the intent.", rests: prompts(heading("S1"), "The agent SHOULD keep asking until the intent admits only one reading.") },
	{ state: "S2", event: "human: proceed", says: "Write the agreed change into the specs in specs/; in a spike iteration, write only the spike brief there.", rests: [...prompts(heading("S2"), "The agent MAY modify any `.md` file directly in the folder of a spec set of the current scope"), ...SPIKE_RULE] },
	{ state: "S2", event: "agent: plan stuck", says: "Explain why the plan is stuck, then ask the human for help, before modifying any spec in specs/.", rests: prompts(heading("S2"), "the agent SHOULD explain why the plan is stuck before modifying any spec. The agent SHOULD then ask the human for help") },
	{ state: "S2", event: "human: work on the project", says: "Work on the specs in specs/, and write only what the human agreed to; in a spike iteration, only the spike brief.", rests: [...prompts(heading("S2"), "The agent SHOULD ask instead of deciding a detail on the human's behalf."), ...SPIKE_RULE] },
	{ state: "S3", says: "Write the plan into PLAN.md, then call workflow_advance.", rests: prompts(heading("S3"), "The agent MAY modify the current scope's `PLAN.md`") },
	{ state: "S4", says: "Do the work PLAN.md describes and nothing beyond it, report, then call workflow_advance.", rests: [...prompts(heading("S4"), "The agent SHOULD follow the plan.", "The agent SHOULD NOT add or clean up what the plan does not contain."), ...prompts("workflow.md#Build", "The agent SHOULD report what changed, how it was verified and what was not run.")] },
	{ state: "S5", says: "Agree with the human on the small change.", rests: prompts("workflow.md#Quick start", "the agent SHOULD confirm that the change is small and agreed") },
	{ state: "S4Q", says: "Do the agreed change and nothing beyond it, report, then call workflow_advance.", rests: prompts(heading("S4Q"), "The rules of `S4` apply in `S4Q`, with the agreed change standing in for the plan.") },
	{ state: "S6", says: "The human tests the result; answer questions and point at where to look.", rests: prompts(heading("S6"), "The agent MAY answer questions, explain the change, point at where to look") },
	{ state: "S7", says: "The human reflects on the iteration.", rests: prompts(heading("S7"), "The agent MUST NOT act in `S7`.") },
];

specTest(
	"the duty in a transition message: what to do, then what not to do in the spec's words",
	[prompts("harness.md", "one line, naming the new state or mode and what to do, or not to do, there"), ...DUTIES.map(({ rests }) => rests)],
	() => {
		for (const { state, event, says } of DUTIES) {
			const forbidden = STATE_TEXT[state].rules.filter((rule) => rule.includes("MUST NOT"));
			assert.equal(duty(state, "project", event ?? null), [says, ...forbidden].join(" "));
			const inWorkflow = says
				.replace("specs/", `workflow/workflow/specs/ ${event === "agent: plan stuck" ? "or" : "and"} workflow/spec-of-specs/specs/`)
				.replace("PLAN.md", "workflow/PLAN.md");
			assert.equal(duty(state, "workflow", event ?? null), [inWorkflow, ...forbidden].join(" "));
		}
		assert.deepEqual([...new Set(DUTIES.map(({ state }) => state))].sort(), [...STATES].sort());
	},
);

specTest(
	"the plan template says what the plan gate asks for, and names the triggers as they are",
	[prompts("workflow.md#Plan", ...GATE_TEXT.plan)],
	() => {
		// Written by hand and rests on the quoted criteria: when one of them changes, read it again.
		const template = readFileSync(join(PLUGIN_ROOT, "templates/PLAN.md"), "utf8").replace(/\s+/g, " ");
		for (const words of [
			"One iteration only. Every step concrete and verifiable.",
			"For a step that later decisions depend on, say what each outcome implies.",
			"Do not plan past the specs.",
			"Name every quality check under Verification.",
			`take the work back to \`S2\` with \`${TRIGGERS["agent: plan stuck"]}\``,
			`When the plan is ready, move on with \`${TRIGGERS["agent: plan ready"]}\``,
			"`archive/PLAN-<id>.md`",
		]) assert.ok(template.includes(words), words);
	},
);
