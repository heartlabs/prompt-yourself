/** Which tools a mode has and which calls the harness refuses. */

import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { FREE_SHELLS, mayWrite, type Mode, refuseCall, type ToolFacts, toolsFor, toolsWithoutWorkflow } from "../../src/harness/permissions.ts";
import { type Scope } from "../../src/workflow/scopes.ts";
import { STATES } from "../../src/workflow/states.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(() => project.remove());

const DEFAULT = ["read", "bash", "edit", "write"];
const MODES: Mode[] = [...STATES, "repair"];
const FREE: Mode[] = ["S4", "S4Q", "repair"];

function writable(mode: Mode, path: string, scope: Scope = "project"): boolean {
	const answers = ["edit", "write"].map((tool) => refuseCall(mode, tool, { path, content: "text" }, project.paths(scope), project.dir));
	assert.equal(answers[0] === null, answers[1] === null);
	for (const answer of answers) if (answer) assert.match(answer, /MUST NOT/);
	return answers[0] === null;
}

specTest(
	"S1, S5, S6 and S7 modify no file",
	[
		covers("workflow.md", "The agent MUST NOT modify any file, including a spec."),
		covers("workflow.md", "The agent MUST NOT modify any file."),
		covers("workflow.md", "The agent MUST NOT modify files."),
	],
	() => {
		for (const mode of ["S1", "S5", "S6", "S7"] as const) {
			for (const path of ["specs/feature.md", "PLAN.md", "src/code.ts", "new.md"]) assert.ok(!writable(mode, path), `${mode} ${path}`);
			for (const shell of FREE_SHELLS) assert.ok(refuseCall(mode, shell, { command: "ls" }, project.paths(), project.dir), `${mode} ${shell}`);
		}
	},
);

specTest(
	"S2 modifies the .md files directly in the spec sets of the current scope, and nothing else",
	[covers("workflow.md#S2 SPEC", "The agent MAY modify any `.md` file directly in the folder of a spec set of the current scope, create one there, and read anything.", "The agent MUST NOT modify any other file.")],
	() => {
		const yes = ["specs/feature.md", "specs/new.md", "./specs/../specs/new.md", "@specs/feature.md", join(project.dir, "specs/new.md"), `file://${project.dir}/specs/new.md`];
		const no = ["specs/sub/deep.md", "specs/code.ts", "specs", "PLAN.md", "src/code.ts", "workflow/workflow/specs/harness.md", "../specs/x.md", "specs/../PLAN.md", "~/specs/x.md", `${project.dir}-evil/specs/x.md`, ""];
		for (const path of yes) assert.ok(writable("S2", path), path);
		for (const path of no) assert.ok(!writable("S2", path), path);
		for (const path of ["workflow/workflow/specs/harness.md", "workflow/spec-of-specs/specs/spec.md", "workflow/spec-of-specs/specs/new.md"]) {
			assert.ok(writable("S2", path, "workflow"), path);
		}
		for (const path of ["specs/feature.md", "workflow/specs/harness.md", "workflow/spec-of-specs/README.md", "workflow/spec-of-specs/src/spec-review/SKILL.md"]) {
			assert.ok(!writable("S2", path, "workflow"), path);
		}
		assert.ok(homedir().length > 1);
		assert.ok(refuseCall("S2", "write", {}, project.paths(), project.dir), "no path at all");
	},
);

specTest("S2 leaves no way to delete a spec", [covers("workflow.md#S2 SPEC", "The agent MUST NOT delete a spec.")], () => {
	assert.ok(refuseCall("S2", "bash", { command: "rm specs/feature.md" }, project.paths(), project.dir));
	for (const content of ["", " \n", undefined]) {
		assert.match(refuseCall("S2", "write", { path: "specs/feature.md", content }, project.paths(), project.dir) ?? "", /MUST NOT delete a spec/);
	}
	assert.equal(refuseCall("S2", "write", { path: "specs/feature.md", content: "# New\n" }, project.paths(), project.dir), null);
	const feature = project.read("specs/feature.md");
	const edited = (...edits: object[]) => refuseCall("S2", "edit", { path: "specs/feature.md", edits }, project.paths(), project.dir);
	assert.match(edited({ oldText: feature, newText: "" }) ?? "", /MUST NOT delete a spec/);
	assert.match(edited(...feature.trim().split(" ").map((oldText) => ({ oldText, newText: " " }))) ?? "", /MUST NOT delete a spec/);
	assert.match(refuseCall("S2", "edit", { path: "specs/feature.md", oldText: feature, newText: "\n" }, project.paths(), project.dir) ?? "", /MUST NOT delete a spec/);
	assert.equal(edited({ oldText: feature.slice(0, 4), newText: "" }), null);
	assert.equal(edited({ oldText: feature, newText: "# Other\n" }), null);
	assert.equal(refuseCall("S2", "write", { path: "specs/new.md", content: "" }, project.paths(), project.dir), null);
});

specTest(
	"a tool the harness does not know counts as a writer unless it says that it only reads",
	[covers("harness.md", "A tool is read-only only when the harness or the tool's provider declares the tool read-only.")],
	() => {
		const cases: [ToolFacts, boolean][] = [
			[{ name: "x" }, true],
			[{ name: "x", annotations: {} }, true],
			[{ name: "x", annotations: { readOnlyHint: false } }, true],
			[{ name: "x", annotations: { readOnlyHint: true } }, false],
			[{ name: "codemode", reachesTools: () => "all" }, false],
			[{ name: "read" }, false],
			[{ name: "grep" }, false],
			[{ name: "workflow_state" }, false],
		];
		for (const mode of MODES) for (const [tool, writes] of cases) assert.equal(mayWrite(mode, tool), writes && !FREE.includes(mode), `${mode} ${tool.name}`);
	},
);

plainTest("a link inside specs does not lead S2 to another file", () => {
	symlinkSync(join(project.dir, "src/code.ts"), join(project.dir, "specs/link.md"));
	symlinkSync(join(project.dir, "src/not-there.ts"), join(project.dir, "specs/dangling.md"));
	symlinkSync(join(project.dir, "src"), join(project.dir, "specs/folder"));
	for (const path of ["specs/link.md", "specs/dangling.md", "specs/folder/x.md"]) assert.ok(!writable("S2", path), path);
});

plainTest("a link in the place of the plan does not lead S3 to another file", () => {
	project.write("src/code.ts", "code");
	symlinkSync(join(project.dir, "src/code.ts"), project.paths().plan);
	for (const path of ["PLAN.md", "src/code.ts"]) {
		assert.match(refuseCall("S3", "write", { path, content: "x" }, project.paths(), project.dir) ?? "", /MUST NOT modify/, path);
	}
});

plainTest("a project reached through a link still has its specs", () => {
	const alias = join(project.base, "alias");
	symlinkSync(project.dir, alias);
	assert.equal(refuseCall("S2", "write", { path: "specs/new.md" }, project.paths(), alias), null);
});

specTest(
	"S3 modifies the current scope's plan and nothing else",
	[covers("workflow.md#S3 PLAN", "The agent MAY modify the current scope's `PLAN.md` and read anything.", "The agent MUST NOT modify any other file.")],
	() => {
		assert.ok(writable("S3", "PLAN.md") && writable("S3", "workflow/PLAN.md", "workflow"));
		for (const path of ["workflow/PLAN.md", "archive/PLAN.md", "specs/feature.md", "src/PLAN.md"]) assert.ok(!writable("S3", path), path);
		assert.ok(!writable("S3", "PLAN.md", "workflow"));
	},
);

specTest(
	"S4, S4Q and repair mode modify any file and run any command; the scope boundary is not enforced",
	[
		covers("workflow.md", "The agent MAY modify any file of the current scope, run shell commands and run tests.", "The rules of `S4` apply in `S4Q`, with the agreed change standing in for the plan."),
		covers("harness.md", "In repair mode, the agent MAY modify any file, run any shell command and use any tool the session has."),
		covers("harness.md", "The harness's shell tool is free only in `S4`, in `S4Q` and in repair mode, which have full write access."),
	],
	() => {
		for (const mode of MODES) {
			const free = FREE.includes(mode);
			assert.equal(refuseCall(mode, "bash", { command: "ls" }, project.paths(), project.dir) === null, free, mode);
			if (free) for (const path of ["src/code.ts", "workflow/src/x.ts", "PLAN.md", "/tmp/x"]) assert.ok(writable(mode, path));
		}
	},
);

specTest(
	"every other state has bash_approved, with the read-only tools beside it",
	[
		covers("pi-plugin.md", "Where the shell needs approval, the agent runs a command through a shell tool called `bash_approved`."),
		covers("harness.md", "The harness's native read-only tools, for example `grep`, `find` and `ls`, are available wherever the shell needs approval."),
		covers("pi-plugin.md", "The plugin never disables a read-only tool the human configured."),
	],
	() => {
		for (const mode of MODES) {
			const tools = toolsFor(DEFAULT, DEFAULT);
			const free = FREE.includes(mode);
			assert.ok(tools.includes("bash_approved"), mode);
			if (mode !== "S7" && mode !== "repair") assert.equal(refuseCall(mode, "bash_approved", {}, project.paths(), project.dir) === null, !free, mode);
			assert.ok(["read", "grep", "find", "ls"].every((tool) => tools.includes(tool)), mode);
			assert.ok( tools.includes("workflow_advance") && tools.includes("workflow_state"));

			const configured = [...DEFAULT, "grep", "web_search"];
			assert.ok(["grep", "read", "web_search"].every((tool) => toolsFor(configured, configured).includes(tool)), mode);
			assert.ok(toolsFor([...DEFAULT, "added_later"], DEFAULT).includes("added_later"));
			assert.ok(!toolsFor(DEFAULT, [...DEFAULT, "dropped"]).includes("dropped"), "not brought back");
		}
	},
);

specTest(
	"the agent does not act in S7: every tool call is refused",
	[covers("workflow.md", "The agent MUST NOT act in `S7`.")],
	() => {
		for (const tool of ["read", "bash", "bash_approved", "workflow_advance", "web_search"]) {
			assert.match(refuseCall("S7", tool, {}, project.paths(), project.dir) ?? "", /MUST NOT act/);
		}
	},
);

plainTest("the visible tools come from what the human configured", () => {
	assert.ok(!toolsFor(["read"], ["read"]).some((tool) => ["bash", "edit", "write"].includes(tool)));
	assert.ok(toolsFor([...DEFAULT, "powershell"], [...DEFAULT, "powershell"]).includes("powershell"));
});

specTest(
	"turned off, the agent has exactly the configured tools again, from every state",
	[covers("interface.md", "The agent gets back exactly the tools the human configured.")],
	() => {
		for (const configured of [DEFAULT, ["read"], ["read", "grep", "bash", "web_search"]]) {
			assert.deepEqual(toolsWithoutWorkflow(toolsFor(configured, configured), configured).sort(), [...configured].sort());
		}
	},
);
