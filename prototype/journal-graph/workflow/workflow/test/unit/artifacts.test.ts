/** Starting and ending an iteration on disk, the stored open iteration, and the spike cleanup. */

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { endIteration, type Owner, startIteration } from "../../src/artifacts/iteration-actions.ts";
import { markPlan } from "../../src/artifacts/plan.ts";
import { archiveName, renameBriefs } from "../../src/artifacts/spike-cleanup.ts";
import { readSpecs, specChanges, storedSpecs } from "../../src/artifacts/spec-changes.ts";
import { readStored, UnreadableIteration, writeStored } from "../../src/artifacts/stored-iteration.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

const NOW = new Date(2026, 11, 30, 1, 15);
const ME = { harness: "pi", sessionId: "me", sessionPath: "/sessions/me.jsonl" } as const;
const OTHER = { harness: "claude", sessionId: "other", sessionPath: "/sessions/other.jsonl" } as const;

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(() => project.remove());

const start = (owner: Owner = ME) => startIteration(project.paths(), owner, NOW);
const end = (id: number, status: "completed" | "abandoned" = "completed") => endIteration(project.paths(), id, status, NOW);

specTest(
	"start iteration allocates an id, makes the session the owner and creates the plan from the template",
	[
		covers("workflow.md", "**start iteration** — the scope allocates a new iteration id, and the session owns the new iteration."),
		covers("workflow.md", "The harness MUST create `PLAN.md` from the template, with the heading `# Plan — iteration <id>`."),
		covers("workflow.md", "An iteration holds one id.", "The session that started the iteration owns it.", "An iteration holds exactly one plan."),
	],
	() => {
		assert.deepEqual(start(), { kind: "started", id: 1 });
		assert.equal(project.read("PLAN.md"), `# Plan — iteration 1\n\n${project.read("workflow/workflow/templates/PLAN.md")}`);
		assert.deepEqual(readStored(project.paths().stored), { open: { id: 1, ...ME, startedAt: NOW.toISOString(), specs: { "specs/feature.md": "# Feature\n" } }, lastId: 1 });
	},
);

specTest(
	"complete and abandon mark the plan, archive it and close the iteration",
	[
		covers("workflow.md", "when the session owns the scope's open iteration, the harness marks the plan `> completed <date>` and ends the iteration."),
		covers("workflow.md", "when the session owns the scope's open iteration, the harness marks the plan `> abandoned <date>` and ends the iteration."),
		covers("workflow.md", "When an iteration ends, the harness archives the plan of the iteration."),
	],
	() => {
		for (const [id, status] of [[1, "completed"], [2, "abandoned"]] as const) {
			start();
			project.write("PLAN.md", `# Plan — iteration ${id}\n\nSteps.\n`);
			assert.deepEqual(end(id, status), { kind: "ended" });
			assert.equal(project.read(`archive/PLAN-${id}.md`), `# Plan — iteration ${id}\n\n> ${status} 2026-12-30\n\nSteps.\n`);
			assert.ok(!project.has("PLAN.md"));
			assert.deepEqual(readStored(project.paths().stored), { open: null, lastId: id });
		}
	},
);

specTest(
	"an iteration id never repeats, not even when the archive is emptied or the stored file is lost",
	[covers("workflow.md", "An iteration id never repeats inside the scope.")],
	() => {
		project.write("archive/PLAN-16.md", "old");
		assert.deepEqual(start(), { kind: "started", id: 17 });
		end(17);
		writeStored(project.paths().stored, { open: null, lastId: 40 });
		assert.deepEqual(start(), { kind: "started", id: 41 });
	},
);

specTest(
	"a scope holds one open iteration: the second session finds the first one's",
	[
		covers("workflow.md", "A scope holds at most one open iteration."),
		covers("harness.md", "Every session in a scope sees the scope's open iteration and the session that owns it."),
		covers("harness.md", "Only the owning session changes the open iteration."),
	],
	() => {
		start(OTHER);
		const before = project.snapshot();
		const second = start(ME);
		assert.equal(second.kind, "blocked");
		assert.equal(second.kind === "blocked" && second.owner.sessionId, "other");
		assert.deepEqual(project.snapshot(), before);
	},
);

plainTest("a plan that lies around without an open iteration is never overwritten", () => {
	project.write("PLAN.md", "somebody's notes");
	const before = project.snapshot();
	const result = start();
	assert.equal(result.kind, "failed");
	assert.deepEqual(project.snapshot(), before);
});

plainTest("a start that fails half way leaves nothing behind", () => {
	const folder = dirname(project.paths().stored);
	writeFileSync(folder, "a file where the folder should be");
	assert.equal(start().kind, "failed");
	assert.ok(!project.has("PLAN.md"));
});

plainTest("an end that fails leaves the disk as it was", () => {
	start();
	project.write("specs/edge-spike.md", "brief");
	project.write("spike-scratch/probe.ts", "probe");
	const cases: [string, () => void, () => void][] = [
		["archive name taken", () => project.write("archive/PLAN-1.md", "taken"), () => {}],
		["store not writable", () => chmodSync(dirname(project.paths().stored), 0o555), () => chmodSync(dirname(project.paths().stored), 0o755)],
		[
			"scratch not deletable",
			() => {
				project.write("spike-scratch/locked/file", "x");
				chmodSync(join(project.paths().scratch, "locked"), 0o555);
			},
			() => chmodSync(join(project.paths().scratch, "locked"), 0o755),
		],
	];
	for (const [name, breakIt, mendIt] of cases) {
		breakIt();
		const before = project.snapshot();
		const result = end(1);
		assert.equal(result.kind, "failed", name);
		const after = project.snapshot();
		mendIt();
		if (name === "scratch not deletable") delete before["project/spike-scratch/probe.ts"], delete after["project/spike-scratch/probe.ts"];
		assert.deepEqual(after, before, name);
		if (name === "archive name taken") {
			// The first case blocks the others, so it goes again.
			project.write("archive/PLAN-1.md", "");
			endCleanup();
		}
	}
	assert.deepEqual(end(1), { kind: "ended" });
});

function endCleanup(): void {
	const { rmSync } = process.getBuiltinModule("node:fs");
	rmSync(join(project.paths().archive, "PLAN-1.md"));
}

plainTest("a missing plan is not archived as an empty one", () => {
	start();
	process.getBuiltinModule("node:fs").rmSync(project.paths().plan);
	assert.equal(end(1).kind, "failed");
	assert.equal(readStored(project.paths().stored).open?.id, 1);
});

specTest(
	"the stored open iteration survives in a file of its own per scope",
	[covers("harness.md", "The open iteration of each scope and its owner survive the end of the harness.", "Both also survive a restart of the harness or of the device.")],
	() => {
		start();
		startIteration(project.paths("workflow"), OTHER, NOW);
		assert.equal(readStored(project.paths("project").stored).open?.sessionId, "me");
		assert.equal(readStored(project.paths("workflow").stored).open?.sessionId, "other");
		assert.ok(project.has("workflow/PLAN.md"));
	},
);

plainTest("the stored file names the owner's harness; a file from before it did is pi's", () => {
	start(OTHER);
	const file = project.paths().stored;
	const data = JSON.parse(readFileSync(file, "utf8"));
	assert.deepEqual([data.version, data.iteration.harness, readStored(file).open?.harness], [5, "claude", "claude"]);
	delete data.iteration.harness;
	writeFileSync(file, JSON.stringify(data));
	assert.deepEqual(readStored(file).open, { id: 1, ...OTHER, harness: "pi", startedAt: NOW.toISOString(), specs: { "specs/feature.md": "# Feature\n" } });
	for (const harness of ["codex", "", null, 1]) {
		writeFileSync(file, JSON.stringify({ ...data, iteration: { ...data.iteration, harness } }));
		assert.throws(() => readStored(file), UnreadableIteration, String(harness));
	}
});

plainTest("a stored file that cannot be interpreted is an error, never an absent iteration", () => {
	const file = project.paths().stored;
	mkdirSync(dirname(file), { recursive: true });
	for (const text of ["", "{", "[]", "null", '{"iteration":{}}', '{"iteration":{"iterationId":1}}', '{"iteration":{"iterationId":0,"sessionId":"a","sessionPath":""}}', '{"iteration":null,"lastIterationId":"x"}']) {
		writeFileSync(file, text);
		assert.throws(() => readStored(file), UnreadableIteration, text);
	}
	mkdirSync(join(project.base, "folder.json"));
	assert.throws(() => readStored(join(project.base, "folder.json")), UnreadableIteration);
	assert.deepEqual(readStored(join(project.base, "missing.json")), { open: null, lastId: 0 });
});

// ---- Git ----------------------------------------------------------------------------------------

specTest(
	"after the start, git ignores the plan and every archived file, in both scopes",
	[covers("workflow.md", "When an iteration starts, the harness MUST make sure that git ignores the scope's `PLAN.md` and every file in the scope's archive.")],
	() => {
		project.initGit();
		for (const [scope, root, specs] of [["project", "", "specs"], ["workflow", "workflow/", "workflow/workflow/specs"]] as const) {
			const paths = project.paths(scope);
			assert.equal(startIteration(paths, ME, NOW).kind, "started");
			assert.equal(project.read(`${root}.gitignore`), "/PLAN.md\n/archive/\n");
			assert.ok(project.has(`${root}PLAN.md`) && !project.untracked().includes(`${root}PLAN.md`));
			project.write(`${specs}/edge-spike.md`, "brief");
			assert.deepEqual(endIteration(paths, 1, "completed", NOW), { kind: "ended" });
			assert.ok(project.has(`${root}archive/PLAN-1.md`) && project.has(`${root}archive/edge-spike.md`));
			assert.deepEqual(project.untracked().filter((file) => file.startsWith(`${root}archive/`)), []);
			assert.ok(project.untracked().includes("src/code.ts"), "nothing else is ignored");
		}
	},
);

plainTest("entries that exist already, also in a parent folder, are enough: no ignore file is written", () => {
	project.initGit();
	const entries = "/PLAN.md\n/archive/\n/workflow/PLAN.md\n/workflow/archive/\n";
	project.write(".gitignore", entries);
	for (const scope of ["project", "workflow"] as const) assert.equal(startIteration(project.paths(scope), ME, NOW).kind, "started");
	assert.equal(project.read(".gitignore"), entries);
	assert.ok(!project.has("workflow/.gitignore"));
});

plainTest("an existing ignore file keeps its content and gets only what is missing, at its end", () => {
	for (const [before, after] of [
		["node_modules/", "node_modules/\n/PLAN.md\n/archive/\n"],
		["/archive/\n", "/archive/\n/PLAN.md\n"],
		["/PLAN.md\n/archive/\n!PLAN.md\n", "/PLAN.md\n/archive/\n!PLAN.md\n/PLAN.md\n"],
	] as const) {
		project.remove();
		project = new Project();
		project.initGit();
		project.write(".gitignore", before);
		assert.equal(start().kind, "started");
		assert.equal(project.read(".gitignore"), after);
		assert.ok(!project.untracked().includes("PLAN.md"));
	}
});

plainTest("a start that fails after the entries were written takes them back", () => {
	project.initGit();
	const fail = () => {
		assert.ok(project.read(".gitignore").endsWith("/PLAN.md\n/archive/\n"), "written before the failure");
		throw new Error("disk full");
	};
	for (const before of [null, "node_modules/"]) {
		if (before !== null) project.write(".gitignore", before);
		assert.equal(startIteration(project.paths(), ME, NOW, fail).kind, "failed");
		assert.ok(!project.has("PLAN.md"));
		assert.equal(project.has(".gitignore") ? project.read(".gitignore") : null, before);
	}
});

plainTest("outside a git repository an iteration starts and writes no ignore file", () => {
	assert.equal(start().kind, "started");
	assert.ok(!project.has(".gitignore"));
});

plainTest("a git that fails for another reason fails the start, with git's message", () => {
	project.initGit();
	writeFileSync(join(project.base, "repository/config"), "[broken");
	const before = project.snapshot();
	const result = start();
	assert.ok(result.kind === "failed" && /bad config/.test(result.cause), JSON.stringify(result));
	assert.deepEqual(project.snapshot(), before);
});

// ---- The spike cleanup --------------------------------------------------------------------------

specTest(
	"the cleanup archives every brief, deletes the scratch contents and renames the brief in the plan",
	[
		covers("workflow.md", "When an iteration ends, the harness runs the spike cleanup of `spike-iterations.md`."),
		covers("spike-iterations.md", "The cleanup runs when any iteration ends, as `workflow.md` states."),
		covers("spike-iterations.md", "The harness deletes all the contents of the scratch folder.", "The harness archives every spike brief of the scope."),
		covers("spike-iterations.md", "When the plan names an archived spike brief, the harness updates the file name in the plan."),
		covers("artifacts.md", "An archived spike brief lives at `archive/<topic>-spike.md`, unless the archive already holds that name."),
		covers("spike-iterations.md", "Nothing detects a spike iteration: the cleanup at the end of every iteration acts on the spike files that are present."),
	],
	() => {
		for (const status of ["completed", "abandoned"] as const) {
			start();
			project.write("specs/edge-spike.md", "edge");
			project.write("specs/node-spike.md", "node");
			project.write("spike-scratch/.gitignore", "*");
			project.write("spike-scratch/deep/probe.ts", "probe");
			project.write("PLAN.md", "# Plan\n\nBrief: specs/edge-spike.md and `node-spike.md`, not my-edge-spike.md.\n");
			const id = readStored(project.paths().stored).open!.id;
			end(id, status);
			assert.ok(!project.has("specs/edge-spike.md") && !project.has("specs/node-spike.md"));
			assert.ok(project.has("specs/feature.md"), "a spec stays");
			assert.ok(project.has("spike-scratch"), "only the contents go");
			assert.ok(!project.has("spike-scratch/.gitignore") && !project.has("spike-scratch/deep"));
			const [edge, node] = id === 1 ? ["edge-spike.md", "node-spike.md"] : [`edge-spike-${id}.md`, `node-spike-${id}.md`];
			assert.equal(project.read(`archive/${edge}`), "edge");
			assert.ok(project.read(`archive/PLAN-${id}.md`).includes(`Brief: archive/${edge} and \`${node}\`, not my-edge-spike.md.`));
		}
	},
);

specTest(
	"a taken brief name gets the iteration id, then further characters",
	[
		covers("spike-iterations.md", "When the archive already holds the name, the harness appends the iteration id."),
		covers("spike-iterations.md", "When that name is taken as well, the harness appends characters until the name is unique."),
	],
	() => {
		const taken = new Set<string>();
		const names = Array.from({ length: 4 }, () => {
			const name = archiveName("edge-spike.md", 9, (candidate) => taken.has(candidate));
			taken.add(name);
			return name;
		});
		assert.deepEqual(names, ["edge-spike.md", "edge-spike-9.md", "edge-spike-9-2.md", "edge-spike-9-3.md"]);
	},
);

specTest(
	"without a brief or a scratch folder the cleanup does nothing",
	[
		covers("workflow.md", "Without a spike brief or a scratch folder, the cleanup does nothing."),
		covers("spike-iterations.md", "A missing folder is not an error."),
	],
	() => {
		start();
		assert.deepEqual(end(1), { kind: "ended" });
		assert.ok(!project.has("spike-scratch"));
	},
);

plainTest("a scratch folder that is a link does not lead the cleanup out of the project", () => {
	start();
	project.write("src/precious.ts", "keep");
	symlinkSync(join(project.dir, "src"), project.paths().scratch);
	end(1);
	assert.ok(project.has("src/precious.ts"));
});

plainTest("the mark stands below the heading, or first without one", () => {
	assert.equal(markPlan("# Plan — iteration 3\n\nText", "> completed x"), "# Plan — iteration 3\n\n> completed x\n\nText");
	assert.equal(markPlan("Text", "> completed x"), "> completed x\n\nText");
});

plainTest("only the archived brief is renamed in the plan, everywhere it is named", () => {
	const renamed = (plan: string, scope: "project" | "workflow" = "project") =>
		renameBriefs(plan, [{ folder: scope === "project" ? "specs" : "workflow/specs", from: "edge-spike.md", to: "edge-spike-2.md" }], project.paths(scope));
	const cases: [string, string][] = [
		["edge-spike.md, then `edge-spike.md` again.", "edge-spike-2.md, then `edge-spike-2.md` again."],
		["See specs/edge-spike.md.", "See archive/edge-spike-2.md."],
		["[brief](./specs/edge-spike.md#goal)", "[brief](./archive/edge-spike-2.md#goal)"],
		[`Brief:${project.dir}/specs/edge-spike.md`, `Brief:${project.dir}/archive/edge-spike-2.md`],
	];
	for (const [plan, expected] of cases) assert.equal(renamed(plan), expected);
	for (const [open, close] of [["@", ""], ["_", "_"], ["__", "__"], ["**", "**"], ["~~", "~~"], ["{", "}"], ["“", "”"], ["«", "»"], ["—", "—"], ["→", ","], ["#", ""], ["|", "|"], ["=", ";"]]) {
		assert.equal(renamed(`${open}specs/edge-spike.md${close}`), `${open}archive/edge-spike-2.md${close}`);
		assert.equal(renamed(`${open}edge-spike.md${close}`), `${open}edge-spike-2.md${close}`);
	}
	for (const other of [
		"my-edge-spike.md", "old.edge-spike.md", "über_edge-spike.md", "üedge-spike.md", "edge-spike.mdx", "edge-spike.md.bak",
		"archive/edge-spike.md", "notes/edge-spike.md", "notes/specs/edge-spike.md", "workflow/specs/edge-spike.md",
		"my_edge-spike.md", "edge-spike.md_old", "../specs/edge-spike.md",
	]) assert.equal(renamed(other), other);
	assert.equal(renamed("workflow/workflow/specs/edge-spike.md", "workflow"), "workflow/archive/edge-spike-2.md");
	assert.equal(renamed("workflow/specs/edge-spike.md", "workflow"), "archive/edge-spike-2.md");
	for (const other of ["specs/edge-spike.md", "spec-of-specs/specs/edge-spike.md"]) assert.equal(renamed(other, "workflow"), other);
});

plainTest("the briefs of both spec sets are archived, and each path in the plan leads to its own brief", () => {
	const paths = project.paths("workflow");
	assert.equal(startIteration(paths, ME, NOW).kind, "started");
	project.write("workflow/workflow/specs/edge-spike.md", "first");
	project.write("workflow/spec-of-specs/specs/edge-spike.md", "second");
	project.write("workflow/spec-of-specs/specs/node-spike.md", "third");
	project.write(
		"workflow/PLAN.md",
		"# Plan\n\nedge-spike.md, workflow/specs/edge-spike.md, spec-of-specs/specs/edge-spike.md, workflow/spec-of-specs/specs/edge-spike.md, node-spike.md\n",
	);
	assert.deepEqual(endIteration(paths, 1, "completed", NOW), { kind: "ended" });
	assert.equal(project.read("workflow/archive/edge-spike.md"), "first");
	assert.equal(project.read("workflow/archive/edge-spike-1.md"), "second");
	assert.equal(project.read("workflow/archive/node-spike.md"), "third");
	assert.ok(!project.has("workflow/workflow/specs/edge-spike.md") && !project.has("workflow/spec-of-specs/specs/edge-spike.md"));
	const plan = project.read("workflow/archive/PLAN-1.md");
	assert.ok(plan.endsWith("\nedge-spike.md, archive/edge-spike.md, archive/edge-spike-1.md, workflow/archive/edge-spike-1.md, node-spike.md\n"), plan);
});

plainTest("a folder named like a brief stays, a linked brief is archived as the link it is", () => {
	start();
	project.write("specs/folder-spike.md/notes.txt", "keep");
	project.write("src/elsewhere.md", "keep");
	symlinkSync(join(project.dir, "src/elsewhere.md"), join(project.dir, "specs/link-spike.md"));
	assert.deepEqual(end(1), { kind: "ended" });
	assert.ok(project.has("specs/folder-spike.md/notes.txt") && project.has("src/elsewhere.md"));
	assert.ok(!project.has("specs/link-spike.md") && project.has("archive/link-spike.md"));
});

plainTest("the changes to the specs: changed, new and deleted specs, and no spike brief", () => {
	const paths = project.paths();
	project.write("specs/old.md", "old rule\n");
	project.write("specs/edge-spike.md", "brief\n");
	project.write("specs/notes.txt", "no spec\n");
	const before = readSpecs(paths);
	assert.deepEqual(Object.keys(before), ["specs/feature.md", "specs/old.md"]);
	assert.equal(specChanges(before, readSpecs(paths)), "");
	project.write("specs/feature.md", "# Feature\nchanged rule\n");
	project.write("specs/new.md", "new rule\n");
	project.write("specs/edge-spike.md", "another brief\n");
	const { "specs/old.md": _, ...now } = readSpecs(paths);
	const changes = specChanges(before, now);
	for (const line of ["+changed rule", "+new rule", "-old rule"]) assert.ok(changes.split("\n").includes(line), changes);
	assert.ok(!changes.includes("brief"));
	assert.ok(changes.includes("now/specs/new.md"), changes);
	assert.deepEqual(readSpecs({ root: project.dir, specs: [join(project.dir, "nowhere")] }), {});
});

plainTest("the specs of a scope are those of every spec set, also when two sets hold the same name", () => {
	const paths = project.paths("workflow");
	project.write("workflow/workflow/specs/README.md", "one\n");
	project.write("workflow/spec-of-specs/specs/README.md", "two\n");
	const before = readSpecs(paths);
	assert.deepEqual(Object.keys(before), ["workflow/specs/README.md", "workflow/specs/harness.md", "spec-of-specs/specs/README.md", "spec-of-specs/specs/spec.md"]);
	project.write("workflow/spec-of-specs/specs/README.md", "two, changed\n");
	const changes = specChanges(before, readSpecs(paths));
	assert.ok(changes.includes("now/spec-of-specs/specs/README.md") && changes.includes("+two, changed") && !changes.includes("one"), changes);
});

plainTest("an iteration stored before a scope had several spec sets is compared with the first one", () => {
	for (const [scope, first, name, text] of [["project", "specs", "feature.md", "# Feature\n"], ["workflow", "workflow/specs", "harness.md", "# Harness\n"]] as const) {
		const paths = project.paths(scope);
		const old = { [name]: text };
		assert.deepEqual(storedSpecs(old, paths), { [`${first}/${name}`]: text });
		const now = Object.fromEntries(Object.entries(readSpecs(paths)).filter(([path]) => path.startsWith(`${first}/`)));
		assert.equal(specChanges(storedSpecs(old, paths), now), "");
		assert.deepEqual(storedSpecs(readSpecs(paths), paths), readSpecs(paths), "a path of today stays as it is");
	}
});
