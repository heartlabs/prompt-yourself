/** The tables and names of the specs, compared with the tables of the code. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ARCHIVE, archivedPlan, BRIEF_SUFFIX, PLAN, SCRATCH, SPEC_OF_SPECS, SPIKE_SPEC, TEMPLATE, projectSlug, scopePaths } from "../../src/artifacts/paths.ts";
import { isPluginCommand, PLUGIN_COMMANDS, SESSION_EVENTS } from "../../src/harness/events.ts";
import { ADVANCE, BACK_TO_ALIGNING, PROCEED, TRIGGERS, WORKFLOW } from "../../src/harness/triggers.ts";
import { PROCEED_KEYS } from "../../src/pi/triggers.ts";
import { SCOPE_ROOTS, SCOPES, SPEC_SETS } from "../../src/workflow/scopes.ts";
import { ACTIVE, STATE_TABLE, STATES } from "../../src/workflow/states.ts";
import { failedCriterion, type GuardView, TRANSITION_EVENTS, TRANSITION_TABLE } from "../../src/workflow/transitions.ts";
import { SPEC_OF_SPECS_DIR, type SpecFile, SPECS_DIR, WORKFLOW_SPECS } from "../../tools/spec-reader.ts";
import { isCurrent } from "../../tools/sync-spec.ts";
import { checkSpecs } from "../../../spec-of-specs/src/check.ts";
import { type Block, sentencesOf } from "../../../spec-of-specs/src/spec-reader.ts";
import { PLUGIN_ROOT } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

const { readBlocks, sectionBlocks, subheadings, tableRows } = WORKFLOW_SPECS;

/** Every body row of a table, quoted. */
function rowsOf(file: SpecFile, section: string[]) {
	const body = (block: Block) => block.kind === "row" && !/^\|[\s|:-]+$/.test(block.text);
	return covers(file, ...sectionBlocks(file, section).filter(body).slice(1).map((block) => block.text));
}

plainTest("the generated rule texts are up to date: npm run sync-spec", () => {
	assert.ok(isCurrent());
});

specTest(
	"the transition table is the spec's, row for row",
	[rowsOf("workflow.md", ["Transitions", "Table"])],
	() => {
		const dash = (cell: string) => (cell === "—" ? null : cell);
		const spec = tableRows("workflow.md", ["Transitions", "Table"]).map(([from, event, gate, to, action]) => ({
			from,
			event,
			gate: dash(gate!),
			to,
			action: dash(action!),
		}));
		assert.deepEqual(TRANSITION_TABLE, spec);
	},
);

specTest(
	"the states are the spec's, with their names",
	[covers("workflow.md", "`Active` is the superstate of `S2` to `S6`, including `S4Q`.")],
	() => {
		const headings = subheadings("workflow.md", "States").filter((heading) => /^S\d/.test(heading));
		assert.deepEqual(
			headings.sort(),
			STATES.map((state) => `${state} ${STATE_TABLE[state].name}`).sort(),
		);
		assert.deepEqual([...ACTIVE].sort(), STATES.filter((state) => state !== "S1" && state !== "S7").sort());
	},
);

specTest(
	"the scopes, their roots and their spec sets are the spec's",
	[rowsOf("workflow.md", ["The two scopes"]), covers("workflow.md", "The workflow scope's root is a folder inside the project root.")],
	() => {
		assert.deepEqual(tableRows("workflow.md", ["The two scopes"]), SCOPES.map((scope) => [scope, SCOPE_ROOTS[scope], SPEC_SETS[scope].join(", ")]));
	},
);

specTest(
	"the session events are the spec's",
	[rowsOf("harness.md", ["Session events", "Table"])],
	() => {
		const rows = tableRows("harness.md", ["Session events", "Table"]);
		assert.deepEqual(rows.map(([event]) => event), Object.keys(SESSION_EVENTS));
		for (const [event, effect] of rows) {
			const scope = /makes the (\w+) scope current/.exec(effect!)?.[1] ?? null;
			assert.equal(SESSION_EVENTS[event as keyof typeof SESSION_EVENTS], scope, event);
		}
	},
);

specTest(
	"off and on are commands that fire no event",
	[covers("interface.md", "`/workflow disable` and `/workflow enable` fire no event: they act on the harness itself.")],
	() => {
		const commands = WORKFLOW.filter(({ event }) => isPluginCommand(event));
		assert.deepEqual(commands.map(({ word, event }) => [word, event]), [["disable", "workflow off"], ["enable", "workflow on"]]);
	},
);

specTest(
	"every trigger fires the event the spec names, and every event has one",
	[
		rowsOf("interface.md", ["Slash commands", "Events"]),
		covers("interface.md", "Every trigger fires the event the table names, and nothing else."),
		covers("workflow.md", "Every event belongs to exactly one event table, and the table names what the event acts on."),
	],
	() => {
		const code: [string, string][] = [
			...PROCEED.map(({ word, event }): [string, string] => [`/proceed ${word}`.trim(), event]),
			...WORKFLOW.filter(({ event }) => !isPluginCommand(event)).map(({ word, event }): [string, string] => [`/workflow ${word}`, event]),
			[`the S7 selector's ${BACK_TO_ALIGNING}`, "human: done reflecting"],
			...Object.entries(ADVANCE).map(([state, event]): [string, string] => [`workflow_advance({ state: "${state}" })`, event]),
		];
		const spec = tableRows("interface.md", ["Slash commands", "Events"]) as [string, string][];
		assert.deepEqual(new Map(code), new Map(spec));
		assert.equal(code.length, spec.length);

		const events = [...TRANSITION_EVENTS, ...Object.keys(SESSION_EVENTS)];
		assert.equal(new Set(events).size, events.length, "no event stands in two tables");
		assert.deepEqual(Object.keys(TRIGGERS).sort(), [...events.filter((event) => event !== "harness: repair"), ...PLUGIN_COMMANDS].sort());
	},
);

specTest(
	"every artifact has the name and path of the spec",
	[
		covers(
			"artifacts.md",
			"Each spec set lives in the folder `workflow.md` names for it, one `.md` file per spec.",
			"A spike brief lives at `<topic>-spike.md` in the folder of any spec set of the scope.",
			"The plan of the open iteration lives at `PLAN.md`.",
			"An archived plan lives at `archive/PLAN-<id>.md`.",
			"The scratch folder lives at `spike-scratch/`, and its ignore file at `spike-scratch/.gitignore`.",
			"The plan template lives at `workflow/workflow/templates/PLAN.md`, relative to the project root.",
			"The stored open iteration of a scope lives at `<workflow-dir>/<project-slug>.<scope>.json`, outside the repository.",
		),
		covers("workflow.md", "Every artifact path of a state is relative to the current scope's root."),
		covers("workflow.md", "The artifact paths are the only thing a scope changes about the workflow."),
		covers("pi-plugin.md", "The plugin stores the open iteration of each scope outside the repository, one file per scope, at the path `artifacts.md` names."),
	],
	() => {
		/** The path the spec names after these words. */
		const named = (words: string) => {
			const text = readBlocks("artifacts.md").map((block) => block.text).find((each) => each.includes(words)) ?? "";
			return /^[^`]*`([^`]+)`/.exec(text.slice(text.indexOf(words) + words.length))?.[1];
		};
		assert.equal(named("A spike brief lives at"), `<topic>${BRIEF_SUFFIX}`);
		assert.equal(named("The plan of the open iteration lives at"), PLAN);
		assert.equal(named("An archived plan lives at")?.replace("<id>", "7"), archivedPlan(7));
		assert.equal(named("An archived spike brief lives at"), `${ARCHIVE}/<topic>${BRIEF_SUFFIX}`);
		assert.equal(named("The scratch folder lives at"), `${SCRATCH}/`);
		assert.equal(named("and its ignore file at"), `${SCRATCH}/.gitignore`);
		assert.equal(named("The plan template lives at"), TEMPLATE);
		const slug = projectSlug("/home/me/app");
		assert.equal(slug, "--home-me-app--");
		for (const scope of SCOPES) {
			const root = join("/home/me/app", SCOPE_ROOTS[scope]);
			assert.deepEqual(scopePaths("/home/me/app", "/stored", scope), {
				project: "/home/me/app",
				root,
				specs: tableRows("workflow.md", ["The two scopes"]).find(([name]) => name === scope)![2]!.split(", ").map((folder) => resolve(root, folder)),
				plan: join(root, "PLAN.md"),
				archive: join(root, "archive"),
				scratch: join(root, "spike-scratch"),
				template: "/home/me/app/workflow/workflow/templates/PLAN.md",
				stored: named("The stored open iteration of a scope lives at")?.replace("<workflow-dir>", "/stored").replace("<project-slug>", slug).replace("<scope>", scope),
			});
		}
	},
);

specTest(
	"the guard of a gate is made of exactly its `MUST` criteria",
	[
		covers("workflow.md", "The `MUST` criteria of a gate form its guard."),
		covers("workflow.md", "The session MUST NOT be a blocked session."),
		covers("workflow.md", "The session MUST NOT have running background work."),
		covers("workflow.md", "The criteria of the build gate apply, with the agreed change standing in for the plan."),
	],
	() => {
		const gates = subheadings("workflow.md", "Gates").filter((heading) => !["Context", "Rules"].includes(heading));
		const used = new Set(TRANSITION_TABLE.map(({ gate }) => gate).filter((gate) => gate !== null));
		assert.deepEqual(gates.map((heading) => heading.toLowerCase()).sort(), [...used].sort());
		/** Sentence by sentence, because a bullet may go on to explain a word of its criterion. */
		const criteriaOf = (gate: string) =>
			sectionBlocks("workflow.md", ["Gates", gates.find((each) => each.toLowerCase() === gate)!])
				.filter(({ kind }) => kind === "bullet")
				.flatMap(sentencesOf)
				.filter((sentence) => /\bMUST\b/.test(sentence));
		const fine: GuardView = { blocked: false, backgroundWork: false };
		for (const gate of used) {
			const criteria = [...(gate === "quick build" ? criteriaOf("build") : []), ...criteriaOf(gate)];
			// Each thing a guard looks at goes wrong alone, so that none hides another.
			const refusals = Object.keys(fine).map((wrong) => failedCriterion(gate, { ...fine, [wrong]: true }));
			assert.deepEqual(refusals.filter((criterion) => criterion !== null).sort(), criteria.sort(), gate);
			assert.equal(failedCriterion(gate, fine), null);
		}
	},
);

/** The keys a plugin's file names, as its host spells them. */
function keysOf(file: SpecFile): string[] {
	const { text } = readBlocks(file).find((block) => block.text.startsWith("The key for `/proceed` is"))!;
	return [...text.matchAll(/\(`([^`]+)`\)/g)].map((match) => match[1]!);
}

specTest("the keys are the spec's", [covers("pi-plugin.md", "The key for `/proceed` is `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the fallback.")], () => {
	assert.deepEqual(keysOf("pi-plugin.md"), [...PROCEED_KEYS]);
});

specTest(
	"the human binds the keys of the Claude plugin with the lines of the README, and the plugin leaves that file alone",
	[
		covers(
			"claude-plugin.md",
			"The key for `/proceed` is `⌘P` (`cmd+p`), with `⌃⌥P` (`ctrl+alt+p`) beside it as the fallback.",
			"The human binds both keys to `/proceed` in Claude Code's keybindings.",
			"The plugin never modifies the human's keybindings.",
		),
	],
	() => {
		const readme = readFileSync(join(PLUGIN_ROOT, "README.md"), "utf8");
		const { bindings } = JSON.parse(/```json\n([^]*?)```/.exec(readme)![1]!);
		assert.deepEqual(bindings, [{ context: "Chat", bindings: Object.fromEntries(keysOf("claude-plugin.md").map((key) => [key, "command:proceed"])) }]);
		const source = join(PLUGIN_ROOT, "src/claude");
		for (const file of readdirSync(source, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !name.includes(".claude-plugin"))) {
			assert.ok(!readFileSync(join(source, file), "utf8").includes("keybindings.json"), file);
		}
	},
);

specTest(
	"the file of each plugin names its keys, and the inputs for which it ignores them",
	[covers("interface.md", "The file of the harness implementation names the key, and each input for which the harness ignores the key.")],
	() => {
		const ignored = (file: SpecFile) => readBlocks(file).filter(({ text }) => text.includes("ignores the key")).length;
		assert.deepEqual([keysOf("pi-plugin.md").length, ignored("pi-plugin.md")], [2, 0]);
		assert.deepEqual([keysOf("claude-plugin.md").length, ignored("claude-plugin.md")], [2, 1]);
	},
);

plainTest("the files the prompt points at exist", () => {
	for (const path of [...SPEC_OF_SPECS, SPIKE_SPEC, TEMPLATE]) assert.ok(existsSync(join(PLUGIN_ROOT, "../..", path)), path);
});

plainTest("every link of both spec sets leads to a file, and every spec is reachable from the README", () => {
	for (const folder of [SPECS_DIR, SPEC_OF_SPECS_DIR]) assert.deepEqual(checkSpecs(folder).filter(({ file, rule }) => rule === 1 && !file.endsWith(BRIEF_SUFFIX)), []);
});
